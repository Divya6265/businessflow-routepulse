import { z } from 'zod';
import { PurchaseOrderStatusSchema, SalesOrderStatusSchema } from '../common/enums';
import { MoneyStringSchema, parseMoneyToMinorUnits } from '../common/money';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { QuantitySchema } from './inventory.schema';

export const OrderDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO YYYY-MM-DD date');

export const IdempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency-Key cannot be empty')
  .max(128, 'Idempotency-Key must be at most 128 characters')
  .regex(/^[A-Za-z0-9._-]+$/, 'Idempotency-Key contains invalid characters');
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>;

// Purchase Orders
export const PurchaseOrderQuerySchema = PaginationQuerySchema.extend({
  status: PurchaseOrderStatusSchema.optional(),
  supplierId: z.string().uuid().optional(),
  from: OrderDateSchema.optional(),
  to: OrderDateSchema.optional(),
  sortBy: z.enum(['created_at', 'order_date', 'order_number']).default('created_at'),
});
export type PurchaseOrderQuery = z.infer<typeof PurchaseOrderQuerySchema>;

export const PurchaseOrderLineInputSchema = z
  .object({
    productVariantId: z.string().uuid('Product variant is required'),
    quantity: QuantitySchema,
    unitCost: MoneyStringSchema,
    discountAmount: MoneyStringSchema.default('0.00'),
    taxAmount: MoneyStringSchema.default('0.00'),
  })
  .superRefine((line, ctx) => {
    const gross = BigInt(line.quantity) * parseMoneyToMinorUnits(line.unitCost);
    const discount = parseMoneyToMinorUnits(line.discountAmount);
    if (discount > gross) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountAmount'],
        message: 'Line discount amount cannot exceed line subtotal',
      });
    }
  });
export type PurchaseOrderLineInput = z.infer<typeof PurchaseOrderLineInputSchema>;

export const CreatePurchaseOrderSchema = z.object({
  supplierId: z.string().uuid('Supplier is required'),
  defaultWarehouseId: z.string().uuid('Invalid default warehouse ID').nullable().optional(),
  orderNumber: z.string().trim().min(1).max(60).optional(),
  orderDate: OrderDateSchema,
  expectedDate: OrderDateSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(PurchaseOrderLineInputSchema).min(1, 'At least one purchase order item is required'),
});
export type CreatePurchaseOrderInput = z.infer<typeof CreatePurchaseOrderSchema>;

export const UpdatePurchaseOrderSchema = z
  .object({
    supplierId: z.string().uuid('Invalid supplier ID').optional(),
    defaultWarehouseId: z.string().uuid('Invalid default warehouse ID').nullable().optional(),
    orderDate: OrderDateSchema.optional(),
    expectedDate: OrderDateSchema.nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z
      .array(PurchaseOrderLineInputSchema)
      .min(1, 'At least one purchase order item is required')
      .optional(),
  })
  .refine(
    (v) =>
      v.supplierId !== undefined ||
      v.defaultWarehouseId !== undefined ||
      v.orderDate !== undefined ||
      v.expectedDate !== undefined ||
      v.notes !== undefined ||
      v.items !== undefined,
    { message: 'At least one purchase order field must be provided' },
  );
export type UpdatePurchaseOrderInput = z.infer<typeof UpdatePurchaseOrderSchema>;

export const ReceivePurchaseOrderItemSchema = z.object({
  purchaseOrderItemId: z.string().uuid('Purchase order item ID is required'),
  quantity: QuantitySchema,
});
export type ReceivePurchaseOrderItemInput = z.infer<typeof ReceivePurchaseOrderItemSchema>;

export const ReceivePurchaseOrderSchema = z
  .object({
    warehouseId: z.string().uuid('Invalid receiving warehouse ID').optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    items: z.array(ReceivePurchaseOrderItemSchema).min(1, 'At least one item to receive is required'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.items.forEach((item, index) => {
      if (seen.has(item.purchaseOrderItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'purchaseOrderItemId'],
          message: 'Duplicate purchase order item in receive payload',
        });
      }
      seen.add(item.purchaseOrderItemId);
    });
  });
export type ReceivePurchaseOrderInput = z.infer<typeof ReceivePurchaseOrderSchema>;

export const PurchaseOrderItemSummarySchema = z.object({
  id: z.string().uuid(),
  purchaseOrderId: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productNameSnapshot: z.string(),
  variantNameSnapshot: z.string(),
  skuSnapshot: z.string(),
  quantity: z.number().int(),
  receivedQuantity: z.number().int(),
  unitCost: z.string(),
  discountAmount: z.string(),
  taxAmount: z.string(),
  totalAmount: z.string(),
});
export type PurchaseOrderItemSummary = z.infer<typeof PurchaseOrderItemSummarySchema>;

