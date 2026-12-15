# Phase 2 Research: BusinessFlow Core Operations

**Date:** 2026-12-15  
**Mode:** `research` | **Phase:** 2 | **Level:** 2  
**Authoritative Baseline:** `DECISION-001` through `DECISION-008` (`DECISIONS.md:11-433`), `DATABASE.md`, `API.md`, `BUSINESS_RULES.md`, `RBAC_AND_PERMISSIONS.md`, `DESIGN.md`.

---

## 1. Phase 1 Schema, RLS, `DatabaseService`, RBAC & `seed.ts` -> Phase 2 Blueprint

### 1.1 Drizzle Schema Patterns from Phase 1
Phase 1 schemas establish strict conventions that all 15 new Phase 2 tables (`categories`, `products`, `product_variants`, `warehouses`, `inventory`, `stock_movements`, `inventory_transfers`, `inventory_transfer_items`, `customers`, `suppliers`, `purchase_orders`, `purchase_order_items`, `sales_orders`, `sales_order_items`, `idempotency_keys`) must follow:

1. **Primary keys & timestamps:**
   - Every entity uses `uuid('id').defaultRandom().primaryKey()` (`apps/api/src/infrastructure/database/schema/companies.schema.ts:6`, `apps/api/src/infrastructure/database/schema/rbac.schema.ts:19`).
   - UTC timestamps use `timestamp('created_at', { withTimezone: true }).notNull().defaultNow()` (`companies.schema.ts:13-14`). Soft-deletable entities (`products`, `product_variants`, `customers`, `suppliers` per `docs/02-architecture/DATABASE.md:287,310,446,460`) add `deletedAt: timestamp('deleted_at', { withTimezone: true })`.
   - Phase 1 sets `updatedAt: new Date()` explicitly in services rather than via DB triggers (`apps/api/src/infrastructure/database/seed.ts:64`); Phase 2 services must follow the same convention.

2. **Composite Foreign Keys (`company_id, id`) to prevent cross-tenant linking:**
   - Parent tables expose `unique('<table>_company_id_id_uq').on(table.companyId, table.id)`, mirroring `companyMemberships` (`companies.schema.ts:34`).
   - Child tables enforce same-tenant ownership using `foreignKey({ columns: [table.companyId, table.<fk>Id], foreignColumns: [parent.companyId, parent.id], name: '...' })`, mirroring `membershipRoles` (`rbac.schema.ts:76-80`):
     - `categories`: self-referential `(company_id, parent_id) -> categories(company_id, id)` (`DATABASE.md:270`).
     - `products`: `(company_id, category_id) -> categories(company_id, id)` (nullable `category_id` with `ON DELETE SET NULL` or `RESTRICT`; note in PG composite FK `(company_id, category_id)` allows `category_id IS NULL` under `MATCH SIMPLE` default when `company_id` is non-null!).
     - `product_variants`: `(company_id, product_id) -> products(company_id, id)` (`DATABASE.md:321`).
     - `inventory`, `stock_movements`: `(company_id, warehouse_id) -> warehouses(company_id, id)` and `(company_id, product_variant_id) -> product_variants(company_id, id)` (`DATABASE.md:339,361`).
     - `inventory_transfers`: `(company_id, source_warehouse_id)` and `(company_id, destination_warehouse_id) -> warehouses(company_id, id)` (`DATABASE.md:417`).
     - `inventory_transfer_items`: `(company_id, transfer_id) -> inventory_transfers(company_id, id)` and `(company_id, product_variant_id) -> product_variants(company_id, id)`.
     - `purchase_orders`: `(company_id, supplier_id) -> suppliers(company_id, id)` and optional `(company_id, default_warehouse_id) -> warehouses(company_id, id)` (`DECISION-008` at `DECISIONS.md:404`, `DATABASE.md:486`).
     - `purchase_order_items`: `(company_id, purchase_order_id) -> purchase_orders(company_id, id)` and `(company_id, product_variant_id) -> product_variants(company_id, id)`.
     - `sales_orders`: `(company_id, customer_id) -> customers(company_id, id)` and required `NOT NULL` `(company_id, warehouse_id) -> warehouses(company_id, id)` (`DECISION-008` at `DECISIONS.md:403`, `DATABASE.md:535`).
     - `sales_order_items`: `(company_id, sales_order_id) -> sales_orders(company_id, id)` and `(company_id, product_variant_id) -> product_variants(company_id, id)`.

