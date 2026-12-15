---
phase: 2
plan: 3
wave: 2
depends_on: ["1"]
files_modified:
  - apps/api/src/infrastructure/database/schema/businessflow-catalog.schema.ts
  - apps/api/src/infrastructure/database/schema/businessflow-inventory.schema.ts
  - apps/api/src/infrastructure/database/schema/businessflow-partners.schema.ts
  - apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts
  - apps/api/src/infrastructure/database/schema/idempotency.schema.ts
  - apps/api/src/infrastructure/database/schema/index.ts
  - apps/api/drizzle/0002_businessflow_schema.sql
  - apps/api/drizzle/0003_businessflow_rls_grants.sql
  - apps/api/drizzle/meta/_journal.json
  - apps/api/drizzle/meta/0002_snapshot.json
  - apps/api/src/test/helpers/test-db.ts
  - apps/api/src/test/integration/businessflow-rls.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "All 15 Phase 2 tables (categories, products, product_variants, warehouses, inventory, stock_movements, inventory_transfers, inventory_transfer_items, customers, suppliers, purchase_orders, purchase_order_items, sales_orders, sales_order_items, idempotency_keys) enforce company_id, composite FKs (company_id, id), partial unique indexes, and CHECK constraints"
    - "PostgreSQL ENABLE + FORCE ROW LEVEL SECURITY policies isolate every Phase 2 table to app.current_company_id, and app_runtime lacks UPDATE/DELETE on stock_movements and idempotency_keys"
    - "stock_movements.quantity enforces CHECK (quantity <> 0), inventory enforces non-negative and available stock CHECK constraints, and product_variants enforces at most one active non-deleted default per product"
    - "resetTestDb() truncates all 15 Phase 2 tables and seeds updated RBAC permissions (purchases.order.cancel, Sales Staff inventory.warehouse.view)"
  artifacts:
    - "apps/api/src/infrastructure/database/schema/businessflow-*.schema.ts and idempotency.schema.ts exported via schema/index.ts"
    - "apps/api/drizzle/0002_businessflow_schema.sql and 0003_businessflow_rls_grants.sql applied cleanly to dev and test databases"
    - "apps/api/src/test/integration/businessflow-rls.spec.ts verifies RLS, composite FKs, CHECK constraints, partial unique indexes, and append-only revokes using app_runtime (NOBYPASSRLS)"
  key_links:
    - "sales_orders.warehouse_id is NOT NULL composite FK to warehouses(company_id, id); purchase_orders.default_warehouse_id is nullable composite FK to warehouses(company_id, id)"
    - "Drizzle schema exports feed DatabaseService so all BusinessFlow modules run inside runInTenantTransaction"
---

# Plan 2.3: BusinessFlow 15-Table Drizzle Schema, RLS/Grants Migration, Seed Sync & RLS Tests (`apps/api`)

