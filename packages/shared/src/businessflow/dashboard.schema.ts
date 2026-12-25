import { z } from 'zod';
import { SalesOrderStatusSchema, StockMovementTypeSchema } from '../common/enums';

const NonNegativeIntSchema = z.number().int().min(0);

// Supports aggregated totals up to NUMERIC(18, 2) without floating-point precision loss.
export const AGGREGATE_MONEY_REGEX = /^(0|[1-9]\d{0,15})(\.\d{2})$/;

export const AggregateMoneyStringSchema = z
  .string()
  .regex(
    AGGREGATE_MONEY_REGEX,
    'Must be a valid non-negative decimal amount with exactly 2 decimal places',
  );
export type AggregateMoneyString = z.infer<typeof AggregateMoneyStringSchema>;

export const BusinessFlowDashboardQuerySchema = z.object({
  lowStockThreshold: z.coerce.number().int().min(0).max(10_000).default(10),
  recentLimit: z.coerce.number().int().min(1).max(10).default(5),
});
export type BusinessFlowDashboardQuery = z.infer<typeof BusinessFlowDashboardQuerySchema>;

export const SalesOrderStatusCountsSchema = z.object({
  DRAFT: NonNegativeIntSchema,
  CONFIRMED: NonNegativeIntSchema,
  PROCESSING: NonNegativeIntSchema,
  PARTIALLY_DELIVERED: NonNegativeIntSchema,
  DELIVERED: NonNegativeIntSchema,
  CANCELLED: NonNegativeIntSchema,
});
export type SalesOrderStatusCounts = z.infer<typeof SalesOrderStatusCountsSchema>;

export const PurchaseOrderStatusCountsSchema = z.object({
  DRAFT: NonNegativeIntSchema,
  CONFIRMED: NonNegativeIntSchema,
  PARTIALLY_RECEIVED: NonNegativeIntSchema,
  RECEIVED: NonNegativeIntSchema,
  CANCELLED: NonNegativeIntSchema,
});
export type PurchaseOrderStatusCounts = z.infer<typeof PurchaseOrderStatusCountsSchema>;

export const LowStockItemSchema = z.object({
  inventoryId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  warehouseName: z.string(),
  warehouseCode: z.string(),
  productId: z.string().uuid(),
  productName: z.string(),
  productVariantId: z.string().uuid(),
  variantName: z.string(),
  sku: z.string(),
  quantityOnHand: NonNegativeIntSchema,
  quantityReserved: NonNegativeIntSchema,
  quantityAvailable: z.number().int(),
});
export type LowStockItem = z.infer<typeof LowStockItemSchema>;

export const RecentSalesOrderItemSchema = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  orderDate: z.string(),
  status: SalesOrderStatusSchema,
  totalAmount: AggregateMoneyStringSchema,
  customerId: z.string().uuid(),
  customerName: z.string(),
  createdAt: z.string().datetime(),
});
export type RecentSalesOrderItem = z.infer<typeof RecentSalesOrderItemSchema>;

export const RecentStockMovementItemSchema = z.object({
  id: z.string().uuid(),
  movementType: StockMovementTypeSchema,
  quantity: z.number().int().refine((n) => n !== 0, 'Quantity must be non-zero'),
  warehouseName: z.string(),
  sku: z.string(),
  productName: z.string(),
  referenceType: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type RecentStockMovementItem = z.infer<typeof RecentStockMovementItemSchema>;

export const BusinessFlowDashboardSummarySchema = z.object({
  totalProducts: NonNegativeIntSchema,
  activeProducts: NonNegativeIntSchema,
  totalWarehouses: NonNegativeIntSchema,
  activeWarehouses: NonNegativeIntSchema,
  totalOnHandUnits: NonNegativeIntSchema,
  totalReservedUnits: NonNegativeIntSchema,
  inventoryValue: AggregateMoneyStringSchema,
  lowStockThreshold: z.number().int().min(0).max(10_000),
  lowStockCount: NonNegativeIntSchema,
  lowStockItems: z.array(LowStockItemSchema),
  salesByStatus: SalesOrderStatusCountsSchema,
  confirmedSalesValue: AggregateMoneyStringSchema,
  pendingPurchasesCount: NonNegativeIntSchema,
  draftPurchasesCount: NonNegativeIntSchema,
  purchasesByStatus: PurchaseOrderStatusCountsSchema,
  recentSalesOrders: z.array(RecentSalesOrderItemSchema),
  recentMovements: z.array(RecentStockMovementItemSchema),
});
export type BusinessFlowDashboardSummary = z.infer<typeof BusinessFlowDashboardSummarySchema>;
