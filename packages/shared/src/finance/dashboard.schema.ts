import { z } from 'zod';
import { AggregateMoneyStringSchema } from '../businessflow/dashboard.schema';
import { SignedAggregateMoneyStringSchema } from '../common/money';
import { ExpenseSummarySchema } from './expenses.schema';
import { InvoiceDateSchema, InvoiceSummarySchema } from './invoices.schema';
import { PaymentSummarySchema } from './payments.schema';

const NonNegativeIntSchema = z.number().int().min(0);
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const FinanceDashboardQuerySchema = z
  .object({
    from: InvoiceDateSchema.optional(),
    to: InvoiceDateSchema.optional(),
    recentLimit: z.coerce.number().int().min(1).max(10).default(5),
  })
  .superRefine((data, ctx) => {
    if (
      data.from &&
      data.to &&
      ISO_DATE_REGEX.test(data.from) &&
      ISO_DATE_REGEX.test(data.to) &&
      data.from > data.to
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'End date must be on or after start date',
      });
    }
  });
export type FinanceDashboardQuery = z.infer<typeof FinanceDashboardQuerySchema>;

export const ArAgingBucketSchema = z.object({
  count: NonNegativeIntSchema,
  amount: AggregateMoneyStringSchema,
});
export type ArAgingBucket = z.infer<typeof ArAgingBucketSchema>;

export const InvoiceEffectiveStatusCountsSchema = z.object({
  DRAFT: NonNegativeIntSchema,
  ISSUED: NonNegativeIntSchema,
  PARTIALLY_PAID: NonNegativeIntSchema,
  PAID: NonNegativeIntSchema,
  VOID: NonNegativeIntSchema,
  OVERDUE: NonNegativeIntSchema,
});
export type InvoiceEffectiveStatusCounts = z.infer<typeof InvoiceEffectiveStatusCountsSchema>;

export const ArAgingSummarySchema = z.object({
  current: ArAgingBucketSchema,
  days1To30: ArAgingBucketSchema,
  days31To60: ArAgingBucketSchema,
  days61To90: ArAgingBucketSchema,
  days90Plus: ArAgingBucketSchema,
});
export type ArAgingSummary = z.infer<typeof ArAgingSummarySchema>;

export const FinanceDashboardSummarySchema = z.object({
  periodFrom: z.string().nullable(),
  periodTo: z.string().nullable(),
  profitBasisLabels: z.object({
    accrual: z.string(),
    cash: z.string(),
  }),
  totalInvoiced: AggregateMoneyStringSchema,
  totalCollected: AggregateMoneyStringSchema,
  arOutstanding: AggregateMoneyStringSchema,
  overdueCount: NonNegativeIntSchema,
  overdueAmount: AggregateMoneyStringSchema,
  totalRecordedExpenses: AggregateMoneyStringSchema,
  netProfitAccrual: SignedAggregateMoneyStringSchema,
  netProfitCash: SignedAggregateMoneyStringSchema,
  invoicesByStatus: InvoiceEffectiveStatusCountsSchema,
  arAging: ArAgingSummarySchema,
  topOverdueInvoices: z.array(InvoiceSummarySchema),
  recentPayments: z.array(PaymentSummarySchema),
  recentExpenses: z.array(ExpenseSummarySchema),
});
export type FinanceDashboardSummary = z.infer<typeof FinanceDashboardSummarySchema>;