3. **Partial Unique Indexes & `CHECK` Constraints:**
   - Partial unique indexes follow `rbac.schema.ts:29-34` (`uniqueIndex(...).on(...).where(sql\`...\`)`):
     - `categories`: case-insensitive unique name per company (`uniqueIndex('categories_company_name_uq').on(table.companyId, sql\`lower(${table.name})\`)`, matching `DATABASE.md:271`).
     - `product_variants`:
       - `UNIQUE (company_id, sku) WHERE deleted_at IS NULL` (`DATABASE.md:317,979`).
       - `UNIQUE (product_id) WHERE is_default = true AND status = 'ACTIVE' AND deleted_at IS NULL` (`DECISION-004` at `DECISIONS.md:209-211`, `DATABASE.md:318`).
     - `warehouses`: `UNIQUE (company_id, code)` (`DATABASE.md:338`).
     - `inventory`: `UNIQUE (company_id, warehouse_id, product_variant_id)` (`DATABASE.md:360`).
     - `purchase_orders` & `sales_orders`: `UNIQUE (company_id, order_number)` (`DATABASE.md:485,534`).
     - `idempotency_keys`: `UNIQUE (company_id, endpoint, idempotency_key)` (`DECISION-008` at `DECISIONS.md:412`, `DATABASE.md:763`).
   - `drizzle-orm/pg-core` (`v0.45.0`) exports `check()` (`apps/api/node_modules/drizzle-orm/pg-core/index.d.ts:2`), which can declare `CHECK` constraints directly in Drizzle schemas or in inline migration SQL:
     - `inventory`: `quantity_on_hand >= 0`, `quantity_reserved >= 0`, `quantity_on_hand >= quantity_reserved` (`DECISION-008` at `DECISIONS.md:423`, `DATABASE.md:362`).
     - `inventory_transfers`: `source_warehouse_id <> destination_warehouse_id` (`DATABASE.md:416`).
     - `inventory_transfer_items`, `purchase_order_items`, `sales_order_items`: `quantity > 0`; `purchase_order_items` also `received_quantity >= 0 AND received_quantity <= quantity` (`docs/01-product/BUSINESS_RULES.md:265,281`).
     - `stock_movements`: `quantity > 0` (or `<> 0` if signed; keeping `quantity` signed delta vs unsigned positive + `movement_type` must be chosen consistently — recommended: signed integer delta for `ADJUSTMENT` or positive magnitude `quantity > 0` paired with `movement_type` direction, with `quantity <> 0` / `quantity > 0` constraint).
   - Export all new schema files from `apps/api/src/infrastructure/database/schema/index.ts:1-4` so `drizzle.config.ts:20` and `DatabaseService` (`apps/api/src/infrastructure/database/database.service.ts:7,60`) register them.

### 1.2 Migration, RLS, Grants & Test Reset Rules
1. **Inline Custom SQL in Drizzle Migrations (`DECISION-007` at `DECISIONS.md:373`):**
   - Generate DDL with `pnpm --filter @workspace/api db:generate` (`0002_businessflow_schema.sql`), then append custom SQL statements separated by `--> statement-breakpoint` (or add a paired `0003_businessflow_rls_grants.sql` migration, mirroring `0000_core_schema.sql` + `0001_rls_triggers_pgboss.sql` in `apps/api/drizzle/meta/_journal.json:4-18`) so `drizzle-kit migrate` and `migrate-test.ts` (`apps/api/src/infrastructure/database/migrate-test.ts:29`) execute everything in a single runner.
