---
phase: 5
plan: 2
wave: 1
depends_on: []
files_modified:
  - apps/api/src/infrastructure/database/schema/finance.schema.ts
  - apps/api/src/infrastructure/database/schema/index.ts
  - apps/api/drizzle/0006_finance_schema.sql
  - apps/api/drizzle/0007_finance_rls_grants.sql
  - apps/api/drizzle/meta/_journal.json
  - apps/api/src/test/helpers/test-db.ts
  - apps/api/src/test/integration/finance-rls.spec.ts
autonomous: true

must_haves:
  truths:
    - "All 5 Finance tables (expense_categories, invoices, invoice_items, payments, expenses) have ENABLE + FORCE ROW LEVEL SECURITY using app.current_company_id"
    - "Composite foreign keys (company_id, id) prevent cross-tenant links across invoices, customers, sales_orders, sales_order_items, product_variants, payments, expenses, expense_categories, and files"
    - "Database CHECK constraints enforce amount > 0, amount_paid <= total_amount, total_amount = subtotal - discount_amount + tax_amount, due_date >= issue_date, and valid status/method values"
    - "Partial unique index enforces case-insensitive unique active expense_categories name per company while allowing reuse after soft delete"
  artifacts:
    - "apps/api/src/infrastructure/database/schema/finance.schema.ts"
    - "apps/api/drizzle/0006_finance_schema.sql"
    - "apps/api/drizzle/0007_finance_rls_grants.sql"
    - "apps/api/src/test/integration/finance-rls.spec.ts"
---

# Plan 5.2: Finance Drizzle Schema, Migrations 0006 & 0007, RLS & DB Isolation Tests

## Objective
Create the Drizzle ORM schemas and hand-authored SQL migrations (`0006_finance_schema.sql` and `0007_finance_rls_grants.sql`) for the 5 tenant-owned Finance tables, wire them into `resetTestDb()`, apply migrations to dev and test databases, and empirically verify RLS, composite FKs, unique indexes, and CHECK constraints as the `app_runtime` role.

## Context
Load these files for context:
- apps/api/src/infrastructure/database/schema/index.ts
- apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts
- apps/api/src/infrastructure/database/schema/routepulse.schema.ts
- apps/api/src/infrastructure/database/schema/files.schema.ts
- apps/api/drizzle/0004_routepulse_files_schema.sql
- apps/api/drizzle/0005_routepulse_rls_grants.sql
- apps/api/drizzle/meta/_journal.json
- apps/api/src/test/helpers/test-db.ts
- apps/api/src/test/integration/routepulse-rls.spec.ts

## Tasks