export const PurchaseOrderSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  defaultWarehouseId: z.string().uuid().nullable(),
  defaultWarehouseName: z.string().nullable(),
  orderNumber: z.string(),
  orderDate: z.string(),
  expectedDate: z.string().nullable(),
  status: PurchaseOrderStatusSchema,
  subtotal: z.string(),
  taxAmount: z.string(),
  discountAmount: z.string(),
  totalAmount: z.string(),
  notes: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PurchaseOrderSummary = z.infer<typeof PurchaseOrderSummarySchema>;

export const PurchaseOrderDetailSchema = PurchaseOrderSummarySchema.extend({
  items: z.array(PurchaseOrderItemSummarySchema),
});
export type PurchaseOrderDetail = z.infer<typeof PurchaseOrderDetailSchema>;

// Sales Orders
export const SalesOrderQuerySchema = PaginationQuerySchema.extend({
  status: SalesOrderStatusSchema.optional(),
  customerId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  from: OrderDateSchema.optional(),
  to: OrderDateSchema.optional(),
  sortBy: z.enum(['created_at', 'order_date', 'order_number']).default('created_at'),
});
export type SalesOrderQuery = z.infer<typeof SalesOrderQuerySchema>;

export const SalesOrderLineInputSchema = z
  .object({
    productVariantId: z.string().uuid('Product variant is required'),
    quantity: QuantitySchema,
    unitPrice: MoneyStringSchema,
    discountAmount: MoneyStringSchema.default('0.00'),
    taxAmount: MoneyStringSchema.default('0.00'),
  })
  .superRefine((line, ctx) => {
    const gross = BigInt(line.quantity) * parseMoneyToMinorUnits(line.unitPrice);
    const discount = parseMoneyToMinorUnits(line.discountAmount);
    if (discount > gross) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountAmount'],
        message: 'Line discount amount cannot exceed line subtotal',
      });
    }
  });
export type SalesOrderLineInput = z.infer<typeof SalesOrderLineInputSchema>;

export const CreateSalesOrderSchema = z.object({
  customerId: z.string().uuid('Customer is required'),
  warehouseId: z.string().uuid('Warehouse is required'),
  orderNumber: z.string().trim().min(1).max(60).optional(),
  orderDate: OrderDateSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(SalesOrderLineInputSchema).min(1, 'At least one sales order item is required'),
});
export type CreateSalesOrderInput = z.infer<typeof CreateSalesOrderSchema>;

export const UpdateSalesOrderSchema = z
  .object({
    customerId: z.string().uuid('Invalid customer ID').optional(),
    warehouseId: z.string().uuid('Invalid warehouse ID').optional(),
    orderDate: OrderDateSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z
      .array(SalesOrderLineInputSchema)
      .min(1, 'At least one sales order item is required')
      .optional(),
  })
  .refine(
    (v) =>
      v.customerId !== undefined ||
      v.warehouseId !== undefined ||
      v.orderDate !== undefined ||
      v.notes !== undefined ||
      v.items !== undefined,
    { message: 'At least one sales order field must be provided' },
  );
export type UpdateSalesOrderInput = z.infer<typeof UpdateSalesOrderSchema>;

export const SalesOrderItemSummarySchema = z.object({
  id: z.string().uuid(),
  salesOrderId: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productNameSnapshot: z.string(),
  variantNameSnapshot: z.string(),
  skuSnapshot: z.string(),
  quantity: z.number().int(),
  unitPrice: z.string(),
  discountAmount: z.string(),
  taxAmount: z.string(),
  totalAmount: z.string(),
});
export type SalesOrderItemSummary = z.infer<typeof SalesOrderItemSummarySchema>;

export const SalesOrderSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  customerId: z.string().uuid(),
  customerName: z.string(),
  warehouseId: z.string().uuid(),
  warehouseName: z.string(),
  orderNumber: z.string(),
  orderDate: z.string(),
  status: SalesOrderStatusSchema,
  subtotal: z.string(),
  taxAmount: z.string(),
  discountAmount: z.string(),
  totalAmount: z.string(),
  notes: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SalesOrderSummary = z.infer<typeof SalesOrderSummarySchema>;

export const SalesOrderDetailSchema = SalesOrderSummarySchema.extend({
  items: z.array(SalesOrderItemSummarySchema),
});
export type SalesOrderDetail = z.infer<typeof SalesOrderDetailSchema>;
