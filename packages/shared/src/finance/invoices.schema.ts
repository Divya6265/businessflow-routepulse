import { z } from 'zod';
import {
  InvoiceEffectiveStatusSchema,
  InvoiceStatusSchema,
  PaymentMethodSchema,
  PaymentStatusSchema,
  SalesOrderStatusSchema,
} from '../common/enums';
import { MONEY_REGEX, MoneyStringSchema, parseMoneyToMinorUnits } from '../common/money';
import { PaginationQuerySchema } from '../common/pagination.schema';

export const InvoiceDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO YYYY-MM-DD date');
export type InvoiceDate = z.infer<typeof InvoiceDateSchema>;

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const InvoiceQuantitySchema = z
  .number()
  .int('Quantity must be a whole integer')
  .min(1, 'Quantity must be at least 1')
  .max(1_000_000_000);

export const INVOICE_ELIGIBLE_SO_STATUSES = [
  'CONFIRMED',
  'PROCESSING',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
] as const;
export type InvoiceEligibleSalesOrderStatus = (typeof INVOICE_ELIGIBLE_SO_STATUSES)[number];

export const InvoiceLineInputSchema = z
  .object({
    productVariantId: z.string().uuid('Invalid product variant ID').nullable().optional(),
    description: z.string().trim().min(1, 'Line description is required').max(240),
    skuSnapshot: z.string().trim().max(80).nullable().optional(),
    quantity: InvoiceQuantitySchema,
    unitPrice: MoneyStringSchema,
    discountAmount: MoneyStringSchema.default('0.00'),
    taxAmount: MoneyStringSchema.default('0.00'),
  })
  .superRefine((line, ctx) => {
    const trimmedPrice = line.unitPrice.trim();
    const trimmedDiscount = line.discountAmount.trim();
    if (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      !MONEY_REGEX.test(trimmedPrice) ||
      !MONEY_REGEX.test(trimmedDiscount)
    ) {
      return;
    }
    const gross = BigInt(line.quantity) * parseMoneyToMinorUnits(trimmedPrice);
    const discount = parseMoneyToMinorUnits(trimmedDiscount);
    if (discount > gross) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountAmount'],
        message: 'Line discount amount cannot exceed line subtotal',
      });
    }
  });
export type InvoiceLineInput = z.infer<typeof InvoiceLineInputSchema>;

export const CreateInvoiceSchema = z
  .object({
    customerId: z.string().uuid('Customer is required'),
    invoiceNumber: z.string().trim().min(1).max(60).optional(),
    issueDate: InvoiceDateSchema,
    dueDate: InvoiceDateSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z.array(InvoiceLineInputSchema).min(1, 'At least one invoice line item is required'),
  })
  .superRefine((data, ctx) => {
    if (
      ISO_DATE_REGEX.test(data.issueDate) &&
      ISO_DATE_REGEX.test(data.dueDate) &&
      data.dueDate < data.issueDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'Due date must be on or after issue date',
      });
    }
  });
export type CreateInvoiceInput = z.infer<typeof CreateInvoiceSchema>;

export const CreateInvoiceFromSalesOrderLineSchema = z.object({
  salesOrderItemId: z.string().uuid('Sales order item ID is required'),
  quantity: InvoiceQuantitySchema,
  discountAmount: MoneyStringSchema.optional(),
  taxAmount: MoneyStringSchema.optional(),
});
export type CreateInvoiceFromSalesOrderLineInput = z.infer<
  typeof CreateInvoiceFromSalesOrderLineSchema
>;

export const CreateInvoiceFromSalesOrderSchema = z
  .object({
    salesOrderId: z.string().uuid('Sales order ID is required'),
    invoiceNumber: z.string().trim().min(1).max(60).optional(),
    issueDate: InvoiceDateSchema,
    dueDate: InvoiceDateSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z
      .array(CreateInvoiceFromSalesOrderLineSchema)
      .min(1, 'At least one sales order line item is required')
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (
      ISO_DATE_REGEX.test(data.issueDate) &&
      ISO_DATE_REGEX.test(data.dueDate) &&
      data.dueDate < data.issueDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'Due date must be on or after issue date',
      });
    }

    if (data.items) {
      const seen = new Set<string>();
      data.items.forEach((item, index) => {
        if (seen.has(item.salesOrderItemId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['items', index, 'salesOrderItemId'],
            message: 'Duplicate sales order item in invoice payload',
          });
        }
        seen.add(item.salesOrderItemId);
      });
    }
  });
export type CreateInvoiceFromSalesOrderInput = z.infer<typeof CreateInvoiceFromSalesOrderSchema>;