## Objective
Define the complete 15-table Phase 2 Drizzle schema (Catalog, Inventory/Transfers, Partners, Purchase & Sales Orders, and `idempotency_keys`), generate and apply Drizzle + custom RLS/append-only grants migrations (`0002_businessflow_schema.sql`, `0003_businessflow_rls_grants.sql`), update `resetTestDb()` and seed the updated RBAC catalog, and prove database-level isolation, composite FKs, partial unique indexes, and `CHECK` invariants via PostgreSQL `app_runtime` integration tests.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-003`, `DECISION-004`, `DECISION-007`, `DECISION-008`)
- `docs/02-architecture/DATABASE.md` (§4–§6, §8.2)
- `docs/07-quality/TESTING_STRATEGY.md` (§2.4, §7)
- `.gsd/phases/2/RESEARCH.md` (§1.1, §1.2, §1.3, §3)
- `apps/api/src/infrastructure/database/schema/companies.schema.ts`
- `apps/api/src/infrastructure/database/schema/rbac.schema.ts`
- `apps/api/drizzle/0001_rls_triggers_pgboss.sql`
- `apps/api/src/test/helpers/test-db.ts`

## Tasks

<task type="auto">
  <name>Author Drizzle schemas for all 15 Phase 2 BusinessFlow and Idempotency tables</name>
  <files>
    apps/api/src/infrastructure/database/schema/businessflow-catalog.schema.ts
    apps/api/src/infrastructure/database/schema/businessflow-inventory.schema.ts
    apps/api/src/infrastructure/database/schema/businessflow-partners.schema.ts
    apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts
    apps/api/src/infrastructure/database/schema/idempotency.schema.ts
    apps/api/src/infrastructure/database/schema/index.ts
  </files>
  <action>
    Implement all 15 Phase 2 PostgreSQL tables in Drizzle ORM (`DATABASE.md` §4–§6, §8.2, `DECISION-008`, `RESEARCH.md` §1.1).

    Steps:
    1. `businessflow-catalog.schema.ts`:
       - `categories`: `id`, `companyId` (FK -> `companies`), `name`, `description`, `parentId`, `status` (default `'ACTIVE'`), `createdAt`, `updatedAt`. Constraints: `unique('categories_company_id_id_uq').on(companyId, id)`, self-referential composite FK `(companyId, parentId) -> categories(companyId, id)` (`onDelete: 'restrict'`), `uniqueIndex('categories_company_name_uq').on(companyId, sql\`lower(${table.name})\`)`.
       - `products`: `id`, `companyId`, `categoryId` (nullable), `name`, `description`, `productType` (default `'STOCKED'`), `status` (default `'ACTIVE'`), `hasVariants` (`boolean`, default `false`), `createdAt`, `updatedAt`, `deletedAt`. Constraints: `unique('products_company_id_id_uq').on(companyId, id)`, composite FK `(companyId, categoryId) -> categories(companyId, id)` (`onDelete: 'set null'`), indexes on `(companyId, status)` and `(companyId, deletedAt)`.
       - `productVariants` (`product_variants`): `id`, `companyId`, `productId`, `name`, `sku`, `barcode`, `attributes` (`jsonb.$type<Record<string, string>>().notNull().default({})`), `sellingPrice` (`numeric('selling_price', { precision: 12, scale: 2 })`), `costPrice` (`numeric('cost_price', { precision: 12, scale: 2 })`), `isDefault` (`boolean`), `status` (default `'ACTIVE'`), `createdAt`, `updatedAt`, `deletedAt`. Constraints: `unique('product_variants_company_id_id_uq').on(companyId, id)`, composite FK `(companyId, productId) -> products(companyId, id)` (`onDelete: 'cascade'`), `uniqueIndex('product_variants_company_sku_uq').on(companyId, sku).where(sql\`${table.deletedAt} IS NULL\`)`, `uniqueIndex('product_variants_product_default_uq').on(productId).where(sql\`${table.isDefault} = true AND ${table.status} = 'ACTIVE' AND ${table.deletedAt} IS NULL\`)`.
    2. `businessflow-inventory.schema.ts`:
       - `warehouses`: `id`, `companyId`, `name`, `code`, `address`, `status`, `createdAt`, `updatedAt`. Constraints: `unique('warehouses_company_id_id_uq').on(companyId, id)`, `unique('warehouses_company_code_uq').on(companyId, code)`.
       - `inventory`: `id`, `companyId`, `warehouseId`, `productVariantId`, `quantityOnHand` (`integer`, default `0`), `quantityReserved` (`integer`, default `0`), `createdAt`, `updatedAt`. Constraints: `unique('inventory_company_warehouse_variant_uq').on(companyId, warehouseId, productVariantId)`, composite FKs to `warehouses` & `productVariants`, `check('inventory_on_hand_nonneg_chk', sql\`${table.quantityOnHand} >= 0\`)`, `check('inventory_reserved_nonneg_chk', sql\`${table.quantityReserved} >= 0\`)`, `check('inventory_available_nonneg_chk', sql\`${table.quantityOnHand} >= ${table.quantityReserved}\`)`.
       - `stockMovements` (`stock_movements`): `id`, `companyId`, `warehouseId`, `productVariantId`, `movementType`, `quantity` (`integer` — signed physical delta for stock changes, `+qty` / `-qty` reserved for `RESERVATION` / `RELEASE`), `referenceType`, `referenceId` (`uuid`), `notes`, `createdBy` (FK -> `users.id` `onDelete: 'restrict'`), `createdAt`. Constraints: composite FKs to `warehouses` & `productVariants`, `check('stock_movements_quantity_nonzero_chk', sql\`${table.quantity} <> 0\`)`, indexes on `(companyId, createdAt)` and `(companyId, warehouseId, productVariantId)`.
       - `inventoryTransfers` (`inventory_transfers`): `id`, `companyId`, `sourceWarehouseId`, `destinationWarehouseId`, `status` (default `'COMPLETED'`), `notes`, `createdBy` (FK -> `users.id`), `createdAt`, `updatedAt`. Constraints: `unique('inventory_transfers_company_id_id_uq').on(companyId, id)`, composite FKs for both warehouses, `check('inventory_transfers_diff_warehouses_chk', sql\`${table.sourceWarehouseId} <> ${table.destinationWarehouseId}\`)`.
       - `inventoryTransferItems` (`inventory_transfer_items`): `id`, `companyId`, `transferId`, `productVariantId`, `quantity` (`integer`), `createdAt`. Constraints: composite FKs to `inventoryTransfers` & `productVariants`, `check('inventory_transfer_items_qty_pos_chk', sql\`${table.quantity} > 0\`)`.
    3. `businessflow-partners.schema.ts`:
       - `customers`: `id`, `companyId`, `name`, `email`, `phone`, `billingAddress`, `shippingAddress`, `status`, `createdAt`, `updatedAt`, `deletedAt`, with `unique('customers_company_id_id_uq').on(companyId, id)`.
       - `suppliers`: `id`, `companyId`, `name`, `email`, `phone`, `address`, `status`, `createdAt`, `updatedAt`, `deletedAt`, with `unique('suppliers_company_id_id_uq').on(companyId, id)`.
    4. `businessflow-orders.schema.ts`:
       - `purchaseOrders` (`purchase_orders`): `id`, `companyId`, `supplierId`, `defaultWarehouseId` (nullable), `orderNumber`, `orderDate` (`date('order_date')` or `varchar(10)` — use `date('order_date', { mode: 'string' })` + `expectedDate: date('expected_date', { mode: 'string' })` matching `YYYY-MM-DD` strings cleanly!), `status` (default `'DRAFT'`), `subtotal`, `taxAmount`, `discountAmount`, `totalAmount` (`numeric(..., { precision: 12, scale: 2 })`), `notes`, `createdBy`, `createdAt`, `updatedAt`. Constraints: `unique('purchase_orders_company_id_id_uq')`, `unique('purchase_orders_company_order_number_uq')`, composite FKs to `suppliers` and optional `warehouses`.
       - `purchaseOrderItems` (`purchase_order_items`): `id`, `companyId`, `purchaseOrderId`, `productVariantId`, `productNameSnapshot`, `skuSnapshot`, `quantity` (`integer`), `receivedQuantity` (`integer`, default `0`), `unitCost`, `taxAmount`, `discountAmount`, `totalAmount` (`numeric(12, 2)`), `createdAt`, `updatedAt`. Constraints: composite FKs to `purchaseOrders` & `productVariants`, `check` constraints `quantity > 0` and `received_quantity >= 0 AND received_quantity <= quantity`.
       - `salesOrders` (`sales_orders`): `id`, `companyId`, `customerId`, `warehouseId` (`NOT NULL`), `orderNumber`, `orderDate` (`date(..., { mode: 'string' })`), `status` (default `'DRAFT'`), `subtotal`, `taxAmount`, `discountAmount`, `totalAmount` (`numeric(12, 2)`), `notes`, `createdBy`, `createdAt`, `updatedAt`. Constraints: `unique('sales_orders_company_id_id_uq')`, `unique('sales_orders_company_order_number_uq')`, composite FKs to `customers` and required `warehouses`.
       - `salesOrderItems` (`sales_order_items`): `id`, `companyId`, `salesOrderId`, `productVariantId`, `productNameSnapshot`, `skuSnapshot`, `quantity` (`integer`), `unitPrice`, `discountAmount`, `taxAmount`, `totalAmount` (`numeric(12, 2)`), `createdAt`, `updatedAt`. Constraints: composite FKs to `salesOrders` & `productVariants`, `check` constraint `quantity > 0`.
    5. `idempotency.schema.ts`:
       - `idempotencyKeys` (`idempotency_keys`): `id`, `companyId`, `endpoint`, `idempotencyKey`, `requestHash`, `responseStatus` (`integer`), `responseBody` (`jsonb.$type<unknown>()`), `createdAt`, with `unique('idempotency_keys_scope_uq').on(companyId, endpoint, idempotencyKey)`.
    6. Re-export all 5 files from `apps/api/src/infrastructure/database/schema/index.ts`.

    AVOID: Using `{ mode: 'number' }` on `numeric(12, 2)` columns or omitting composite `(company_id, id)` FKs.
    USE: Drizzle `numeric(..., { precision: 12, scale: 2 })` (string mode), `integer(...)` for stock/order quantities, and explicit composite FKs.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>All 15 Phase 2 Drizzle schema tables compile cleanly and export from `schema/index.ts`.</done>
</task>

<task type="auto">
  <name>Generate Drizzle migration, add strict RLS + append-only grants migration, update resetTestDb(), and sync DBs</name>
  <files>
    apps/api/drizzle/0002_businessflow_schema.sql
    apps/api/drizzle/0003_businessflow_rls_grants.sql
    apps/api/drizzle/meta/_journal.json
    apps/api/drizzle/meta/0002_snapshot.json
    apps/api/src/test/helpers/test-db.ts
  </files>
  <action>
    Generate and apply the Phase 2 database migrations and synchronize `resetTestDb()` and RBAC seed data (`DECISION-007`, `DECISION-008`, `RESEARCH.md` §1.2, §1.3).

    Steps:
    1. Run `pnpm --filter @workspace/api exec drizzle-kit generate --name=businessflow_schema` to produce `0002_businessflow_schema.sql` and snapshot metadata; inspect the generated SQL to confirm all composite FKs, partial unique indexes, and `CHECK` constraints are present.
    2. Create `0003_businessflow_rls_grants.sql` via `pnpm --filter @workspace/api exec drizzle-kit generate --custom --name=businessflow_rls_grants` and populate it with `--> statement-breakpoint` separated SQL enabling and forcing strict tenant RLS on all 15 Phase 2 tables (`ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `CREATE POLICY "<table>_tenant_policy" ON "<table>" FOR ALL USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid) WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)`), plus:
       - `REVOKE UPDATE, DELETE ON public.stock_movements FROM app_runtime;`
       - `REVOKE UPDATE, DELETE ON public.idempotency_keys FROM app_runtime;`
    3. Update `resetTestDb()` in `apps/api/src/test/helpers/test-db.ts` to add all 15 Phase 2 tables (`public.idempotency_keys`, `public.sales_order_items`, `public.sales_orders`, `public.purchase_order_items`, `public.purchase_orders`, `public.inventory_transfer_items`, `public.inventory_transfers`, `public.stock_movements`, `public.inventory`, `public.warehouses`, `public.product_variants`, `public.products`, `public.categories`, `public.customers`, `public.suppliers`) to `TRUNCATE TABLE ... RESTART IDENTITY CASCADE`.
    4. Run migrations & seed sequentially (one command per invocation): `pnpm db:migrate`, `pnpm db:migrate:test`, `pnpm db:seed`.

    AVOID: Applying manual DDL outside Drizzle migrations or forgetting `FORCE ROW LEVEL SECURITY` / `REVOKE UPDATE, DELETE`.
    USE: `drizzle-kit generate` + `drizzle-kit migrate` against both dev and test databases.
  </action>
  <verify>
    pnpm --filter @workspace/api db:migrate
    pnpm --filter @workspace/api db:migrate:test
    pnpm --filter @workspace/api db:seed
  </verify>
  <done>Migrations apply cleanly to dev and test databases, `db:seed` succeeds, and `resetTestDb()` truncates all Phase 1 + Phase 2 tables cleanly.</done>
</task>

<task type="auto">
  <name>Write PostgreSQL RLS, composite FK, partial unique, and CHECK constraint tests using app_runtime</name>
  <files>
    apps/api/src/test/integration/businessflow-rls.spec.ts
  </files>
  <action>
    Create `apps/api/src/test/integration/businessflow-rls.spec.ts` mirroring `rls-isolation.spec.ts` against the non-superuser `app_runtime` (`NOBYPASSRLS`) role (`TESTING_STRATEGY.md` §2.4, §7).

    Steps:
    1. Seed Company A and Company B inside `runInUserTransaction` / `runInTenantTransaction`.
    2. Verify missing `app.current_company_id` (`runSystemTransaction`) returns zero rows and rejects inserts across Phase 2 tables (`categories`, `products`, `product_variants`, `warehouses`, `inventory`, `stock_movements`, `customers`, `suppliers`, `purchase_orders`, `sales_orders`, `idempotency_keys`).
    3. Verify Company A context cannot read, update, or delete Company B rows across all 15 tables, and sequential pool transactions switch `app.current_company_id` cleanly without leakage.
    4. Verify database constraints:
       - Composite FKs reject inserting a `products` row in Company A pointing to a `categories` row in Company B, or a `sales_orders` row in Company A pointing to Company B's `warehouse_id` / `customer_id`.
       - Partial unique index rejects creating 2 `is_default = true AND status = 'ACTIVE' AND deleted_at IS NULL` variants on the same product while permitting soft-deleted or `INACTIVE` non-default variants and SKU reuse after `deleted_at IS NOT NULL`.
       - `inventory` rejects `quantity_on_hand < 0`, `quantity_reserved < 0`, and `quantity_reserved > quantity_on_hand`.
       - `stock_movements` rejects `quantity = 0` and rejects `UPDATE` / `DELETE` when executed as `app_runtime`.
       - `idempotency_keys` rejects `UPDATE` / `DELETE` when executed as `app_runtime`.
       - `seedSystemRbac` verification: `purchases.order.cancel` is seeded and linked to `owner`, `admin`, `manager`; `inventory.warehouse.view` is linked to `sales_staff`.

    AVOID: Connecting tests as `postgres` superuser (which bypasses RLS).
    USE: `createTestRuntimeDatabaseService()` (`TEST_DATABASE_URL` with `app_runtime` role).
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/businessflow-rls.spec.ts
  </verify>
  <done>`businessflow-rls.spec.ts` passes all RLS, composite FK, partial unique, CHECK, and append-only tests against `app_runtime`.</done>
</task>

## Must-Haves
- [ ] All 15 Phase 2 tables defined in Drizzle schemas with composite `(company_id, id)` FKs, `NUMERIC(12, 2)` money, `INTEGER` quantities, and `CHECK` constraints
- [ ] `0002_businessflow_schema.sql` and `0003_businessflow_rls_grants.sql` enforce `FORCE ROW LEVEL SECURITY` and append-only `stock_movements` / `idempotency_keys`
- [ ] `resetTestDb()` truncates all 15 Phase 2 tables and `businessflow-rls.spec.ts` passes under `app_runtime`

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