2. **Strict Tenant RLS on all 15 Phase 2 tables:**
   - Every Phase 2 table is **strict tenant-owned** (`company_id uuid NOT NULL`) and must have:
     ```sql
     ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;
     ALTER TABLE "<table>" FORCE ROW LEVEL SECURITY;
     CREATE POLICY "<table>_tenant_policy" ON "<table>"
       FOR ALL
       USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
       WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
     ```
     matching `membership_roles` (`apps/api/drizzle/0001_rls_triggers_pgboss.sql:39-42,208-211`).
3. **Runtime Role Grants & Append-Only Enforcement:**
   - `0001_rls_triggers_pgboss.sql:256-257` already configured `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;`, so new tables created by the migration owner automatically grant DML to `app_runtime`.
   - `stock_movements` MUST explicitly revoke mutating privileges, mirroring `audit_logs` (`0001_rls_triggers_pgboss.sql:252`):
     ```sql
     REVOKE UPDATE, DELETE ON public.stock_movements FROM app_runtime;
     ```
   - `idempotency_keys` (under single-insert-on-commit with advisory lock, §2.3) should likewise be append-only for `app_runtime`:
     ```sql
     REVOKE UPDATE, DELETE ON public.idempotency_keys FROM app_runtime;
     ```
4. **`DatabaseService` & `resetTestDb()`:**
   - All BusinessFlow services must execute queries inside `databaseService.runInTenantTransaction(tenant.companyId, async (tx) => ..., { userId: tenant.userId })` (`database.service.ts:91-104`), which sets `app.current_company_id` transaction-locally (`set_config(..., true)`) to prevent pool context leakage (`apps/api/src/test/integration/rls-isolation.spec.ts:217-242`).
   - Update `resetTestDb()` in `apps/api/src/test/helpers/test-db.ts:57-70` to include all 15 new Phase 2 tables in `TRUNCATE TABLE ... RESTART IDENTITY CASCADE`.

### 1.3 RBAC & `seed.ts` Updates
1. **`packages/shared/src/rbac/permissions.ts`:**
   - Currently defines 54 permissions (`PERMISSION_CATALOG` at `permissions.ts:9-399`). `sales.order.cancel` exists (`permissions.ts:279-284`), but `purchases.order.cancel` is missing (`DECISION-008` at `DECISIONS.md:427`; `docs/02-architecture/RBAC_AND_PERMISSIONS.md:191,227`).
   - Add:
     ```ts
     {
       key: 'purchases.order.cancel',
       module: 'purchases',
       resource: 'order',
       action: 'cancel',
       description: 'Cancel purchase orders',
     }
     ```
2. **`packages/shared/src/rbac/system-roles.ts`:**
   - `owner` (`system-roles.ts:27`) and `admin` (`system-roles.ts:33`) dynamically derive from `PERMISSION_KEYS`, so both automatically receive `purchases.order.cancel`.
   - `manager` (`system-roles.ts:36-81`): Add `'purchases.order.cancel'` (symmetrical with `'sales.order.cancel'` at line 66 and `purchases.order.approve`/`receive` at lines 70-71; `RBAC_AND_PERMISSIONS.md:227`).
   - `sales_staff` (`system-roles.ts:124-139`): Add `'inventory.warehouse.view'` (`DECISION-008` at `DECISIONS.md:427`; `RBAC_AND_PERMISSIONS.md:120,221`) so Sales Staff can view/select `warehouse_id` when creating Sales Orders.
   - `purchase_staff` (`system-roles.ts:141-158`): Keep without `purchases.order.cancel` (matching `RBAC_AND_PERMISSIONS.md:122-130` and symmetry with `sales_staff` lacking `sales.order.cancel`).
