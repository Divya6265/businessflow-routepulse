import { z } from 'zod';
import {
  CatalogStatusSchema,
  StockMovementTypeSchema,
  TransferStatusSchema,
} from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';

// Quantities (integer units for MVP; schema stays extensible for future decimal precision)
export const QuantitySchema = z
  .number()
  .int('Quantity must be a whole integer')
  .min(1, 'Quantity must be at least 1')
  .max(1_000_000_000);

export const AdjustmentQuantitySchema = z
  .number()
  .int('Quantity change must be a whole integer')
  .min(-1_000_000_000)
  .max(1_000_000_000)
  .refine((n) => n !== 0, 'Quantity change must be non-zero');

// Warehouses
export const WarehouseQuerySchema = PaginationQuerySchema.extend({
  status: CatalogStatusSchema.optional(),
  sortBy: z.enum(['name', 'code', 'created_at']).default('name'),
});
export type WarehouseQuery = z.infer<typeof WarehouseQuerySchema>;

export const CreateWarehouseSchema = z.object({
  name: z.string().trim().min(1, 'Warehouse name is required').max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Warehouse code is required')
    .max(40)
    .regex(/^[A-Z0-9_-]+$/, 'Code may only contain uppercase letters, numbers, _ and -'),
  address: z.string().trim().max(500).nullable().optional(),
  status: CatalogStatusSchema.default('ACTIVE'),
});
export type CreateWarehouseInput = z.infer<typeof CreateWarehouseSchema>;

export const UpdateWarehouseSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(1)
      .max(40)
      .regex(/^[A-Z0-9_-]+$/, 'Code may only contain uppercase letters, numbers, _ and -')
      .optional(),
    address: z.string().trim().max(500).nullable().optional(),
    status: CatalogStatusSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.code !== undefined ||
      v.address !== undefined ||
      v.status !== undefined,
    { message: 'At least one warehouse field must be provided' },
  );
export type UpdateWarehouseInput = z.infer<typeof UpdateWarehouseSchema>;

export const WarehouseSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  name: z.string(),
  code: z.string(),
  address: z.string().nullable(),
  status: CatalogStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WarehouseSummary = z.infer<typeof WarehouseSummarySchema>;

// Inventory Balances & Movements
export const InventoryQuerySchema = PaginationQuerySchema.extend({
  warehouseId: z.string().uuid().optional(),
  productVariantId: z.string().uuid().optional(),
  lowStock: z.coerce.boolean().optional(),
  lowStockThreshold: z.coerce.number().int().min(0).default(10),
  sortBy: z.enum(['updated_at', 'quantity_on_hand', 'quantity_available']).default('updated_at'),
});
export type InventoryQuery = z.infer<typeof InventoryQuerySchema>;

export const InventoryBalanceSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  warehouseName: z.string(),
  warehouseCode: z.string(),
  productId: z.string().uuid(),
  productName: z.string(),
  productVariantId: z.string().uuid(),
  variantName: z.string(),
  sku: z.string(),
  quantityOnHand: z.number().int(),
  quantityReserved: z.number().int(),
  quantityAvailable: z.number().int(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type InventoryBalanceSummary = z.infer<typeof InventoryBalanceSummarySchema>;

export const StockMovementQuerySchema = PaginationQuerySchema.extend({
  warehouseId: z.string().uuid().optional(),
  productVariantId: z.string().uuid().optional(),
  movementType: StockMovementTypeSchema.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  sortBy: z.enum(['created_at']).default('created_at'),
});
export type StockMovementQuery = z.infer<typeof StockMovementQuerySchema>;

export const StockMovementSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  warehouseName: z.string(),
  productVariantId: z.string().uuid(),
  productName: z.string(),
  variantName: z.string(),
  sku: z.string(),
  movementType: StockMovementTypeSchema,
  quantity: z.number().int(),
  referenceType: z.string().nullable(),
  referenceId: z.string().uuid().nullable(),
  notes: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type StockMovementSummary = z.infer<typeof StockMovementSummarySchema>;

export const CreateStockAdjustmentSchema = z.object({
  warehouseId: z.string().uuid('Warehouse is required'),
  productVariantId: z.string().uuid('Product variant is required'),
  quantityChange: AdjustmentQuantitySchema,
  reason: z.string().trim().min(3, 'Adjustment reason must be at least 3 characters').max(200),
  notes: z.string().trim().max(500).nullable().optional(),
});
export type CreateStockAdjustmentInput = z.infer<typeof CreateStockAdjustmentSchema>;

// Inventory Transfers
export const TransferQuerySchema = PaginationQuerySchema.extend({
  warehouseId: z.string().uuid().optional(),
  status: TransferStatusSchema.optional(),
  sortBy: z.enum(['created_at']).default('created_at'),
});
export type TransferQuery = z.infer<typeof TransferQuerySchema>;

export const CreateTransferItemSchema = z.object({
  productVariantId: z.string().uuid('Product variant is required'),
  quantity: QuantitySchema,
});
export type CreateTransferItemInput = z.infer<typeof CreateTransferItemSchema>;

export const CreateInventoryTransferSchema = z
  .object({
    sourceWarehouseId: z.string().uuid('Source warehouse is required'),
    destinationWarehouseId: z.string().uuid('Destination warehouse is required'),
    notes: z.string().trim().max(500).nullable().optional(),
    items: z.array(CreateTransferItemSchema).min(1, 'At least one transfer item is required'),
  })
  .superRefine((data, ctx) => {
    if (data.sourceWarehouseId === data.destinationWarehouseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['destinationWarehouseId'],
        message: 'Destination warehouse must differ from source warehouse',
      });
    }

    const seenVariants = new Set<string>();
    data.items.forEach((item, index) => {
      if (seenVariants.has(item.productVariantId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'productVariantId'],
          message: 'Duplicate product variant in transfer items',
        });
      }
      seenVariants.add(item.productVariantId);
    });
  });
export type CreateInventoryTransferInput = z.infer<typeof CreateInventoryTransferSchema>;

export const InventoryTransferItemSummarySchema = z.object({
  id: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productName: z.string(),
  variantName: z.string(),
  sku: z.string(),
  quantity: z.number().int(),
});
export type InventoryTransferItemSummary = z.infer<typeof InventoryTransferItemSummarySchema>;

export const InventoryTransferSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  sourceWarehouseId: z.string().uuid(),
  sourceWarehouseName: z.string(),
  destinationWarehouseId: z.string().uuid(),
  destinationWarehouseName: z.string(),
  status: TransferStatusSchema,
  notes: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  itemCount: z.number().int(),
  totalQuantity: z.number().int(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type InventoryTransferSummary = z.infer<typeof InventoryTransferSummarySchema>;

export const InventoryTransferDetailSchema = InventoryTransferSummarySchema.extend({
  items: z.array(InventoryTransferItemSummarySchema),
});
export type InventoryTransferDetail = z.infer<typeof InventoryTransferDetailSchema>;