export const UpdateInvoiceSchema = z
  .object({
    customerId: z.string().uuid('Invalid customer ID').optional(),
    issueDate: InvoiceDateSchema.optional(),
    dueDate: InvoiceDateSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z
      .array(InvoiceLineInputSchema)
      .min(1, 'At least one invoice line item is required')
      .optional(),
  })
  .refine(
    (v) =>
      v.customerId !== undefined ||
      v.issueDate !== undefined ||
      v.dueDate !== undefined ||
      v.notes !== undefined ||
      v.items !== undefined,
    { message: 'At least one invoice field must be provided' },
  )
  .superRefine((data, ctx) => {
    if (
      data.issueDate &&
      data.dueDate &&
      ISO_DATE_REGEX.test(data.issueDate) &&
      ISO_DATE_REGEX.test(data.dueDate) &&
      data.dueDate < data.issueDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'Due date must be on or after issue date',
      });
    }
  });
export type UpdateInvoiceInput = z.infer<typeof UpdateInvoiceSchema>;

export const VoidInvoiceSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type VoidInvoiceInput = z.infer<typeof VoidInvoiceSchema>;

export const InvoiceQuerySchema = PaginationQuerySchema.extend({
  status: InvoiceEffectiveStatusSchema.optional(),
  customerId: z.string().uuid().optional(),
  salesOrderId: z.string().uuid().optional(),
  from: InvoiceDateSchema.optional(),
  to: InvoiceDateSchema.optional(),
  sortBy: z
    .enum(['created_at', 'issue_date', 'due_date', 'invoice_number'])
    .default('created_at'),
});
export type InvoiceQuery = z.infer<typeof InvoiceQuerySchema>;

export const InvoiceItemSummarySchema = z.object({
  id: z.string().uuid(),
  invoiceId: z.string().uuid(),
  salesOrderItemId: z.string().uuid().nullable(),
  productVariantId: z.string().uuid().nullable(),
  description: z.string(),
  skuSnapshot: z.string().nullable(),
  quantity: z.number().int(),
  unitPrice: z.string(),
  discountAmount: z.string(),
  taxAmount: z.string(),
  totalAmount: z.string(),
});
export type InvoiceItemSummary = z.infer<typeof InvoiceItemSummarySchema>;

export const InvoicePaymentSummarySchema = z.object({
  id: z.string().uuid(),
  paymentNumber: z.string(),
  amount: z.string(),
  paymentDate: z.string(),
  paymentMethod: PaymentMethodSchema,
  reference: z.string().nullable(),
  status: PaymentStatusSchema,
  voidedAt: z.string().datetime().nullable(),
  voidReason: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type InvoicePaymentSummary = z.infer<typeof InvoicePaymentSummarySchema>;

export const InvoiceSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  customerId: z.string().uuid(),
  customerNameSnapshot: z.string(),
  salesOrderId: z.string().uuid().nullable(),
  salesOrderNumber: z.string().nullable(),
  invoiceNumber: z.string(),
  issueDate: z.string(),
  dueDate: z.string(),
  status: InvoiceStatusSchema,
  effectiveStatus: InvoiceEffectiveStatusSchema,
  isOverdue: z.boolean(),
  subtotal: z.string(),
  discountAmount: z.string(),
  taxAmount: z.string(),
  totalAmount: z.string(),
  amountPaid: z.string(),
  amountDue: z.string(),
  notes: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type InvoiceSummary = z.infer<typeof InvoiceSummarySchema>;

export const InvoiceDetailSchema = InvoiceSummarySchema.extend({
  items: z.array(InvoiceItemSummarySchema),
  payments: z.array(InvoicePaymentSummarySchema),
  customerEmailSnapshot: z.string().nullable(),
  billingAddressSnapshot: z.string().nullable(),
  voidReason: z.string().nullable(),
  voidedAt: z.string().datetime().nullable(),
  issuedAt: z.string().datetime().nullable(),
  paidAt: z.string().datetime().nullable(),
});
export type InvoiceDetail = z.infer<typeof InvoiceDetailSchema>;

export const InvoiceableSalesOrderItemSchema = z.object({
  salesOrderItemId: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productNameSnapshot: z.string(),
  variantNameSnapshot: z.string(),
  skuSnapshot: z.string(),
  orderedQuantity: z.number().int(),
  invoicedQuantity: z.number().int(),
  remainingQuantity: z.number().int(),
  unitPrice: z.string(),
  discountAmount: z.string(),
  taxAmount: z.string(),
});
export type InvoiceableSalesOrderItem = z.infer<typeof InvoiceableSalesOrderItemSchema>;

export const InvoiceableSalesOrderSchema = z.object({
  salesOrderId: z.string().uuid(),
  salesOrderNumber: z.string(),
  orderDate: z.string(),
  status: SalesOrderStatusSchema,
  customerId: z.string().uuid(),
  customerName: z.string(),
  totalAmount: z.string(),
  items: z.array(InvoiceableSalesOrderItemSchema),
});
export type InvoiceableSalesOrder = z.infer<typeof InvoiceableSalesOrderSchema>;
