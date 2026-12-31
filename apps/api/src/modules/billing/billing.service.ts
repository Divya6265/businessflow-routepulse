import { Injectable, Optional } from '@nestjs/common';
import type {
  BillingCycle,
  BillingPlanSummary,
  BillingUsage,
  ChangePlanInput,
  CompanySubscriptionDetail,
  SubscriptionStatus,
} from '@workspace/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../infrastructure/database/database.service';
import {
  billingPlans,
  companyMemberships,
  companySubscriptions,
  drivers,
  warehouses,
} from '../../infrastructure/database/schema';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { NotificationsService } from '../notifications/notifications.service';

const DAY_MS = 24 * 60 * 60 * 1000;

function mapPlan(row: typeof billingPlans.$inferSelect): BillingPlanSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    monthlyPrice: row.monthlyPrice,
    yearlyPrice: row.yearlyPrice,
    maxUsers: row.maxUsers,
    maxWarehouses: row.maxWarehouses,
    maxDrivers: row.maxDrivers,
    isActive: row.isActive,
  };
}

@Injectable()
export class BillingService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async computeUsage(tx: DrizzleTx, companyId: string): Promise<BillingUsage> {
    const [[usersRow], [warehousesRow], [driversRow]] = await Promise.all([
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(companyMemberships)
        .where(
          and(eq(companyMemberships.companyId, companyId), eq(companyMemberships.status, 'ACTIVE')),
        ),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), eq(warehouses.status, 'ACTIVE'))),
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(drivers)
        .where(and(eq(drivers.companyId, companyId), isNull(drivers.deletedAt))),
    ]);

    return {
      usersCount: usersRow?.count ?? 0,
      warehousesCount: warehousesRow?.count ?? 0,
      driversCount: driversRow?.count ?? 0,
    };
  }

  async assertQuotaAvailable(
    tx: DrizzleTx,
    companyId: string,
    resource: 'users' | 'warehouses' | 'drivers',
  ): Promise<void> {
    const sub = await this.getOrCreateSubscriptionRow(tx, companyId);
    const [plan] = await tx
      .select()
      .from(billingPlans)
      .where(eq(billingPlans.id, sub.planId))
      .limit(1);
    if (!plan) {
      return;
    }

    const usage = await this.computeUsage(tx, companyId);
    const checks: Record<
      'users' | 'warehouses' | 'drivers',
      { used: number; limit: number; label: string }
    > = {
      users: { used: usage.usersCount, limit: plan.maxUsers, label: 'team members' },
      warehouses: { used: usage.warehousesCount, limit: plan.maxWarehouses, label: 'warehouses' },
      drivers: { used: usage.driversCount, limit: plan.maxDrivers, label: 'drivers' },
    };

    const current = checks[resource];
    if (current.used >= current.limit) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        `Plan limit reached: your ${plan.name} plan allows up to ${current.limit} ${current.label}. Upgrade your plan in Billing & Plans to add more.`,
      );
    }
  }

  async getOrCreateSubscriptionRow(tx: DrizzleTx, companyId: string) {
    const [existing] = await tx
      .select()
      .from(companySubscriptions)
      .where(eq(companySubscriptions.companyId, companyId))
      .for('update');

    if (existing) {
      return existing;
    }

    const [starter] = await tx
      .select()
      .from(billingPlans)
      .where(eq(billingPlans.slug, 'starter'))
      .limit(1);

    if (!starter) {
      throw new AppError('INTERNAL_ERROR', 500, 'Default billing plan is not seeded.');
    }

    const now = new Date();
    const trialEnd = new Date(now.getTime() + 14 * DAY_MS);

    const [created] = await tx
      .insert(companySubscriptions)
      .values({
        companyId,
        planId: starter.id,
        status: 'TRIALING',
        billingCycle: 'MONTHLY',
        currentPeriodStart: now,
        currentPeriodEnd: trialEnd,
        trialEndsAt: trialEnd,
        cancelAtPeriodEnd: false,
      })
      .returning();

    return created!;
  }

  async buildDetail(
    tx: DrizzleTx,
    companyId: string,
    sub: typeof companySubscriptions.$inferSelect,
  ): Promise<CompanySubscriptionDetail> {
    const [[plan], usage] = await Promise.all([
      tx.select().from(billingPlans).where(eq(billingPlans.id, sub.planId)).limit(1),
      this.computeUsage(tx, companyId),
    ]);

    if (!plan) {
      throw new AppError('INTERNAL_ERROR', 500, 'Associated billing plan not found.');
    }

    return {
      id: sub.id,
      companyId: sub.companyId,
      plan: mapPlan(plan),
      status: sub.status as SubscriptionStatus,
      billingCycle: sub.billingCycle as BillingCycle,
      currentPeriodStart: sub.currentPeriodStart.toISOString(),
      currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      trialEndsAt: sub.trialEndsAt ? sub.trialEndsAt.toISOString() : null,
      cancelledAt: sub.cancelledAt ? sub.cancelledAt.toISOString() : null,
      usage,
      razorpayOrderId: sub.razorpayOrderId ?? null,
      razorpayPaymentId: sub.razorpayPaymentId ?? null,
      createdAt: sub.createdAt.toISOString(),
      updatedAt: sub.updatedAt.toISOString(),
    };
  }

  async listPlans(): Promise<BillingPlanSummary[]> {
    return this.databaseService.runSystemTransaction(async (tx) => {
      const rows = await tx
        .select()
        .from(billingPlans)
        .where(eq(billingPlans.isActive, true))
        .orderBy(asc(billingPlans.monthlyPrice));
      return rows.map(mapPlan);
    });
  }

  async getSubscription(companyId: string): Promise<CompanySubscriptionDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const sub = await this.getOrCreateSubscriptionRow(tx, companyId);
      return this.buildDetail(tx, companyId, sub);
    });
  }

  async changePlan(
    companyId: string,
    actorUserId: string,
    input: ChangePlanInput,
    ipAddress?: string | null,
  ): Promise<CompanySubscriptionDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const current = await this.getOrCreateSubscriptionRow(tx, companyId);
      const [plan] = await tx
        .select()
        .from(billingPlans)
        .where(and(eq(billingPlans.slug, input.planSlug), eq(billingPlans.isActive, true)))
        .limit(1);

      if (!plan) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, `Billing plan "${input.planSlug}" not found.`);
      }

      const now = new Date();
      const periodDays = input.billingCycle === 'YEARLY' ? 365 : 30;
      const periodEnd = new Date(now.getTime() + periodDays * DAY_MS);

      const [updated] = await tx
        .update(companySubscriptions)
        .set({
          planId: plan.id,
          status: 'ACTIVE',
          billingCycle: input.billingCycle,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          updatedAt: now,
        })
        .where(and(eq(companySubscriptions.companyId, companyId), eq(companySubscriptions.id, current.id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'billing.subscription.plan_changed',
        entityType: 'company_subscription',
        entityId: updated!.id,
        oldValues: { planId: current.planId, billingCycle: current.billingCycle, status: current.status },
        newValues: { planSlug: plan.slug, billingCycle: input.billingCycle, status: 'ACTIVE' },
        ipAddress,
      });

      await this.notificationsService?.createInTx(tx, {
        companyId,
        userId: actorUserId,
        title: `Plan updated to ${plan.name}`,
        message: `Your subscription is now active on the ${plan.name} (${input.billingCycle}) plan.`,
        type: 'SUCCESS',
        linkHref: '/billing',
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async cancelSubscription(
    companyId: string,
    actorUserId: string,
    ipAddress?: string | null,
  ): Promise<CompanySubscriptionDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const current = await this.getOrCreateSubscriptionRow(tx, companyId);
      const now = new Date();
      const [updated] = await tx
        .update(companySubscriptions)
        .set({
          cancelAtPeriodEnd: true,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(and(eq(companySubscriptions.companyId, companyId), eq(companySubscriptions.id, current.id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'billing.subscription.cancelled',
        entityType: 'company_subscription',
        entityId: updated!.id,
        oldValues: { cancelAtPeriodEnd: current.cancelAtPeriodEnd },
        newValues: { cancelAtPeriodEnd: true },
        ipAddress,
      });

      await this.notificationsService?.createInTx(tx, {
        companyId,
        userId: actorUserId,
        title: 'Subscription cancellation scheduled',
        message: 'Your subscription will remain active until the end of the current billing period.',
        type: 'WARNING',
        linkHref: '/billing',
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async resumeSubscription(
    companyId: string,
    actorUserId: string,
    ipAddress?: string | null,
  ): Promise<CompanySubscriptionDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const current = await this.getOrCreateSubscriptionRow(tx, companyId);
      const now = new Date();
      const [updated] = await tx
        .update(companySubscriptions)
        .set({
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          updatedAt: now,
        })
        .where(and(eq(companySubscriptions.companyId, companyId), eq(companySubscriptions.id, current.id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'billing.subscription.resumed',
        entityType: 'company_subscription',
        entityId: updated!.id,
        oldValues: { cancelAtPeriodEnd: current.cancelAtPeriodEnd },
        newValues: { cancelAtPeriodEnd: false },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }
}
