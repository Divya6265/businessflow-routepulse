import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { productVariants } from './businessflow-catalog.schema';
import { companies } from './companies.schema';
import { users } from './users.schema';

export const warehouses = pgTable(
  'warehouses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    code: varchar('code', { length: 40 }).notNull(),
    address: text('address'),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('warehouses_company_id_id_uq').on(table.companyId, table.id),
    unique('warehouses_company_code_uq').on(table.companyId, table.code),
    index('warehouses_company_status_idx').on(table.companyId, table.status),
  ],
);

export const inventory = pgTable(
  'inventory',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    warehouseId: uuid('warehouse_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    quantityOnHand: integer('quantity_on_hand').notNull().default(0),
    quantityReserved: integer('quantity_reserved').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('inventory_company_warehouse_variant_uq').on(
      table.companyId,
      table.warehouseId,
      table.productVariantId,
    ),
    foreignKey({
      columns: [table.companyId, table.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'inventory_company_warehouse_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'inventory_company_variant_fk',
    }).onDelete('restrict'),
    check('inventory_on_hand_nonneg_chk', sql`${table.quantityOnHand} >= 0`),
    check('inventory_reserved_nonneg_chk', sql`${table.quantityReserved} >= 0`),
    check('inventory_available_nonneg_chk', sql`${table.quantityOnHand} >= ${table.quantityReserved}`),
    index('inventory_company_warehouse_idx').on(table.companyId, table.warehouseId),
  ],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    warehouseId: uuid('warehouse_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    movementType: varchar('movement_type', { length: 32 }).notNull(),
    quantity: integer('quantity').notNull(),
    referenceType: varchar('reference_type', { length: 64 }),
    referenceId: uuid('reference_id'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.companyId, table.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'stock_movements_company_warehouse_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'stock_movements_company_variant_fk',
    }).onDelete('restrict'),
    check('stock_movements_quantity_nonzero_chk', sql`${table.quantity} <> 0`),
    index('stock_movements_company_created_idx').on(table.companyId, table.createdAt),
    index('stock_movements_company_wh_variant_idx').on(
      table.companyId,
      table.warehouseId,
      table.productVariantId,
    ),
  ],
);

export const inventoryTransfers = pgTable(
  'inventory_transfers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    sourceWarehouseId: uuid('source_warehouse_id').notNull(),
    destinationWarehouseId: uuid('destination_warehouse_id').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('COMPLETED'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('inventory_transfers_company_id_id_uq').on(table.companyId, table.id),
    foreignKey({
      columns: [table.companyId, table.sourceWarehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'inventory_transfers_company_source_wh_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.destinationWarehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'inventory_transfers_company_dest_wh_fk',
    }).onDelete('restrict'),
    check(
      'inventory_transfers_diff_warehouses_chk',
      sql`${table.sourceWarehouseId} <> ${table.destinationWarehouseId}`,
    ),
    index('inventory_transfers_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const inventoryTransferItems = pgTable(
  'inventory_transfer_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    transferId: uuid('transfer_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.companyId, table.transferId],
      foreignColumns: [inventoryTransfers.companyId, inventoryTransfers.id],
      name: 'inventory_transfer_items_company_transfer_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'inventory_transfer_items_company_variant_fk',
    }).onDelete('restrict'),
    check('inventory_transfer_items_qty_pos_chk', sql`${table.quantity} > 0`),
    index('inventory_transfer_items_company_transfer_idx').on(table.companyId, table.transferId),
  ],
);