3. **`seed.ts` & Tests:**
   - `seedSystemRbac(db)` (`apps/api/src/infrastructure/database/seed.ts:23-101`) idempotently upserts `PERMISSIONS` and rebuilds `role_permissions` for all 10 `SYSTEM_ROLES`. Rebuild `@workspace/shared` (`pnpm --filter @workspace/shared build`) and run `pnpm --filter @workspace/api db:seed` (and `resetTestDb()` in tests) to synchronize the DB.
   - Update `packages/shared/src/__tests__/rbac.test.ts` if needed to assert the new permission (`purchases.order.cancel`) and `sales_staff` (`inventory.warehouse.view`) / `manager` (`purchases.order.cancel`) assignments.

---

## 2. Drizzle + PostgreSQL Concurrency Patterns

`drizzle-orm` `v0.45.0` natively supports `.for('update')` on `PgSelectBase` (`apps/api/node_modules/drizzle-orm/pg-core/query-builders/select.d.ts:586`: `for(strength: LockStrength, config?: LockConfig)`).

### 2.1 Simple-Product Internal Default Variant & Atomic Default Replacement
1. **Product Creation (`POST /api/v1/businessflow/products`):**
   - Execute inside `runInTenantTransaction`.
   - Insert into `products`.
   - If `hasVariants === false`, automatically insert 1 internal `product_variants` row (`isDefault: true`, `status: 'ACTIVE'`, syncing `name`, `sku`, `barcode`, `sellingPrice`, `costPrice`) (`DECISION-004` at `DECISIONS.md:203,215-216`; `BUSINESS_RULES.md:102`).
   - If `hasVariants === true`, validate `variants.length >= 1`, all variants have unique SKUs, and **exactly one** `ACTIVE` variant has `isDefault: true`, inserting all in the same transaction.
2. **Product / Variant Locking on Mutation (`PATCH /products/:id`, `POST/PATCH/DELETE /products/:id/variants/...`, `PATCH /products/:id/default-variant`):**
   - Lock the parent `products` row first (`DATABASE.md:323`):
     ```ts
     const [product] = await tx
       .select()
       .from(products)
       .where(and(eq(products.companyId, companyId), eq(products.id, productId), isNull(products.deletedAt)))
       .for('update');
     ```
   - Locking the parent `products` row serializes all concurrent default-variant changes, variant additions/deletions, and simple-product updates for that product.
   - For `hasVariants === false`, reject direct multi-variant creation/deletion and keep the single internal default variant synchronized on `PATCH /products/:id`.
   - **Atomic Default Replacement Ordering:** Because `UNIQUE (product_id) WHERE is_default = true AND status = 'ACTIVE' AND deleted_at IS NULL` is an immediate (non-deferrable) partial unique index, **clear the existing default first**, then set the new active default:
     1. Validate target replacement variant belongs to `(companyId, productId)`, `deletedAt IS NULL`, and `status === 'ACTIVE'` (`BUSINESS_RULES.md:95`).
     2. `UPDATE product_variants SET is_default = false, updated_at = now() WHERE company_id = $1 AND product_id = $2 AND is_default = true AND deleted_at IS NULL`
     3. `UPDATE product_variants SET is_default = true, updated_at = now() WHERE company_id = $1 AND id = $3`
   - When deleting or deactivating the current default variant (`DELETE .../variants/:variantId` or `PATCH .../variants/:variantId` with `status: 'INACTIVE'`), require `replacementDefaultVariantId` in the same request if other active variants exist; if none exist (last active variant), reject with `409 DEFAULT_VARIANT_REQUIRED` (`API.md:399`, `BUSINESS_RULES.md:96-97,459`).

