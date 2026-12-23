import { sql } from 'drizzle-orm';
import {
  check,
  date,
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
import { customers, suppliers } from './businessflow-partners.schema';
import { companies } from './companies.schema';
import { users } from './users.schema';

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id').notNull(),
    defaultWarehouseId: uuid('default_warehouse_id'),
    orderNumber: varchar('order_number', { length: 60 }).notNull(),
    orderDate: date('order_date', { mode: 'string' }).notNull(),
    expectedDate: date('expected_date', { mode: 'string' }),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('purchase_orders_company_id_id_uq').on(table.companyId, table.id),
    unique('purchase_orders_company_order_number_uq').on(table.companyId, table.orderNumber),
    foreignKey({
      columns: [table.companyId, table.supplierId],
      foreignColumns: [suppliers.companyId, suppliers.id],
      name: 'purchase_orders_company_supplier_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.defaultWarehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'purchase_orders_company_warehouse_fk',
    }).onDelete('restrict'),
    index('purchase_orders_company_status_idx').on(table.companyId, table.status),
    index('purchase_orders_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 160 }).notNull(),
    skuSnapshot: varchar('sku_snapshot', { length: 80 }).notNull(),
    quantity: integer('quantity').notNull(),
    receivedQuantity: integer('received_quantity').notNull().default(0),
    unitCost: numeric('unit_cost', { precision: 12, scale: 2 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.companyId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.companyId, purchaseOrders.id],
      name: 'purchase_order_items_company_po_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'purchase_order_items_company_variant_fk',
    }).onDelete('restrict'),
    check('purchase_order_items_qty_pos_chk', sql`${table.quantity} > 0`),
    check(
      'purchase_order_items_received_bounds_chk',
      sql`${table.receivedQuantity} >= 0 AND ${table.receivedQuantity} <= ${table.quantity}`,
    ),
    index('purchase_order_items_company_po_idx').on(table.companyId, table.purchaseOrderId),
  ],
);

export const salesOrders = pgTable(
  'sales_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    orderNumber: varchar('order_number', { length: 60 }).notNull(),
    orderDate: date('order_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_orders_company_id_id_uq').on(table.companyId, table.id),
    unique('sales_orders_company_order_number_uq').on(table.companyId, table.orderNumber),
    foreignKey({
      columns: [table.companyId, table.customerId],
      foreignColumns: [customers.companyId, customers.id],
      name: 'sales_orders_company_customer_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
      name: 'sales_orders_company_warehouse_fk',
    }).onDelete('restrict'),
    index('sales_orders_company_status_idx').on(table.companyId, table.status),
    index('sales_orders_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const salesOrderItems = pgTable(
  'sales_order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    salesOrderId: uuid('sales_order_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 160 }).notNull(),
    skuSnapshot: varchar('sku_snapshot', { length: 80 }).notNull(),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_order_items_company_id_id_uq').on(table.companyId, table.id),
    foreignKey({
      columns: [table.companyId, table.salesOrderId],
      foreignColumns: [salesOrders.companyId, salesOrders.id],
      name: 'sales_order_items_company_so_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'sales_order_items_company_variant_fk',
    }).onDelete('restrict'),
    check('sales_order_items_qty_pos_chk', sql`${table.quantity} > 0`),
    index('sales_order_items_company_so_idx').on(table.companyId, table.salesOrderId),
  ],
);
