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
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { productVariants } from './businessflow-catalog.schema';
import { salesOrderItems, salesOrders } from './businessflow-orders.schema';
import { customers } from './businessflow-partners.schema';
import { companies } from './companies.schema';
import { files } from './files.schema';
import { users } from './users.schema';

export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    unique('expense_categories_company_id_id_uq').on(table.companyId, table.id),
    uniqueIndex('expense_categories_company_name_uq')
      .on(table.companyId, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} IS NULL`),
    check('expense_categories_status_chk', sql`${table.status} IN ('ACTIVE', 'INACTIVE')`),
    index('expense_categories_company_status_idx').on(table.companyId, table.status),
    index('expense_categories_company_deleted_idx').on(table.companyId, table.deletedAt),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').notNull(),
    salesOrderId: uuid('sales_order_id'),
    invoiceNumber: varchar('invoice_number', { length: 60 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    issueDate: date('issue_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 160 }).notNull(),
    customerEmailSnapshot: varchar('customer_email_snapshot', { length: 255 }),
    billingAddressSnapshot: text('billing_address_snapshot'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0.00'),
    notes: text('notes'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidReason: text('void_reason'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('invoices_company_id_id_uq').on(table.companyId, table.id),
    unique('invoices_company_invoice_number_uq').on(table.companyId, table.invoiceNumber),
    foreignKey({
      columns: [table.companyId, table.customerId],
      foreignColumns: [customers.companyId, customers.id],
      name: 'invoices_company_customer_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.salesOrderId],
      foreignColumns: [salesOrders.companyId, salesOrders.id],
      name: 'invoices_company_so_fk',
    }).onDelete('restrict'),
    check(
      'invoices_status_chk',
      sql`${table.status} IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID')`,
    ),
    check('invoices_due_date_gte_issue_date_chk', sql`${table.dueDate} >= ${table.issueDate}`),
    check('invoices_subtotal_nonneg_chk', sql`${table.subtotal} >= 0`),
    check('invoices_discount_nonneg_chk', sql`${table.discountAmount} >= 0`),
    check('invoices_tax_nonneg_chk', sql`${table.taxAmount} >= 0`),
    check('invoices_total_nonneg_chk', sql`${table.totalAmount} >= 0`),
    check('invoices_amount_paid_nonneg_chk', sql`${table.amountPaid} >= 0`),
    check('invoices_amount_paid_lte_total_chk', sql`${table.amountPaid} <= ${table.totalAmount}`),
    check(
      'invoices_total_equation_chk',
      sql`${table.totalAmount} = ${table.subtotal} - ${table.discountAmount} + ${table.taxAmount}`,
    ),
    index('invoices_company_status_idx').on(table.companyId, table.status),
    index('invoices_company_customer_idx').on(table.companyId, table.customerId),
    index('invoices_company_so_idx').on(table.companyId, table.salesOrderId),
    index('invoices_company_due_date_idx').on(table.companyId, table.dueDate),
    index('invoices_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').notNull(),
    salesOrderItemId: uuid('sales_order_item_id'),
    productVariantId: uuid('product_variant_id'),
    description: varchar('description', { length: 240 }).notNull(),
    skuSnapshot: varchar('sku_snapshot', { length: 80 }),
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
    foreignKey({
      columns: [table.companyId, table.invoiceId],
      foreignColumns: [invoices.companyId, invoices.id],
      name: 'invoice_items_company_invoice_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.salesOrderItemId],
      foreignColumns: [salesOrderItems.companyId, salesOrderItems.id],
      name: 'invoice_items_company_so_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'invoice_items_company_variant_fk',
    }).onDelete('restrict'),
    check('invoice_items_qty_pos_chk', sql`${table.quantity} > 0`),
    check('invoice_items_unit_price_nonneg_chk', sql`${table.unitPrice} >= 0`),
    check('invoice_items_discount_nonneg_chk', sql`${table.discountAmount} >= 0`),
    check('invoice_items_tax_nonneg_chk', sql`${table.taxAmount} >= 0`),
    check('invoice_items_total_nonneg_chk', sql`${table.totalAmount} >= 0`),
    index('invoice_items_company_invoice_idx').on(table.companyId, table.invoiceId),
    index('invoice_items_company_so_item_idx').on(table.companyId, table.salesOrderItemId),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').notNull(),
    paymentNumber: varchar('payment_number', { length: 60 }).notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paymentDate: date('payment_date', { mode: 'string' }).notNull(),
    paymentMethod: varchar('payment_method', { length: 32 }).notNull(),
    reference: varchar('reference', { length: 120 }),
    notes: text('notes'),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidReason: text('void_reason'),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('payments_company_id_id_uq').on(table.companyId, table.id),
    unique('payments_company_payment_number_uq').on(table.companyId, table.paymentNumber),
    foreignKey({
      columns: [table.companyId, table.invoiceId],
      foreignColumns: [invoices.companyId, invoices.id],
      name: 'payments_company_invoice_fk',
    }).onDelete('restrict'),
    check('payments_amount_pos_chk', sql`${table.amount} > 0`),
    check(
      'payments_method_chk',
      sql`${table.paymentMethod} IN ('CASH', 'BANK_TRANSFER', 'CARD', 'CHECK', 'OTHER')`,
    ),
    check('payments_status_chk', sql`${table.status} IN ('ACTIVE', 'VOIDED')`),
    index('payments_company_invoice_idx').on(table.companyId, table.invoiceId),
    index('payments_company_status_idx').on(table.companyId, table.status),
    index('payments_company_payment_date_idx').on(table.companyId, table.paymentDate),
    index('payments_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').notNull(),
    expenseNumber: varchar('expense_number', { length: 60 }).notNull(),
    vendorName: varchar('vendor_name', { length: 160 }).notNull(),
    description: text('description').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    expenseDate: date('expense_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    reference: varchar('reference', { length: 120 }),
    receiptFileId: uuid('receipt_file_id'),
    notes: text('notes'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidReason: text('void_reason'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('expenses_company_id_id_uq').on(table.companyId, table.id),
    unique('expenses_company_expense_number_uq').on(table.companyId, table.expenseNumber),
    foreignKey({
      columns: [table.companyId, table.categoryId],
      foreignColumns: [expenseCategories.companyId, expenseCategories.id],
      name: 'expenses_company_category_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.receiptFileId],
      foreignColumns: [files.companyId, files.id],
      name: 'expenses_company_receipt_file_fk',
    }).onDelete('restrict'),
    check('expenses_amount_pos_chk', sql`${table.amount} > 0`),
    check('expenses_status_chk', sql`${table.status} IN ('DRAFT', 'RECORDED', 'VOIDED')`),
    index('expenses_company_status_idx').on(table.companyId, table.status),
    index('expenses_company_category_idx').on(table.companyId, table.categoryId),
    index('expenses_company_expense_date_idx').on(table.companyId, table.expenseDate),
    index('expenses_company_created_idx').on(table.companyId, table.createdAt),
  ],
);
