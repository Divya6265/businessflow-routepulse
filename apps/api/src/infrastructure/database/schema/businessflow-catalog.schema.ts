import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { companies } from './companies.schema';

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    parentId: uuid('parent_id'),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('categories_company_id_id_uq').on(table.companyId, table.id),
    foreignKey({
      columns: [table.companyId, table.parentId],
      foreignColumns: [table.companyId, table.id],
      name: 'categories_company_parent_fk',
    }).onDelete('restrict'),
    uniqueIndex('categories_company_name_uq').on(table.companyId, sql`lower(${table.name})`),
    index('categories_company_status_idx').on(table.companyId, table.status),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id'),
    name: varchar('name', { length: 160 }).notNull(),
    description: text('description'),
    productType: varchar('product_type', { length: 32 }).notNull().default('STOCKED'),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    hasVariants: boolean('has_variants').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    unique('products_company_id_id_uq').on(table.companyId, table.id),
    foreignKey({
      columns: [table.companyId, table.categoryId],
      foreignColumns: [categories.companyId, categories.id],
      name: 'products_company_category_fk',
    }).onDelete('restrict'),
    index('products_company_status_idx').on(table.companyId, table.status),
    index('products_company_deleted_idx').on(table.companyId, table.deletedAt),
  ],
);

export const productVariants = pgTable(
  'product_variants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    sku: varchar('sku', { length: 80 }).notNull(),
    barcode: varchar('barcode', { length: 80 }),
    attributes: jsonb('attributes').$type<Record<string, string>>().notNull().default({}),
    sellingPrice: numeric('selling_price', { precision: 12, scale: 2 }).notNull(),
    costPrice: numeric('cost_price', { precision: 12, scale: 2 }).notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    unique('product_variants_company_id_id_uq').on(table.companyId, table.id),
    foreignKey({
      columns: [table.companyId, table.productId],
      foreignColumns: [products.companyId, products.id],
      name: 'product_variants_company_product_fk',
    }).onDelete('cascade'),
    uniqueIndex('product_variants_company_sku_uq')
      .on(table.companyId, table.sku)
      .where(sql`${table.deletedAt} IS NULL`),
    uniqueIndex('product_variants_product_default_uq')
      .on(table.productId)
      .where(
        sql`${table.isDefault} = true AND ${table.status} = 'ACTIVE' AND ${table.deletedAt} IS NULL`,
      ),
    index('product_variants_company_product_idx').on(table.companyId, table.productId),
  ],
);
