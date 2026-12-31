import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  parseMoneyToMinorUnits,
  type BillingCycle,
  type CompanySubscriptionDetail,
  type CreateRazorpayOrderInput,
  type CreateRazorpayOrderResponse,
  type VerifyRazorpayPaymentInput,
} from '@workspace/shared';
import { and, eq } from 'drizzle-orm';
import { getEnv } from '../../common/config/env.config';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { billingPlans, companySubscriptions } from '../../infrastructure/database/schema';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { BillingService } from './billing.service';

const DAY_MS = 24 * 60 * 60 * 1000;

export function computeHmacSha256Hex(secret: string, payload: string | Buffer): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyTimingSafeHexSignature(
  expectedHex: string,
  receivedHex: string | undefined,
): boolean {
  if (!receivedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(receivedHex.trim().toLowerCase(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

interface RazorpayOrderApiResponse {
  id: string;
  amount: number;
  currency: string;
}

interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
      };
    };
    order?: {
      entity?: {
        id?: string;
      };
    };
  };
}

@Injectable()
export class RazorpayService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly billingService: BillingService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private requireCheckoutCredentials() {
    const env = getEnv();
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new AppError(
        'INTERNAL_ERROR',
        503,
        'Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
      );
    }
    return {
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      currency: env.RAZORPAY_CURRENCY.toUpperCase(),
    };
  }

  private requireWebhookSecret(): string {
    const env = getEnv();
    if (!env.RAZORPAY_WEBHOOK_SECRET) {
      throw new AppError(
        'INTERNAL_ERROR',
        503,
        'Razorpay webhook secret is not configured. Set RAZORPAY_WEBHOOK_SECRET.',
      );
    }
    return env.RAZORPAY_WEBHOOK_SECRET;
  }

  async createOrder(
    companyId: string,
    actorUserId: string,
    input: CreateRazorpayOrderInput,
    ipAddress?: string | null,
  ): Promise<CreateRazorpayOrderResponse> {
    const { keyId, keySecret, currency } = this.requireCheckoutCredentials();

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [plan] = await tx
        .select()
        .from(billingPlans)
        .where(and(eq(billingPlans.slug, input.planSlug), eq(billingPlans.isActive, true)))
        .limit(1);

      if (!plan) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, `Billing plan "${input.planSlug}" not found.`);
      }

      const priceStr = input.billingCycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
      const amountMinorUnits = Number(parseMoneyToMinorUnits(priceStr));
      if (!Number.isSafeInteger(amountMinorUnits) || amountMinorUnits <= 0) {
        throw new AppError('VALIDATION_ERROR', 422, 'Plan price must be greater than zero.');
      }

      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountMinorUnits,
          currency,
          receipt: `${companyId.slice(0, 8)}-${plan.slug}-${Date.now()}`,
          notes: {
            companyId,
            planSlug: plan.slug,
            billingCycle: input.billingCycle,
          },
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new AppError(
          'INTERNAL_ERROR',
          502,
          `Failed to create Razorpay order (${response.status}): ${text}`,
        );
      }

      const order = (await response.json()) as RazorpayOrderApiResponse;

      // Ensure subscription row exists inside the same transaction
      const sub = await this.billingService.getOrCreateSubscriptionRow(tx, companyId);
      await tx
        .update(companySubscriptions)
        .set({
          razorpayOrderId: order.id,
          pendingPlanSlug: plan.slug,
          pendingBillingCycle: input.billingCycle,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(companySubscriptions.companyId, companyId),
            eq(companySubscriptions.id, sub.id),
          ),
        );

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'billing.razorpay.order_created',
        entityType: 'company_subscription',
        entityId: sub.id,
        newValues: {
          orderId: order.id,
          planSlug: plan.slug,
          billingCycle: input.billingCycle,
          amountMinorUnits,
          currency,
        },
        ipAddress,
      });

      return {
        keyId,
        orderId: order.id,
        amountMinorUnits,
        currency,
        planSlug: plan.slug,
        planName: plan.name,
        billingCycle: input.billingCycle,
      };
    });
  }

  async verifyPayment(
    companyId: string,
    actorUserId: string,
    input: VerifyRazorpayPaymentInput,
    ipAddress?: string | null,
  ): Promise<CompanySubscriptionDetail> {
    const { keySecret } = this.requireCheckoutCredentials();
    const expected = computeHmacSha256Hex(
      keySecret,
      `${input.razorpayOrderId}|${input.razorpayPaymentId}`,
    );

    if (!verifyTimingSafeHexSignature(expected, input.razorpaySignature)) {
      throw new AppError('PERMISSION_DENIED', 403, 'Invalid Razorpay payment signature.');
    }

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [sub] = await tx
        .select()
        .from(companySubscriptions)
        .where(
          and(
            eq(companySubscriptions.companyId, companyId),
            eq(companySubscriptions.razorpayOrderId, input.razorpayOrderId),
          ),
        )
        .for('update');

      if (!sub) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Matching Razorpay order not found.');
      }

      const planSlug = sub.pendingPlanSlug ?? 'starter';
      const billingCycle = (sub.pendingBillingCycle as BillingCycle | null) ?? 'MONTHLY';

      const [plan] = await tx
        .select()
        .from(billingPlans)
        .where(and(eq(billingPlans.slug, planSlug), eq(billingPlans.isActive, true)))
        .limit(1);

      if (!plan) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, `Billing plan "${planSlug}" not found.`);
      }

      const now = new Date();
      const periodDays = billingCycle === 'YEARLY' ? 365 : 30;
      const periodEnd = new Date(now.getTime() + periodDays * DAY_MS);

      const [updated] = await tx
        .update(companySubscriptions)
        .set({
          planId: plan.id,
          status: 'ACTIVE',
          billingCycle,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          razorpayPaymentId: input.razorpayPaymentId,
          pendingPlanSlug: null,
          pendingBillingCycle: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(companySubscriptions.companyId, companyId),
            eq(companySubscriptions.id, sub.id),
          ),
        )
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'billing.razorpay.payment_verified',
        entityType: 'company_subscription',
        entityId: sub.id,
        newValues: {
          razorpayOrderId: input.razorpayOrderId,
          razorpayPaymentId: input.razorpayPaymentId,
          planSlug: plan.slug,
          billingCycle,
        },
        ipAddress,
      });

      return this.billingService.buildDetail(tx, companyId, updated!);
    });
  }

  async handleWebhook(
    rawBody: Buffer,
    signatureHeader: string | undefined,
  ): Promise<{ received: true; event: string | null }> {
    const webhookSecret = this.requireWebhookSecret();
    const expected = computeHmacSha256Hex(webhookSecret, rawBody);

    if (!verifyTimingSafeHexSignature(expected, signatureHeader)) {
      throw new AppError('PERMISSION_DENIED', 403, 'Invalid Razorpay webhook signature.');
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookPayload;
    const event = payload.event ?? null;
    const orderId =
      payload.payload?.payment?.entity?.order_id ?? payload.payload?.order?.entity?.id ?? null;
    const paymentId = payload.payload?.payment?.entity?.id ?? null;

    if (!orderId) {
      return { received: true, event };
    }

    await this.databaseService.runSystemTransaction(async (tx) => {
      const [sub] = await tx
        .select()
        .from(companySubscriptions)
        .where(eq(companySubscriptions.razorpayOrderId, orderId))
        .limit(1);

      if (!sub) {
        return;
      }

      if (event === 'payment.failed') {
        await tx
          .update(companySubscriptions)
          .set({ status: 'PAST_DUE', updatedAt: new Date() })
          .where(eq(companySubscriptions.id, sub.id));
        return;
      }

      if (event === 'payment.captured' || event === 'order.paid') {
        const planSlug = sub.pendingPlanSlug;
        if (!planSlug) {
          return; // Already activated (idempotent)
        }
        const [plan] = await tx
          .select()
          .from(billingPlans)
          .where(and(eq(billingPlans.slug, planSlug), eq(billingPlans.isActive, true)))
          .limit(1);
        if (!plan) {
          return;
        }
        const billingCycle = (sub.pendingBillingCycle as BillingCycle | null) ?? 'MONTHLY';
        const now = new Date();
        const periodDays = billingCycle === 'YEARLY' ? 365 : 30;
        const periodEnd = new Date(now.getTime() + periodDays * DAY_MS);

        await tx
          .update(companySubscriptions)
          .set({
            planId: plan.id,
            status: 'ACTIVE',
            billingCycle,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            razorpayPaymentId: paymentId ?? sub.razorpayPaymentId,
            pendingPlanSlug: null,
            pendingBillingCycle: null,
            updatedAt: now,
          })
          .where(eq(companySubscriptions.id, sub.id));
      }
    });

    return { received: true, event };
  }
}
