import { z } from 'zod';
import { PaymentMethodSchema, PaymentStatusSchema } from '../common/enums';
import { PositiveMoneyStringSchema } from '../common/money';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { InvoiceDateSchema } from './invoices.schema';

export const CreatePaymentSchema = z.object({
  invoiceId: z.string().uuid('Invoice ID is required'),
  amount: PositiveMoneyStringSchema,
  paymentDate: InvoiceDateSchema,
  paymentMethod: PaymentMethodSchema,
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreatePaymentInput = z.infer<typeof CreatePaymentSchema>;

export const VoidPaymentSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type VoidPaymentInput = z.infer<typeof VoidPaymentSchema>;

export const PaymentQuerySchema = PaginationQuerySchema.extend({
  invoiceId: z.string().uuid().optional(),
  status: PaymentStatusSchema.optional(),
  paymentMethod: PaymentMethodSchema.optional(),
  from: InvoiceDateSchema.optional(),
  to: InvoiceDateSchema.optional(),
  sortBy: z.enum(['created_at', 'payment_date', 'payment_number']).default('created_at'),
});
export type PaymentQuery = z.infer<typeof PaymentQuerySchema>;

export const PaymentSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  invoiceNumber: z.string(),
  customerId: z.string().uuid(),
  customerName: z.string(),
  paymentNumber: z.string(),
  amount: z.string(),
  paymentDate: z.string(),
  paymentMethod: PaymentMethodSchema,
  reference: z.string().nullable(),
  notes: z.string().nullable(),
  status: PaymentStatusSchema,
  voidedAt: z.string().datetime().nullable(),
  voidReason: z.string().nullable(),
  recordedBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PaymentSummary = z.infer<typeof PaymentSummarySchema>;