<task type="auto">
  <name>Define Finance Drizzle schemas for all 5 tables</name>
  <files>
    apps/api/src/infrastructure/database/schema/finance.schema.ts
    apps/api/src/infrastructure/database/schema/index.ts
  </files>
  <action>
    Create `apps/api/src/infrastructure/database/schema/finance.schema.ts` following `businessflow-orders.schema.ts` and `routepulse.schema.ts`:
    1. `expenseCategories` (`expense_categories`):
       - `id` uuid PK defaultRandom, `companyId` uuid notNull FK -> `companies.id` cascade, `name` varchar(120) notNull, `description` text nullable, `status` varchar(32) notNull default `'ACTIVE'`, `createdAt`, `updatedAt`, `deletedAt`.
       - `UNIQUE (company_id, id)` (`expense_categories_company_id_id_uq`).
       - Partial unique index `expense_categories_company_name_uq` on `(table.companyId, sql\`lower(\${table.name})\`) WHERE deleted_at IS NULL`.
       - CHECK `expense_categories_status_chk`: `status IN ('ACTIVE', 'INACTIVE')`.
       - Indexes on `(company_id, status)`, `(company_id, deleted_at)`.
    2. `invoices`:
       - `id` uuid PK, `companyId` uuid FK -> `companies.id` cascade, `customerId` uuid notNull, `salesOrderId` uuid nullable, `invoiceNumber` varchar(60) notNull, `status` varchar(32) notNull default `'DRAFT'`, `issueDate` date string notNull, `dueDate` date string notNull, `customerNameSnapshot` varchar(160) notNull, `customerEmailSnapshot` varchar(255) nullable, `billingAddressSnapshot` text nullable, `subtotal` numeric(12,2) notNull, `discountAmount` numeric(12,2) notNull default `'0.00'`, `taxAmount` numeric(12,2) notNull default `'0.00'`, `totalAmount` numeric(12,2) notNull, `amountPaid` numeric(12,2) notNull default `'0.00'`, `notes` text nullable, `issuedAt`, `paidAt`, `voidedAt`, `voidReason` text nullable, `createdBy` uuid nullable FK -> `users.id` restrict, `createdAt`, `updatedAt`.
       - `UNIQUE (company_id, id)`, `UNIQUE (company_id, invoice_number)`.
       - Composite FKs: `(company_id, customer_id) -> customers(company_id, id)` restrict, `(company_id, sales_order_id) -> sales_orders(company_id, id)` restrict.
       - CHECKs: status in `('DRAFT','ISSUED','PARTIALLY_PAID','PAID','VOID')`, `due_date >= issue_date`, `subtotal >= 0`, `discount_amount >= 0`, `tax_amount >= 0`, `total_amount >= 0`, `amount_paid >= 0`, `amount_paid <= total_amount`, `total_amount = subtotal - discount_amount + tax_amount`.
       - Indexes on `(company_id, status)`, `(company_id, customer_id)`, `(company_id, sales_order_id)`, `(company_id, due_date)`, `(company_id, created_at)`.
    3. `invoiceItems` (`invoice_items`):
       - `id` uuid PK, `companyId` FK -> `companies.id` cascade, `invoiceId` uuid notNull, `salesOrderItemId` uuid nullable, `productVariantId` uuid nullable, `description` varchar(240) notNull, `skuSnapshot` varchar(80) nullable, `quantity` integer notNull, `unitPrice` numeric(12,2) notNull, `discountAmount` numeric(12,2) default `'0.00'`, `taxAmount` numeric(12,2) default `'0.00'`, `totalAmount` numeric(12,2) notNull, `createdAt`, `updatedAt`.
       - Composite FKs: `(company_id, invoice_id) -> invoices(company_id, id)` cascade, `(company_id, sales_order_item_id) -> sales_order_items(company_id, id)` restrict, `(company_id, product_variant_id) -> product_variants(company_id, id)` restrict.
       - CHECKs: `quantity > 0`, `unit_price >= 0`, `discount_amount >= 0`, `tax_amount >= 0`, `total_amount >= 0`.
       - Indexes on `(company_id, invoice_id)`, `(company_id, sales_order_item_id)`.
    4. `payments`:
       - `id` uuid PK, `companyId` FK -> `companies.id` cascade, `invoiceId` uuid notNull, `paymentNumber` varchar(60) notNull, `amount` numeric(12,2) notNull, `paymentDate` date string notNull, `paymentMethod` varchar(32) notNull, `reference` varchar(120) nullable, `notes` text nullable, `status` varchar(32) notNull default `'ACTIVE'`, `voidedAt`, `voidReason` text nullable, `recordedBy` uuid nullable FK -> `users.id` restrict, `createdAt`, `updatedAt`.
       - `UNIQUE (company_id, id)`, `UNIQUE (company_id, payment_number)`.
       - Composite FK: `(company_id, invoice_id) -> invoices(company_id, id)` restrict.
       - CHECKs: `amount > 0`, `payment_method IN ('CASH','BANK_TRANSFER','CARD','CHECK','OTHER')`, `status IN ('ACTIVE','VOIDED')`.
       - Indexes on `(company_id, invoice_id)`, `(company_id, status)`, `(company_id, payment_date)`, `(company_id, created_at)`.
    5. `expenses`:
       - `id` uuid PK, `companyId` FK -> `companies.id` cascade, `categoryId` uuid notNull, `expenseNumber` varchar(60) notNull, `vendorName` varchar(160) notNull, `description` text notNull, `amount` numeric(12,2) notNull, `expenseDate` date string notNull, `status` varchar(32) notNull default `'DRAFT'`, `reference` varchar(120) nullable, `receiptFileId` uuid nullable, `notes` text nullable, `recordedAt`, `voidedAt`, `voidReason` text nullable, `createdBy` uuid nullable FK -> `users.id` restrict, `createdAt`, `updatedAt`.
       - `UNIQUE (company_id, id)`, `UNIQUE (company_id, expense_number)`.
       - Composite FKs: `(company_id, category_id) -> expense_categories(company_id, id)` restrict, `(company_id, receipt_file_id) -> files(company_id, id)` restrict.
       - CHECKs: `amount > 0`, `status IN ('DRAFT','RECORDED','VOIDED')`.
       - Indexes on `(company_id, status)`, `(company_id, category_id)`, `(company_id, expense_date)`, `(company_id, created_at)`.
    6. Re-export `./finance.schema` from `apps/api/src/infrastructure/database/schema/index.ts`.
    AVOID: Omitting `company_id` from any composite FK; PostgreSQL itself must block cross-tenant references.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>All 5 Finance Drizzle tables compile cleanly and are exported from the schema barrel.</done>