### 2.2 Deterministic Sorted UUID `FOR UPDATE` Locking & Race-Free `inventory` Upsert
1. **Deadlock-Free Multi-Row Locking (`DECISION-008` at `DECISIONS.md:422`, `DATABASE.md:363`):**
   - For any multi-line or multi-warehouse inventory operation (transfers, multi-line `POST /sales-orders/:id/confirm`, `POST /sales-orders/:id/cancel`, multi-line `POST /purchase-orders/:id/receive`):
   - Deduplicate `(warehouseId, productVariantId)` pairs and sort in **ASCII byte order** (matching PostgreSQL `uuid` comparison):
     ```ts
     const sortedKeys = [...uniqueKeys].sort((a, b) => {
       if (a.warehouseId !== b.warehouseId) {
         return a.warehouseId < b.warehouseId ? -1 : 1;
       }
       if (a.productVariantId !== b.productVariantId) {
         return a.productVariantId < b.productVariantId ? -1 : 1;
       }
       return 0;
     });
     ```
   - Lock rows in that exact deterministic order inside the transaction (`SELECT ... FROM inventory WHERE company_id = $1 AND warehouse_id = $2 AND product_variant_id = $3 FOR UPDATE` per sorted key, or batched `ORDER BY warehouse_id ASC, product_variant_id ASC FOR UPDATE`).
2. **Race-Free `inventory` Row Upsert (Inbound Operations):**
   - For operations that may target a `(company_id, warehouse_id, product_variant_id)` pair with no existing `inventory` row yet (Purchase Receipt, positive Stock Adjustment, Transfer destination warehouse):
   - Execute an idempotent zero-row seed in the same deterministic sorted order **before** acquiring the `FOR UPDATE` lock:
     ```ts
     await tx
       .insert(inventory)
       .values({
         companyId,
         warehouseId: key.warehouseId,
         productVariantId: key.productVariantId,
         quantityOnHand: 0,
         quantityReserved: 0,
       })
       .onConflictDoNothing({
         target: [inventory.companyId, inventory.warehouseId, inventory.productVariantId],
       });
     ```
   - In PostgreSQL `READ COMMITTED`, if two concurrent transactions insert the same `(company_id, warehouse_id, product_variant_id)` simultaneously, the second transaction blocks until the first commits/rolls back, avoids `23505`, and then `SELECT ... FOR UPDATE` locks the committed row cleanly.
   - For outbound/reservation operations (`SalesOrder` confirm, negative adjustment, transfer source) where a missing `inventory` row means `0` available stock, a missing row from `SELECT ... FOR UPDATE` immediately fails with `409 INSUFFICIENT_STOCK` (`AppError('INSUFFICIENT_STOCK', 409, ...)`) without creating orphan zero rows.
   - Always check `quantityOnHand + delta >= 0` and `quantityAvailable = quantityOnHand - quantityReserved >= required` in application code to return `409 INSUFFICIENT_STOCK` cleanly, while keeping the DB `CHECK` constraints (`quantity_on_hand >= 0`, `quantity_reserved >= 0`, `quantity_on_hand >= quantity_reserved`) as defense in depth.

### 2.3 Transactional `idempotency_keys` Handling
- **Target Endpoints (`API.md:405`, `DECISION-008` at `DECISIONS.md:411-414`):**
  - `POST /api/v1/businessflow/sales-orders/:id/confirm`
  - `POST /api/v1/businessflow/purchase-orders/:id/receive`
  - (Shared service ready for Phase 3 `POST /api/v1/routepulse/deliveries`)
- **Header & Canonical Payload Hash:**
  - Accept optional `Idempotency-Key` header (validate as non-empty string / UUID when provided; return `422 VALIDATION_ERROR` if malformed).
  - Normalize `endpoint` as method + route path including resource ID (e.g., `POST:/businessflow/sales-orders/${orderId}/confirm`) or include `orderId` in the hashed canonical payload so a key cannot collide across different orders.
  - Compute `requestHash` = SHA-256 hex of recursively key-sorted JSON (`{ params: { id }, body }`).
