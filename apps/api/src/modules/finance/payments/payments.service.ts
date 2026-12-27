import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  formatMinorUnitsToMoney,
  parseMoneyToMinorUnits,
  type CreatePaymentInput,
  type PaginationMeta,
  type PaymentMethod,
  type PaymentQuery,
  type PaymentStatus,
  type PaymentSummary,
  type VoidPaymentInput,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { invoices, payments } from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

function generatePaymentNumber(paymentDate: string): string {
  const compactDate = paymentDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `PAY-${compactDate}-${suffix}`;
}

interface PaymentInvoiceSnapshot {
  invoiceNumber: string;
  customerId: string;
  customerNameSnapshot: string;
}

function toPaymentSummary(
  payment: typeof payments.$inferSelect,
  invoice: PaymentInvoiceSnapshot,
): PaymentSummary {
  return {
    id: payment.id,
    companyId: payment.companyId,
    invoiceId: payment.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    customerId: invoice.customerId,
    customerName: invoice.customerNameSnapshot,
    paymentNumber: payment.paymentNumber,
    amount: payment.amount,
    paymentDate: payment.paymentDate,
    paymentMethod: payment.paymentMethod as PaymentMethod,
    reference: payment.reference ?? null,
    notes: payment.notes ?? null,
    status: payment.status as PaymentStatus,
    voidedAt: payment.voidedAt ? payment.voidedAt.toISOString() : null,
    voidReason: payment.voidReason ?? null,
    recordedBy: payment.recordedBy ?? null,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly idempotencyService: IdempotencyService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async list(
    companyId: string,
    query: PaymentQuery,
  ): Promise<{ data: PaymentSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(payments.companyId, companyId)];

      if (query.invoiceId) {
        conditions.push(eq(payments.invoiceId, query.invoiceId));
      }
      if (query.status) {
        conditions.push(eq(payments.status, query.status));
      }
      if (query.paymentMethod) {
        conditions.push(eq(payments.paymentMethod, query.paymentMethod));
      }
      if (query.from) {
        conditions.push(gte(payments.paymentDate, query.from));
      }
      if (query.to) {
        conditions.push(lte(payments.paymentDate, query.to));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(payments.paymentNumber, pattern),
            ilike(payments.reference, pattern),
            ilike(invoices.invoiceNumber, pattern),
            ilike(invoices.customerNameSnapshot, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(payments)
        .innerJoin(
          invoices,
          and(
            eq(invoices.companyId, companyId),
            eq(invoices.id, payments.invoiceId),
          ),
        )
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'payment_date'
          ? payments.paymentDate
          : query.sortBy === 'payment_number'
            ? payments.paymentNumber
            : payments.createdAt;

      const rows = await tx
        .select({
          payment: payments,
          invoiceNumber: invoices.invoiceNumber,
          customerId: invoices.customerId,
          customerNameSnapshot: invoices.customerNameSnapshot,
        })
        .from(payments)
        .innerJoin(
          invoices,
          and(
            eq(invoices.companyId, companyId),
            eq(invoices.id, payments.invoiceId),
          ),
        )
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(payments.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map((row) =>
          toPaymentSummary(row.payment, {
            invoiceNumber: row.invoiceNumber,
            customerId: row.customerId,
            customerNameSnapshot: row.customerNameSnapshot,
          }),
        ),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<PaymentSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select({
          payment: payments,
          invoiceNumber: invoices.invoiceNumber,
          customerId: invoices.customerId,
          customerNameSnapshot: invoices.customerNameSnapshot,
        })
        .from(payments)
        .innerJoin(
          invoices,
          and(
            eq(invoices.companyId, companyId),
            eq(invoices.id, payments.invoiceId),
          ),
        )
        .where(and(eq(payments.companyId, companyId), eq(payments.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Payment not found.');
      }

      return toPaymentSummary(row.payment, {
        invoiceNumber: row.invoiceNumber,
        customerId: row.customerId,
        customerNameSnapshot: row.customerNameSnapshot,
      });
    });
  }

  async record(
    companyId: string,
    userId: string,
    input: CreatePaymentInput,
    idempotencyKey?: string | null,
    ipAddress?: string | null,
  ): Promise<PaymentSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const result = await this.idempotencyService.execute<PaymentSummary>({
          tx,
          companyId,
          endpoint: 'POST /api/v1/finance/payments',
          idempotencyKey,
          requestPayload: input,
          statusCode: 201,
          execute: async () => {
            let amountMinor: bigint;
            try {
              amountMinor = parseMoneyToMinorUnits(input.amount);
            } catch (error) {
              throw new AppError(
                'VALIDATION_ERROR',
                422,
                error instanceof Error ? error.message : 'Invalid payment amount.',
              );
            }

            if (amountMinor <= 0n) {
              throw new AppError(
                'VALIDATION_ERROR',
                422,
                'Payment amount must be greater than 0.00.',
              );
            }

            const [invoice] = await tx
              .select()
              .from(invoices)
              .where(and(eq(invoices.companyId, companyId), eq(invoices.id, input.invoiceId)))
              .for('update');

            if (!invoice) {
              throw new AppError('RESOURCE_NOT_FOUND', 404, 'Invoice not found.');
            }

            if (invoice.status !== 'ISSUED' && invoice.status !== 'PARTIALLY_PAID') {
              throw new AppError(
                'INVALID_STATUS_TRANSITION',
                409,
                `Cannot record payment for invoice in status ${invoice.status}.`,
              );
            }

            const totalMinor = parseMoneyToMinorUnits(invoice.totalAmount);
            const paidMinor = parseMoneyToMinorUnits(invoice.amountPaid);
            const remainingMinor = totalMinor - paidMinor;

            if (amountMinor > remainingMinor) {
              throw new AppError(
                'CONFLICT',
                409,
                'Payment amount exceeds the remaining invoice balance.',
              );
            }

            const canonicalAmount = formatMinorUnitsToMoney(amountMinor);
            const paymentNumber = generatePaymentNumber(input.paymentDate);

            const [created] = await tx
              .insert(payments)
              .values({
                companyId,
                invoiceId: invoice.id,
                paymentNumber,
                amount: canonicalAmount,
                paymentDate: input.paymentDate,
                paymentMethod: input.paymentMethod,
                reference: input.reference ?? null,
                notes: input.notes ?? null,
                status: 'ACTIVE',
                recordedBy: userId,
              })
              .returning();

            const newPaidMinor = paidMinor + amountMinor;
            const newStatus = newPaidMinor === totalMinor ? 'PAID' : 'PARTIALLY_PAID';
            const newAmountPaid = formatMinorUnitsToMoney(newPaidMinor);
            const now = new Date();

            await tx
              .update(invoices)
              .set({
                amountPaid: newAmountPaid,
                status: newStatus,
                paidAt: newStatus === 'PAID' ? now : null,
                updatedAt: now,
              })
              .where(and(eq(invoices.companyId, companyId), eq(invoices.id, invoice.id)));

            await this.auditLogsService.record(tx, {
              companyId,
              userId,
              action: 'payment.recorded',
              entityType: 'payment',
              entityId: created.id,
              oldValues: {
                status: invoice.status,
                amountPaid: invoice.amountPaid,
              },
              newValues: {
                paymentId: created.id,
                paymentNumber: created.paymentNumber,
                amount: created.amount,
                invoiceId: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
                invoiceStatus: newStatus,
                amountPaid: newAmountPaid,
              },
              ipAddress: ipAddress ?? null,
            });

            return toPaymentSummary(created, {
              invoiceNumber: invoice.invoiceNumber,
              customerId: invoice.customerId,
              customerNameSnapshot: invoice.customerNameSnapshot,
            });
          },
        });

        return result.data;
      });
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const pg = extractPgError(error);
      if (pg.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          'A payment number conflict occurred. Please retry the request.',
        );
      }
      throw error;
    }
  }

  async voidPayment(
    companyId: string,
    userId: string,
    id: string,
    input: VoidPaymentInput,
    ipAddress?: string | null,
  ): Promise<PaymentSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [paymentRef] = await tx
        .select({ id: payments.id, invoiceId: payments.invoiceId })
        .from(payments)
        .where(and(eq(payments.companyId, companyId), eq(payments.id, id)))
        .limit(1);

      if (!paymentRef) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Payment not found.');
      }

      // Lock invoice first, then payment — matches record() lock order to eliminate deadlocks.
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, paymentRef.invoiceId)))
        .for('update');

      if (!invoice) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Invoice not found.');
      }

      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.companyId, companyId), eq(payments.id, id)))
        .for('update');

      if (!payment) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Payment not found.');
      }

      if (payment.status !== 'ACTIVE') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot void payment in status ${payment.status}.`,
        );
      }

      const now = new Date();
      const [updatedPayment] = await tx
        .update(payments)
        .set({
          status: 'VOIDED',
          voidedAt: now,
          voidReason: input.reason ?? null,
          updatedAt: now,
        })
        .where(and(eq(payments.companyId, companyId), eq(payments.id, id)))
        .returning();

      const [sumRow] = await tx
        .select({
          total: sql<string>`COALESCE(SUM(${payments.amount}), 0)::numeric(12,2)::text`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.companyId, companyId),
            eq(payments.invoiceId, invoice.id),
            eq(payments.status, 'ACTIVE'),
          ),
        );

      const newPaidMinor = parseMoneyToMinorUnits(sumRow?.total ?? '0.00');
      const totalMinor = parseMoneyToMinorUnits(invoice.totalAmount);
      const newStatus =
        newPaidMinor === 0n
          ? 'ISSUED'
          : newPaidMinor >= totalMinor
            ? 'PAID'
            : 'PARTIALLY_PAID';
      const newAmountPaid = formatMinorUnitsToMoney(newPaidMinor);

      await tx
        .update(invoices)
        .set({
          amountPaid: newAmountPaid,
          status: newStatus,
          paidAt: newStatus === 'PAID' ? invoice.paidAt : null,
          updatedAt: now,
        })
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, invoice.id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'payment.voided',
        entityType: 'payment',
        entityId: id,
        oldValues: {
          paymentStatus: payment.status,
          invoiceStatus: invoice.status,
          amountPaid: invoice.amountPaid,
        },
        newValues: {
          paymentId: updatedPayment.id,
          paymentNumber: updatedPayment.paymentNumber,
          paymentStatus: updatedPayment.status,
          amount: updatedPayment.amount,
          voidedAt: now.toISOString(),
          voidReason: updatedPayment.voidReason,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          invoiceStatus: newStatus,
          amountPaid: newAmountPaid,
        },
        ipAddress: ipAddress ?? null,
      });

      return toPaymentSummary(updatedPayment, {
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        customerNameSnapshot: invoice.customerNameSnapshot,
      });
    });
  }
}
