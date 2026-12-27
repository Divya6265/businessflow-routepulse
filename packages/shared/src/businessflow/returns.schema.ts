import { z } from 'zod';
import {
  RefundMethodSchema,
  ReturnReasonSchema,
  ReturnStatusSchema,
} from '../common/enums';
import { MoneyStringSchema, PositiveMoneyStringSchema } from '../common/money';
import { PaginationQuerySchema } from '../common/pagination.schema';

export const RETURN_ELIGIBLE_SO_STATUSES = ['PARTIALLY_DELIVERED', 'DELIVERED'] as const;

export const CreateSalesReturnItemInputSchema = z.object({
  salesOrderItemId: z.string().uuid('Sales order item ID is required'),
  quantity: z.number().int('Quantity must be a whole integer').min(1).max(1_000_000_000),
  restock: z.boolean().default(true),
});
export type CreateSalesReturnItemInput = z.infer<typeof CreateSalesReturnItemInputSchema>;

export const CreateSalesReturnSchema = z
  .object({
    salesOrderId: z.string().uuid('Sales order ID is required'),
    warehouseId: z.string().uuid('Warehouse ID is required').optional(),
    reason: ReturnReasonSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z
      .array(CreateSalesReturnItemInputSchema)
      .min(1, 'At least one return item is required'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.items.forEach((item, index) => {
      if (seen.has(item.salesOrderItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'salesOrderItemId'],
          message: 'Duplicate sales order item in return payload',
        });
      }
      seen.add(item.salesOrderItemId);
    });
  });
export type CreateSalesReturnInput = z.infer<typeof CreateSalesReturnSchema>;

export const RejectSalesReturnSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type RejectSalesReturnInput = z.infer<typeof RejectSalesReturnSchema>;

export const ReceiveSalesReturnSchema = z.object({
  warehouseId: z.string().uuid('Invalid warehouse ID').optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type ReceiveSalesReturnInput = z.infer<typeof ReceiveSalesReturnSchema>;

export const RefundSalesReturnSchema = z.object({
  refundMethod: RefundMethodSchema,
  refundAmount: PositiveMoneyStringSchema.optional(),
  refundReference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type RefundSalesReturnInput = z.infer<typeof RefundSalesReturnSchema>;

export const SalesReturnQuerySchema = PaginationQuerySchema.extend({
  status: ReturnStatusSchema.optional(),
  salesOrderId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  sortBy: z.enum(['return_number', 'status', 'refund_amount', 'created_at']).default('created_at'),
});
export type SalesReturnQuery = z.infer<typeof SalesReturnQuerySchema>;

export const SalesReturnItemSummarySchema = z.object({
  id: z.string().uuid(),
  salesReturnId: z.string().uuid(),
  salesOrderItemId: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productNameSnapshot: z.string(),
  skuSnapshot: z.string(),
  quantity: z.number().int(),
  unitPriceSnapshot: MoneyStringSchema,
  lineTotal: MoneyStringSchema,
  restock: z.boolean(),
});
export type SalesReturnItemSummary = z.infer<typeof SalesReturnItemSummarySchema>;

export const SalesReturnSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  returnNumber: z.string(),
  salesOrderId: z.string().uuid(),
  salesOrderNumber: z.string(),
  customerId: z.string().uuid(),
  customerName: z.string(),
  warehouseId: z.string().uuid(),
  warehouseName: z.string(),
  status: ReturnStatusSchema,
  reason: ReturnReasonSchema,
  notes: z.string().nullable(),
  refundAmount: MoneyStringSchema,
  refundMethod: RefundMethodSchema.nullable(),
  refundReference: z.string().nullable(),
  itemCount: z.number().int(),
  totalQuantity: z.number().int(),
  requestedAt: z.string().datetime(),
  approvedAt: z.string().datetime().nullable(),
  receivedAt: z.string().datetime().nullable(),
  refundedAt: z.string().datetime().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SalesReturnSummary = z.infer<typeof SalesReturnSummarySchema>;

export const SalesReturnDetailSchema = SalesReturnSummarySchema.extend({
  items: z.array(SalesReturnItemSummarySchema),
});
export type SalesReturnDetail = z.infer<typeof SalesReturnDetailSchema>;