- **Race-Free Serialization Inside `runInTenantTransaction`:**
  - A naive `SELECT` -> business work -> `INSERT` races under concurrent duplicate `POST` requests in `READ COMMITTED` (the second request sees no key, waits on row lock, then sees the order already `CONFIRMED` and throws `409 INVALID_STATUS_TRANSITION` instead of replaying).
  - **Recommended Pattern (`pg_advisory_xact_lock` + single `INSERT` on commit):**
    1. When `Idempotency-Key` is present, at the very start of `runInTenantTransaction(companyId, async (tx) => ...)`, acquire a transaction-scoped advisory lock using PostgreSQL 16 built-in `hashtextextended`:
       ```ts
       const lockKey = `${companyId}:${endpoint}:${idempotencyKey}`;
       await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
       ```
    2. Query `idempotency_keys` by `(companyId, endpoint, idempotencyKey)`:
       - **Hit with mismatched `requestHash`:** throw `new AppError('DUPLICATE_IDEMPOTENCY_KEY', 409, 'Idempotency-Key was already used with a different request payload.')`.
       - **Hit with matching `requestHash`:** return the stored `responseStatus` and `responseBody` directly (skipping all mutations, stock movements, and audit logs).
    3. **Miss:** execute the business transaction, then insert into `idempotency_keys` (`responseStatus: 200`, `responseBody: payload`) inside the **same** transaction. If the business operation throws and rolls back, the advisory lock releases and no `idempotency_keys` row is persisted.
- **Controller Status Code & `ResponseEnvelopeInterceptor` Alignment:**
  - Use `@HttpCode(HttpStatus.OK)` on `POST .../confirm` and `POST .../receive` (so both initial execution and replay consistently return `200`).
  - Store the unwrapped response DTO in `idempotency_keys.response_body` and return it from the controller so `ResponseEnvelopeInterceptor` (`apps/api/src/common/interceptors/response-envelope.interceptor.ts:39-62`) wraps both original and replayed responses identically in `{ success: true, data: ... }`.

---

## 3. `NUMERIC(12, 2)` Monetary Values & `INTEGER` Stock Quantities End-to-End

| Layer | Monetary Values (`selling_price`, `cost_price`, `unit_price`, `unit_cost`, `subtotal`, `tax_amount`, `discount_amount`, `total_amount`) | Stock / Order Quantities (`quantity_on_hand`, `quantity_reserved`, `quantity`, `received_quantity`) |
|---|---|---|
| **PostgreSQL / Drizzle** | `numeric('<col>', { precision: 12, scale: 2 })` -> Drizzle `PgNumeric` maps to TS **`string`** (`apps/api/node_modules/drizzle-orm/pg-core/columns/numeric.d.ts:11`, e.g. `"125.50"`). Never use `{ mode: 'number' }`. | `integer('<col>')` -> TS **`number`** (`int4`, max `2,147,483,647`). |
| **`@workspace/shared` (`zod ^4.0.0`)** | `MoneyStringSchema`: `z.string().trim().regex(/^(0\|[1-9]\d{0,9})(\.\d{1,2})?$/, ...)` (non-negative `NUMERIC(12, 2)`, max `9999999999.99`), normalized to 2 decimal places (`"12.00"`). Keep input/output types identical (`string`) for clean `nestjs-zod` OpenAPI (`cleanupOpenApiDoc` at `apps/api/src/main.ts:28`) and `react-hook-form` `zodResolver` typing. | `QuantitySchema` (`z.number().int().min(1).max(1_000_000_000)`) and `AdjustmentQuantitySchema` (`z.number().int().refine((n) => n !== 0)`). |
| **NestJS Arithmetic** | Shared `packages/shared` decimal helpers using **`bigint` minor units (cents)**: `parseMoneyToMinorUnits("125.50") -> 12550n` (via string split on `.`, **never** `parseFloat * 100`), exact `bigint` arithmetic (`unitPriceCents * BigInt(qty) - discountCents + taxCents`), and `formatMinorUnitsToMoney(12550n) -> "125.50"`. Zero IEEE-754 floating-point math. | Standard integer arithmetic with explicit bounds checks (`Number.isSafeInteger`, `>= 0`). |
| **`apps/web` Forms & Display** | Bind `<Input type="text" inputMode="decimal" placeholder="0.00" />` directly to string fields in `react-hook-form` (`zodResolver`); display formatted currency in tables using `formatMoneyDisplay` without converting to JS `number` for calculations. | Bind `<Input type="number" step={1} ... {...register('quantity', { valueAsNumber: true })} />` (or controlled integer input) to `z.number().int()`. |

