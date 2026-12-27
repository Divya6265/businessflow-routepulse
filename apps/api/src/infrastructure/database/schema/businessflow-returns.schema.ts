import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { productVariants } from './businessflow-catalog.schema';
import { warehouses } from './businessflow-inventory.schema';
import { salesOrderItems, salesOrders } from './businessflow-orders.schema';
import { customers } from './businessflow-partners.schema';
import { companies } from './companies.schema';
import { users } from './users.schema';

export const salesReturns = pgTable(
  'sales_returns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    returnNumber: varchar('return_number', { length: 60 }).notNull(),
    salesOrderId: uuid('sales_order_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('REQUESTED'),
    reason: varchar('reason', { length: 32 }).notNull(),
    notes: text('notes'),
    refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    refundMethod: varchar('refund_method', { length: 32 }),
    refundReference: varchar('refund_reference', { length: 120 }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_returns_company_id_id_uq').on(table.companyId, table.id),
    unique('sales_returns_company_return_number_uq').on(table.companyId, table.returnNumber),
    foreignKey({
      columns: [table.companyId, table.salesOrderId],
      foreignColumns: [salesOrders.companyId, salesOrders.id],
      name: 'sales_returns_company_so_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.customerId],
      foreignColumns: [customers.companyId, customers.id],
      name: 'sales_returns_company_customer_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'sales_returns_company_warehouse_fk',
    }).onDelete('restrict'),
    check(
      'sales_returns_status_chk',
      sql`${table.status} IN ('REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED', 'REJECTED', 'CANCELLED')`,
    ),
    check(
      'sales_returns_reason_chk',
      sql`${table.reason} IN ('DAMAGED', 'DEFECTIVE', 'WRONG_ITEM', 'CHANGED_MIND', 'OTHER')`,
    ),
    check('sales_returns_refund_nonneg_chk', sql`${table.refundAmount} >= 0`),
    index('sales_returns_company_status_idx').on(table.companyId, table.status),
    index('sales_returns_company_so_idx').on(table.companyId, table.salesOrderId),
    index('sales_returns_company_customer_idx').on(table.companyId, table.customerId),
    index('sales_returns_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const salesReturnItems = pgTable(
  'sales_return_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    salesReturnId: uuid('sales_return_id').notNull(),
    salesOrderItemId: uuid('sales_order_item_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 160 }).notNull(),
    skuSnapshot: varchar('sku_snapshot', { length: 80 }).notNull(),
    quantity: integer('quantity').notNull(),
    unitPriceSnapshot: numeric('unit_price_snapshot', { precision: 12, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
    restock: boolean('restock').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_return_items_company_return_so_item_uq').on(
      table.companyId,
      table.salesReturnId,
      table.salesOrderItemId,
    ),
    foreignKey({
      columns: [table.companyId, table.salesReturnId],
      foreignColumns: [salesReturns.companyId, salesReturns.id],
      name: 'sales_return_items_company_return_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.salesOrderItemId],
      foreignColumns: [salesOrderItems.companyId, salesOrderItems.id],
      name: 'sales_return_items_company_so_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'sales_return_items_company_variant_fk',
    }).onDelete('restrict'),
    check('sales_return_items_qty_pos_chk', sql`${table.quantity} > 0`),
    check('sales_return_items_unit_price_nonneg_chk', sql`${table.unitPriceSnapshot} >= 0`),
    check('sales_return_items_line_total_nonneg_chk', sql`${table.lineTotal} >= 0`),
    index('sales_return_items_company_return_idx').on(table.companyId, table.salesReturnId),
    index('sales_return_items_company_so_item_idx').on(table.companyId, table.salesOrderItemId),
  ],
);
