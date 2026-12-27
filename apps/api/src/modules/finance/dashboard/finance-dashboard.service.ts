import { Injectable } from '@nestjs/common';
import {
  type ArAgingSummary,
  ExpenseStatusSchema,
  type FinanceDashboardQuery,
  type FinanceDashboardSummary,
  formatSignedMinorUnitsToMoney,
  type InvoiceEffectiveStatusCounts,
  InvoiceStatusSchema,
  parseSignedMoneyToMinorUnits,
  PaymentMethodSchema,
  PaymentStatusSchema,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import {
  expenseCategories,
  expenses,
  invoices,
  payments,
  salesOrders,
} from '../../../infrastructure/database/schema';

const TODAY_UTC_SQL = sql`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date`;

const AGE_BUCKET_SQL = sql<string>`CASE
  WHEN ${invoices.dueDate} >= ${TODAY_UTC_SQL} THEN 'current'
  WHEN (${TODAY_UTC_SQL} - ${invoices.dueDate}) BETWEEN 1 AND 30 THEN 'days1To30'
  WHEN (${TODAY_UTC_SQL} - ${invoices.dueDate}) BETWEEN 31 AND 60 THEN 'days31To60'
  WHEN (${TODAY_UTC_SQL} - ${invoices.dueDate}) BETWEEN 61 AND 90 THEN 'days61To90'
  ELSE 'days90Plus'
END`;

const PROFIT_BASIS_LABELS = {
  accrual: 'Total Invoiced − Recorded Expenses',
  cash: 'Total Collected − Recorded Expenses',
} as const;

@Injectable()
export class FinanceDashboardService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getSummary(
    companyId: string,
    query: FinanceDashboardQuery,
  ): Promise<FinanceDashboardSummary> {
    const { from, to, recentLimit } = query;

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      // Execute all queries sequentially on the single transaction client (node-postgres).
      const invoicedConditions = [
        eq(invoices.companyId, companyId),
        inArray(invoices.status, ['ISSUED', 'PARTIALLY_PAID', 'PAID']),
      ];
      if (from) {
        invoicedConditions.push(gte(invoices.issueDate, from));
      }
      if (to) {
        invoicedConditions.push(lte(invoices.issueDate, to));
      }

      const [invoicedRow] = await tx
        .select({
          totalInvoiced: sql<string>`COALESCE(SUM(${invoices.totalAmount}), 0)::numeric(18,2)::text`,
        })
        .from(invoices)
        .where(and(...invoicedConditions));

      const paymentConditions = [
        eq(payments.companyId, companyId),
        eq(payments.status, 'ACTIVE'),
      ];
      if (from) {
        paymentConditions.push(gte(payments.paymentDate, from));
      }
      if (to) {
        paymentConditions.push(lte(payments.paymentDate, to));
      }

      const [collectedRow] = await tx
        .select({
          totalCollected: sql<string>`COALESCE(SUM(${payments.amount}), 0)::numeric(18,2)::text`,
        })
        .from(payments)
        .where(and(...paymentConditions));

      const expenseConditions = [
        eq(expenses.companyId, companyId),
        eq(expenses.status, 'RECORDED'),
      ];
      if (from) {
        expenseConditions.push(gte(expenses.expenseDate, from));
      }
      if (to) {
        expenseConditions.push(lte(expenses.expenseDate, to));
      }

      const [expensesRow] = await tx
        .select({
          totalRecordedExpenses: sql<string>`COALESCE(SUM(${expenses.amount}), 0)::numeric(18,2)::text`,
        })
        .from(expenses)
        .where(and(...expenseConditions));

      const totalInvoiced = invoicedRow?.totalInvoiced ?? '0.00';
      const totalCollected = collectedRow?.totalCollected ?? '0.00';
      const totalRecordedExpenses = expensesRow?.totalRecordedExpenses ?? '0.00';

      const totalInvoicedMinor = parseSignedMoneyToMinorUnits(totalInvoiced);
      const totalCollectedMinor = parseSignedMoneyToMinorUnits(totalCollected);
      const totalRecordedExpensesMinor = parseSignedMoneyToMinorUnits(totalRecordedExpenses);

      const netProfitAccrual = formatSignedMinorUnitsToMoney(
        totalInvoicedMinor - totalRecordedExpensesMinor,
      );
      const netProfitCash = formatSignedMinorUnitsToMoney(
        totalCollectedMinor - totalRecordedExpensesMinor,
      );

      // Point-in-time open AR & overdue metrics across active receivable invoices.
      const openArCondition = and(
        eq(invoices.companyId, companyId),
        inArray(invoices.status, ['ISSUED', 'PARTIALLY_PAID']),
        sql`${invoices.totalAmount} > ${invoices.amountPaid}`,
      );

      const [arTotalsRow] = await tx
        .select({
          arOutstanding: sql<string>`COALESCE(SUM(${invoices.totalAmount} - ${invoices.amountPaid}), 0)::numeric(18,2)::text`,
          overdueCount: sql<number>`COUNT(*) FILTER (WHERE ${invoices.dueDate} < ${TODAY_UTC_SQL})::int`,
          overdueAmount: sql<string>`COALESCE(SUM(${invoices.totalAmount} - ${invoices.amountPaid}) FILTER (WHERE ${invoices.dueDate} < ${TODAY_UTC_SQL}), 0)::numeric(18,2)::text`,
        })
        .from(invoices)
        .where(openArCondition);

      const overdueCount = Number(arTotalsRow?.overdueCount ?? 0);

      const invoiceStatusRows = await tx
        .select({
          status: invoices.status,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(invoices)
        .where(eq(invoices.companyId, companyId))
        .groupBy(invoices.status);

      const invoicesByStatus: InvoiceEffectiveStatusCounts = {
        DRAFT: 0,
        ISSUED: 0,
        PARTIALLY_PAID: 0,
        PAID: 0,
        VOID: 0,
        OVERDUE: overdueCount,
      };
      for (const row of invoiceStatusRows) {
        const parsedStatus = InvoiceStatusSchema.safeParse(row.status);
        if (parsedStatus.success) {
          invoicesByStatus[parsedStatus.data] = Number(row.count);
        }
      }

      const arAgingRows = await tx
        .select({
          bucket: AGE_BUCKET_SQL,
          count: sql<number>`COUNT(*)::int`,
          amount: sql<string>`COALESCE(SUM(${invoices.totalAmount} - ${invoices.amountPaid}), 0)::numeric(18,2)::text`,
        })
        .from(invoices)
        .where(openArCondition)
        .groupBy(AGE_BUCKET_SQL);

      const arAging: ArAgingSummary = {
        current: { count: 0, amount: '0.00' },
        days1To30: { count: 0, amount: '0.00' },
        days31To60: { count: 0, amount: '0.00' },
        days61To90: { count: 0, amount: '0.00' },
        days90Plus: { count: 0, amount: '0.00' },
      };
      for (const row of arAgingRows) {
        switch (row.bucket) {
          case 'current':
          case 'days1To30':
          case 'days31To60':
          case 'days61To90':
          case 'days90Plus':
            arAging[row.bucket] = {
              count: Number(row.count),
              amount: row.amount,
            };
            break;
        }
      }

      const topOverdueRows = await tx
        .select({
          id: invoices.id,
          companyId: invoices.companyId,
          customerId: invoices.customerId,
          customerNameSnapshot: invoices.customerNameSnapshot,
          salesOrderId: invoices.salesOrderId,
          salesOrderNumber: salesOrders.orderNumber,
          invoiceNumber: invoices.invoiceNumber,
          issueDate: invoices.issueDate,
          dueDate: invoices.dueDate,
          status: invoices.status,
          subtotal: invoices.subtotal,
          discountAmount: invoices.discountAmount,
          taxAmount: invoices.taxAmount,
          totalAmount: invoices.totalAmount,
          amountPaid: invoices.amountPaid,
          amountDue: sql<string>`(${invoices.totalAmount} - ${invoices.amountPaid})::numeric(12,2)::text`,
          daysOverdue: sql<number>`(${TODAY_UTC_SQL} - ${invoices.dueDate})::int`,
          notes: invoices.notes,
          createdBy: invoices.createdBy,
          createdAt: invoices.createdAt,
          updatedAt: invoices.updatedAt,
        })
        .from(invoices)
        .leftJoin(
          salesOrders,
          and(
            eq(salesOrders.companyId, invoices.companyId),
            eq(salesOrders.id, invoices.salesOrderId),
          ),
        )
        .where(and(openArCondition, sql`${invoices.dueDate} < ${TODAY_UTC_SQL}`))
        .orderBy(asc(invoices.dueDate), asc(invoices.id))
        .limit(recentLimit);

      const recentPaymentRows = await tx
        .select({
          id: payments.id,
          companyId: payments.companyId,
          invoiceId: payments.invoiceId,
          invoiceNumber: invoices.invoiceNumber,
          customerId: invoices.customerId,
          customerName: invoices.customerNameSnapshot,
          paymentNumber: payments.paymentNumber,
          amount: payments.amount,
          paymentDate: payments.paymentDate,
          paymentMethod: payments.paymentMethod,
          reference: payments.reference,
          notes: payments.notes,
          status: payments.status,
          voidedAt: payments.voidedAt,
          voidReason: payments.voidReason,
          recordedBy: payments.recordedBy,
          createdAt: payments.createdAt,
          updatedAt: payments.updatedAt,
        })
        .from(payments)
        .innerJoin(
          invoices,
          and(
            eq(invoices.companyId, payments.companyId),
            eq(invoices.id, payments.invoiceId),
          ),
        )
        .where(and(eq(payments.companyId, companyId), eq(payments.status, 'ACTIVE')))
        .orderBy(desc(payments.paymentDate), desc(payments.createdAt), desc(payments.id))
        .limit(recentLimit);

      const recentExpenseRows = await tx
        .select({
          id: expenses.id,
          companyId: expenses.companyId,
          categoryId: expenses.categoryId,
          categoryName: expenseCategories.name,
          expenseNumber: expenses.expenseNumber,
          vendorName: expenses.vendorName,
          description: expenses.description,
          amount: expenses.amount,
          expenseDate: expenses.expenseDate,
          reference: expenses.reference,
          notes: expenses.notes,
          status: expenses.status,
          receiptFileId: expenses.receiptFileId,
          voidedAt: expenses.voidedAt,
          voidReason: expenses.voidReason,
          recordedAt: expenses.recordedAt,
          createdBy: expenses.createdBy,
          createdAt: expenses.createdAt,
          updatedAt: expenses.updatedAt,
        })
        .from(expenses)
        .innerJoin(
          expenseCategories,
          and(
            eq(expenseCategories.companyId, expenses.companyId),
            eq(expenseCategories.id, expenses.categoryId),
          ),
        )
        .where(and(eq(expenses.companyId, companyId), ne(expenses.status, 'VOIDED')))
        .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt), desc(expenses.id))
        .limit(recentLimit);

      return {
        periodFrom: from ?? null,
        periodTo: to ?? null,
        profitBasisLabels: {
          accrual: PROFIT_BASIS_LABELS.accrual,
          cash: PROFIT_BASIS_LABELS.cash,
        },
        totalInvoiced,
        totalCollected,
        arOutstanding: arTotalsRow?.arOutstanding ?? '0.00',
        overdueCount,
        overdueAmount: arTotalsRow?.overdueAmount ?? '0.00',
        totalRecordedExpenses,
        netProfitAccrual,
        netProfitCash,
        invoicesByStatus,
        arAging,
        topOverdueInvoices: topOverdueRows.map((row) => {
          const status = InvoiceStatusSchema.parse(row.status);
          const isOverdue = Number(row.daysOverdue) > 0;
          return {
            id: row.id,
            companyId: row.companyId,
            customerId: row.customerId,
            customerNameSnapshot: row.customerNameSnapshot,
            salesOrderId: row.salesOrderId ?? null,
            salesOrderNumber: row.salesOrderNumber ?? null,
            invoiceNumber: row.invoiceNumber,
            issueDate: row.issueDate,
            dueDate: row.dueDate,
            status,
            effectiveStatus: isOverdue ? 'OVERDUE' : status,
            isOverdue,
            subtotal: row.subtotal,
            discountAmount: row.discountAmount,
            taxAmount: row.taxAmount,
            totalAmount: row.totalAmount,
            amountPaid: row.amountPaid,
            amountDue: row.amountDue,
            notes: row.notes ?? null,
            createdBy: row.createdBy ?? null,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          };
        }),
        recentPayments: recentPaymentRows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          invoiceId: row.invoiceId,
          invoiceNumber: row.invoiceNumber,
          customerId: row.customerId,
          customerName: row.customerName,
          paymentNumber: row.paymentNumber,
          amount: row.amount,
          paymentDate: row.paymentDate,
          paymentMethod: PaymentMethodSchema.parse(row.paymentMethod),
          reference: row.reference ?? null,
          notes: row.notes ?? null,
          status: PaymentStatusSchema.parse(row.status),
          voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
          voidReason: row.voidReason ?? null,
          recordedBy: row.recordedBy ?? null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
        recentExpenses: recentExpenseRows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          categoryId: row.categoryId,
          categoryName: row.categoryName,
          expenseNumber: row.expenseNumber,
          vendorName: row.vendorName,
          description: row.description,
          amount: row.amount,
          expenseDate: row.expenseDate,
          reference: row.reference ?? null,
          notes: row.notes ?? null,
          status: ExpenseStatusSchema.parse(row.status),
          receiptFileId: row.receiptFileId ?? null,
          voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
          voidReason: row.voidReason ?? null,
          recordedAt: row.recordedAt ? row.recordedAt.toISOString() : null,
          createdBy: row.createdBy ?? null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    });
  }
}