---

## 4. `packages/ui`, `navigation.ts` & `api-client.ts` Integration

### 4.1 `packages/ui/src/layouts/sidebar.tsx` & `apps/web/src/modules/core/navigation.ts`
- **Current Gap:**
  - `SidebarNavGroup` (`packages/ui/src/layouts/sidebar.tsx:19-23`) only supports `{ id, label, items }` and renders every group statically (`sidebar.tsx:110-183`). It does **not** yet support expandable/collapsible groups.
  - `CORE_NAV_GROUPS` (`apps/web/src/modules/core/navigation.ts:56-85`) currently has 3 disabled `Phase 2` placeholders (`/products`, `/inventory`, `/orders`), and `apps/web/src/test/core-shell.test.tsx:69-83` asserts those `Phase 2` badges.
  - `getBreadcrumbsForPath` (`navigation.ts:110-127`) only maps the 5 Core Platform routes and falls back to `Core Platform > Dashboard`.
- **Required Changes:**
  1. **Extend `Sidebar` (`packages/ui/src/layouts/sidebar.tsx`):**
     - Add optional `collapsible?: boolean` and `defaultOpen?: boolean` to `SidebarNavGroup` (or support nested `SidebarNavSubGroup` inside a group).
     - Track expanded state in `Sidebar`, auto-expanding any group whose item matches `currentPath` (`currentPath === item.href || currentPath.startsWith(\`${item.href}/\`)`), with an accessible toggle button (`aria-expanded`, `ChevronDown`/`ChevronRight`) when `!isCollapsed`.
  2. **Expand `navigation.ts` to the 8 BusinessFlow routes (`DESIGN.md:95-107`, `DECISION-008` at `DECISIONS.md:419`):**
     - Categories (`/businessflow/categories`) — `requiredPermissions: 'products.category.view'`
     - Products & Variants (`/businessflow/products`) — `requiredPermissions: 'products.product.view'`
     - Warehouses & Inventory (`/businessflow/inventory`) — `requiredPermissions: ['inventory.warehouse.view', 'inventory.stock.view']` (Sidebar uses `'any'` mode at `sidebar.tsx:69`)
     - Stock Transfers (`/businessflow/transfers`) — `requiredPermissions: 'inventory.stock.view'`
     - Customers (`/businessflow/customers`) — `requiredPermissions: 'customers.customer.view'`
     - Suppliers (`/businessflow/suppliers`) — `requiredPermissions: 'suppliers.supplier.view'`
     - Purchase Orders (`/businessflow/purchase-orders`) — `requiredPermissions: 'purchases.order.view'`
     - Sales Orders (`/businessflow/sales-orders`) — `requiredPermissions: 'sales.order.view'`
     - Organize under expandable BusinessFlow section(s) (e.g., Catalog & Partners / Inventory / Orders, or expandable `BusinessFlow` sub-sections) and update `getBreadcrumbsForPath()` to return `{ label: 'BusinessFlow', href: '/businessflow/products' }` + page title (handling nested detail routes like `/businessflow/products/[id]`, `/businessflow/purchase-orders/[id]`, `/businessflow/sales-orders/[id]`).
     - Update `apps/web/src/test/core-shell.test.tsx:69-83` to match the enabled BusinessFlow navigation (removing the stale `Phase 2` badge assertion while keeping `Phase 3` assertions for RoutePulse).