</task>

<task type="auto">
  <name>Author migrations 0006 & 0007, update _journal.json, and sync resetTestDb()</name>
  <files>
    apps/api/drizzle/0006_finance_schema.sql
    apps/api/drizzle/0007_finance_rls_grants.sql
    apps/api/drizzle/meta/_journal.json
    apps/api/src/test/helpers/test-db.ts
  </files>
  <action>
    1. Create `apps/api/drizzle/0006_finance_schema.sql` matching the Drizzle schemas verbatim, using `--> statement-breakpoint` delimiters between statements (exact style of `0004_routepulse_files_schema.sql`).
    2. Create `apps/api/drizzle/0007_finance_rls_grants.sql` following `0005_routepulse_rls_grants.sql`:
       - `ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;` and `FORCE ROW LEVEL SECURITY;` on all 5 tables.
       - Tenant policy `<table>_tenant_policy` `FOR ALL` with `USING` and `WITH CHECK` checking `company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid`.
       - `GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_categories, public.invoices, public.invoice_items, public.payments, public.expenses TO app_runtime;`.
    3. Append entries `idx: 6` (`tag: "0006_finance_schema"`, `when: 1798300000000`, `breakpoints: true`) and `idx: 7` (`tag: "0007_finance_rls_grants"`, `when: 1798300010000`, `breakpoints: true`) to `apps/api/drizzle/meta/_journal.json`.
    4. In `apps/api/src/test/helpers/test-db.ts`, add `public.payments`, `public.invoice_items`, `public.invoices`, `public.expenses`, `public.expense_categories` to the `TRUNCATE TABLE` statement before `public.sales_order_items` and `public.files`.
    AVOID: Using a `when` timestamp <= `1797958110000` in `_journal.json` because Drizzle migrator skips older timestamps.
  </action>
  <verify>pnpm --filter @workspace/api db:migrate && pnpm --filter @workspace/api db:migrate:test</verify>
  <done>Both dev and test databases apply migrations `0006` and `0007` cleanly with zero errors.</done>
</task>

<task type="auto">
  <name>Create app_runtime RLS, composite FK, unique index, and CHECK constraint integration tests</name>
  <files>
    apps/api/src/test/integration/finance-rls.spec.ts
  </files>
  <action>
    Mirror `apps/api/src/test/integration/routepulse-rls.spec.ts` using `createTestRuntimeDatabaseService({ max: 1 })` and `resetTestDb()`:
    1. Fail-closed check: `runSystemTransaction` without `app.current_company_id` reads 0 rows and rejects inserts (`42501`) across all 5 Finance tables.
    2. Tenant isolation across sequential pooled transactions (`max: 1`): Company A sees only its own rows across all 5 tables; Company B update attempts against Company A rows touch 0 rows; Company A inserts tagged with Company B `company_id` fail with `42501`.
    3. Composite FK rejection (`23503`):
       - Company A invoice referencing Company B `customer_id` (`invoices_company_customer_fk`) or `sales_order_id` (`invoices_company_so_fk`)
       - Company A invoice item referencing Company B `invoice_id`, `sales_order_item_id`, or `product_variant_id`
       - Company A payment referencing Company B `invoice_id`
       - Company A expense referencing Company B `category_id` or `receipt_file_id`
    4. Unique indexes & CHECK constraints (`23505` / `23514`):
       - Duplicate `invoice_number` within same company fails; allowed in different company.
       - Case-insensitive duplicate active `expense_categories.name` (e.g. `'Office Supplies'` vs `'office supplies'`) fails; reusing after setting `deletedAt` succeeds.
       - `payments.amount = '0.00'` and `expenses.amount = '0.00'` fail CHECK; `invoices.amount_paid > total_amount` fails CHECK; `invoices.due_date < issue_date` fails CHECK; mismatched `invoices.total_amount` fails CHECK.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/finance-rls.spec.ts</verify>
  <done>All Finance RLS, composite FK, partial unique index, and CHECK constraint tests pass against `app_runtime`.</done>
</task>

## Must-Haves
- [ ] All 5 Finance tables exist in dev & test PostgreSQL DBs with `ENABLE` + `FORCE` RLS
- [ ] Composite FKs, partial unique indexes, and numeric CHECK constraints verified empirically as `app_runtime`
- [ ] `resetTestDb()` truncates all 5 new tables cleanly

## Success Criteria
- [ ] `db:migrate` and `db:migrate:test` succeed
- [ ] `finance-rls.spec.ts` passes cleanly against live PostgreSQL