### 4.2 `packages/ui` Components Audit
- **Ready to use (`packages/ui/src/index.ts`):**
  - `DataTable` (`data-table.tsx:31-126`) with server-side `sortBy`/`order`, loading, error retry, empty state, and `onRowClick`.
  - `FilterPanel`, `SearchInput`, `Pagination` (`table-controls.tsx:18-170`). Note: Radix `SelectInput` (`select.tsx:72-86`) cannot use an empty string `""` item value; use a sentinel like `"ALL"` for "All statuses" filter dropdowns.
  - `ConfirmationDialog` (`confirmation-dialog.tsx:26-80`) for destructive/lifecycle confirmations (delete product/customer/supplier, confirm/cancel orders).
  - `SelectInput` (`select.tsx:29-92`), `FormField` (`form-field.tsx`), `Input` (`input.tsx:8-27`), `Dialog` (`dialog.tsx`), `DropdownMenu` (`dropdown-menu.tsx`), `ToastProvider`/`useToast` (`toast.tsx:36-105`), `PermissionGuard` (`permission-guard.tsx:27-38`), `PageHeader` (`page-header.tsx`).
  - `StatusBadge` (`status-badge.tsx:5-50`) already maps all Phase 2 status tones (`DRAFT`, `ACTIVE`, `INACTIVE`, `CONFIRMED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `PROCESSING`, `PARTIALLY_DELIVERED`, `DELIVERED`, `COMPLETED`, `CANCELLED`).
- **Missing Component Gap (`DatePicker` & `Textarea`):**
  - `DatePicker` is listed in `DESIGN.md:514` but **does not exist** in `packages/ui/src/index.ts:1-26` or `packages/ui/src/components/`. Needed for `Purchase Orders` (`orderDate`, `expectedDate`), `Sales Orders` (`orderDate`), and date filters. Add a clean `DatePicker` component (wrapping styled `<input type="date" />` with `hasError` + `ref` forwarding matching `Input`) and `Textarea` in `packages/ui` and export both from `packages/ui/src/index.ts`.

### 4.3 `api-client.ts` & `Idempotency-Key` Headers
- `apps/web/src/lib/api-client.ts:118-171` merges `options.headers` into `rawFetch` alongside `Authorization` and `X-Company-Id`.
- Add optional `idempotencyKey?: string` to `ApiRequestOptions` (`api-client.ts:118-123`) so `rawFetch` sets `headers['Idempotency-Key'] = options.idempotencyKey` when supplied.
- **Client Key Lifecycle Rule:** Generate `crypto.randomUUID()` once per user intent (stored in state/ref when opening the Sales Order Confirm or Purchase Order Receive dialog, and rotated only after completion or when the form payload changes) — **never** inside a retry callback — so network retries or double-clicks reuse the exact same `Idempotency-Key`.

---

## 5. Open Risks / Planner Considerations
1. **`stock_movements.quantity` sign convention:** `DATABASE.md:379` does not mandate signed vs unsigned `quantity`. Choosing positive `quantity > 0` (with direction implied by `movement_type`: `PURCHASE_RECEIPT`/`TRANSFER_IN`/`SALE_RETURN`/`RELEASE` vs `SALE`/`PURCHASE_RETURN`/`TRANSFER_OUT`/`RESERVATION`) vs signed delta for `ADJUSTMENT` (or split `ADJUSTMENT` + `quantityChange` signed `<> 0`) should be locked cleanly in the shared Zod schema and Drizzle `CHECK` constraint before implementation.
2. **Existing `core-shell.test.tsx`:** Enabling the 8 BusinessFlow nav items will break `apps/web/src/test/core-shell.test.tsx:81` (`expect(screen.getAllByText('Phase 2').length).toBeGreaterThan(0)`) unless updated in the same frontend task.
