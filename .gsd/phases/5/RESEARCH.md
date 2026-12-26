# Phase 5 Research (Level 1)

## 1. Drizzle Migrations, Schema Files, `resetTestDb()`, & RLS Conventions

**Important path note:** Database files live under `apps/api/src/infrastructure/database/`, **not** `apps/api/src/db/`.

### Existing Migrations (`apps/api/drizzle/`)
Latest sequence number is **`0005`** (`apps/api/drizzle/meta/_journal.json:36-45`). Next migration is **`0006_*`**.

- `0000_core_schema.sql` (`idx: 0`)
- `0001_rls_triggers_pgboss.sql` (`idx: 1`)
- `0002_businessflow_schema.sql` (`idx: 2`)
- `0003_businessflow_rls_grants.sql` (`idx: 3`)
- `0004_routepulse_files_schema.sql` (`idx: 4`)
- `0005_routepulse_rls_grants.sql` (`idx: 5`)

Snapshots exist in `apps/api/drizzle/meta/` (`0000_snapshot.json`–`0003_snapshot.json`; note `0004`/`0005` were hand-authored SQL migrations without Drizzle snapshot files).

### Schema Barrel (`apps/api/src/infrastructure/database/schema/index.ts:1-11`)
Re-exports 11 schema files:
- `users.schema.ts`, `companies.schema.ts`, `rbac.schema.ts`, `audit-outbox.schema.ts`, `idempotency.schema.ts`
- `businessflow-catalog.schema.ts`, `businessflow-inventory.schema.ts`, `businessflow-partners.schema.ts`, `businessflow-orders.schema.ts`
- `files.schema.ts`, `routepulse.schema.ts`

### RLS Policy & Grant SQL Conventions (`apps/api/drizzle/0005_routepulse_rls_grants.sql:1-98`)
Separated by `--> statement-breakpoint`. For every tenant-owned table:
```sql
ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "<table>" FORCE ROW LEVEL SECURITY;

CREATE POLICY <table>_tenant_policy ON "<table>"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.<table> TO app_runtime;
```
Append-only tables (e.g., `processed_events`, lines 96–98) get `GRANT SELECT, INSERT` and `REVOKE UPDATE, DELETE ... FROM app_runtime`.

### Test DB Helper (`apps/api/src/test/helpers/test-db.ts:52-102`)
- `resetTestDb()` opens a pool with `TEST_MIGRATION_DATABASE_URL`, runs a single transaction executing `TRUNCATE TABLE ... RESTART IDENTITY CASCADE` (explicitly listing all tenant/core tables), deletes custom roles (`DELETE FROM public.roles WHERE company_id IS NOT NULL`), clears `pgboss.job`, and calls `seedSystemRbac(tx)`.
- **Gotcha:** Any new Phase 5 tables must be added to the `TRUNCATE TABLE` list in `test-db.ts:58-92`.
- `createTestRuntimeDatabaseService()` uses `TEST_DATABASE_URL` (`app_runtime` role, subject to RLS).
- Test migrations run via `apps/api/src/infrastructure/database/migrate-test.ts`.

---

## 2. `BusinessFlowModule` Exports & Cross-Module Consumption by `RoutePulseModule`

### Module Exports
- `BusinessFlowModule` (`apps/api/src/modules/businessflow/businessflow.module.ts:10-28`) imports & re-exports:
  - `CatalogModule`, `InventoryModule`, `PartnersModule`, `PurchaseOrdersModule`, `SalesOrdersModule`
  - Controllers/providers: `BusinessFlowDashboardController`, `BusinessFlowDashboardService`
- `SalesOrdersModule` (`apps/api/src/modules/businessflow/orders/sales-orders.module.ts:8-14`) exports: `SalesOrdersService`, `SalesFulfillmentService`
- `PurchaseOrdersModule` (`apps/api/src/modules/businessflow/orders/purchase-orders.module.ts:7-13`) exports: `PurchaseOrdersService`
- `PartnersModule` (`apps/api/src/modules/businessflow/partners/partners.module.ts:7-12`) exports: `CustomersService`, `SuppliersService`

### RoutePulse Consumption Pattern
- `RoutePulseModule` (`apps/api/src/modules/routepulse/routepulse.module.ts:9-15`) and `DeliveriesModule` (`apps/api/src/modules/routepulse/deliveries/deliveries.module.ts:10-16`) import `BusinessFlowModule` directly (one-way dependency: RoutePulse → BusinessFlow).
- In `DeliveriesService` (`apps/api/src/modules/routepulse/deliveries/deliveries.service.ts:48-50,91-98`):
  - Injects `SalesFulfillmentService` directly for cross-module writes (e.g., `returnStockFromFailedDelivery(tx, ...)`).
  - Injects `@Optional() private readonly salesOrdersService?: SalesOrdersService` and registers a reader callback in constructor (`registerDeliveryReader`) to avoid circular module dependency when `SalesOrdersService` needs delivery summaries.
  - Also imports Drizzle table definitions (`salesOrders`, `salesOrderItems`, `customers`, `warehouses`) for joined read queries within the shared tenant transaction.

---

## 3. Infrastructure Modules & Guards Wiring

### Global Guards/Pipes/Interceptors (`apps/api/src/app.module.ts:52-85`)
Registered globally via `APP_GUARD` / `APP_PIPE` / `APP_INTERCEPTOR` / `APP_FILTER` in order:
1. `ThrottlerGuard` (120 req / 60s)
2. `JwtAuthGuard` (skipped by `@Public()`)
3. `TenantContextGuard` (skipped by `@Public()` or `@SkipTenant()`)
4. `PermissionsGuard` (checks `@RequirePermissions(...)`)
5. `ZodValidationPipe`, `ResponseEnvelopeInterceptor`, `ZodSerializerInterceptor`, `AllExceptionsFilter`

### `TenantContextGuard` (`apps/api/src/common/guards/tenant-context.guard.ts:29-174`)
- Resolves `companyId` from `params.companyId` → `X-Company-Id` header (fails `403 TENANT_ACCESS_DENIED` if both exist and mismatch) → `user_sessions.active_company_id`.
- Queries active `companyMemberships` + active `companies` inside `runInTenantTransaction`, loads `roleIds` and deduplicated `permissions`, and sets `request.tenant: TenantContext`.
- Controllers inject `@CurrentTenant() tenant: TenantContext` and decorate handlers with `@RequirePermissions('...')` (`apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts:50-54`).

### `PermissionsGuard` (`apps/api/src/common/guards/permissions.guard.ts:10-48`)
- Reads `REQUIRE_PERMISSIONS_KEY` metadata (`PermissionKey[]`); requires **all** listed permissions (`requiredPermissions.every(...)`), throwing `403 PERMISSION_DENIED` otherwise.

### `IdempotencyService` (`apps/api/src/common/idempotency/idempotency.service.ts:50-120`)
- Import `IdempotencyModule` in feature module.
- Method: `idempotencyService.execute<T>({ tx, companyId, endpoint, idempotencyKey, requestPayload, statusCode, execute })`
- Validates key via `IdempotencyKeySchema` (`422`), acquires `pg_advisory_xact_lock(hashtextextended(lockScope, 0))`, hashes canonicalized JSON payload with SHA-256, returns `{ replayed: true, data }` on match or throws `409 DUPLICATE_IDEMPOTENCY_KEY` on payload mismatch, otherwise executes and persists to `idempotency_keys`.
- Controllers accept `@Headers('idempotency-key') idempotencyKey: string | undefined` (e.g., `deliveries.controller.ts:62`).

### `FilesService` (`apps/api/src/modules/files/files.service.ts:34-120`)
- Import `FilesModule` (backed by `StorageService` for S3/MinIO).
- Key methods:
  - `createPresignedDeliveryProofUpload(tx, { companyId, userId, deliveryId, fileName, mimeType, fileSize })` → validates `ALLOWED_POD_MIME_TYPES` & `MAX_POD_FILE_BYTES`, builds tenant-scoped key `companies/${companyId}/deliveries/${deliveryId}/proof/${fileId}`, returns `{ file, uploadUrl, expiresInSeconds }`.
  - `getAuthorizedFile(tx, companyId, fileId)` → queries `files` with `companyId` + `isNull(deletedAt)`.
  - `attachDownloadUrls(...)` → attaches presigned download URLs to file records.
- **Note:** Current presign method is delivery-proof-specific; Phase 5 file attachments for other entities should add/generalize a scoped method on `FilesService` keeping `companies/${companyId}/...` key prefixing.

### `AuditLogsService` (`apps/api/src/modules/audit-logs/audit-logs.service.ts:68-120`)
- `record(tx, { companyId, userId, action, entityType, entityId, oldValues, newValues, ipAddress })` — writes inside caller's transaction and recursively redacts sensitive keys (`password`, `token`, `secret`, etc.).
- `listForCompany(companyId, query)` — tenant-scoped paginated read.

---

## 4. RBAC Permission/Role Catalog & Seeding

### Permission Catalog (`packages/shared/src/rbac/permissions.ts:1-412`)
- `PERMISSION_CATALOG` is a `const` array of `{ key, module, resource, action, description }` objects using `module.resource.action` naming.
- Exports: `PERMISSION_CATALOG`, `PermissionKey` (union type), `PERMISSIONS`, `PERMISSION_KEYS`.
- Existing modules: `settings`, `users`, `roles`, `audit`, `notifications`, `products`, `inventory`, `customers`, `suppliers`, `sales`, `purchases`, `reports` (`reports.businessflow.view`), `routepulse` (`routepulse.report.view`).

### System Roles (`packages/shared/src/rbac/system-roles.ts:1-210`)
- `SYSTEM_ROLES`: 10 roles — `owner`, `admin`, `manager`, `accountant`, `inventory_manager`, `sales_staff`, `purchase_staff`, `warehouse_staff`, `delivery_manager`, `driver`.
- `owner` receives `ALL_KEYS`; `admin` receives all except `'roles.permission.manage'`.

### Seeding (`apps/api/src/infrastructure/database/seed.ts:23-102`)
- `seedSystemRbac(db)` upserts all `PERMISSIONS` (`onConflictDoUpdate` on `key`), upserts `SYSTEM_ROLES` where `companyId IS NULL`, **deletes and re-inserts** `role_permissions` for each system role (idempotent sync).
- Also invoked by `resetTestDb()` in integration/security tests. System roles are **not** seeded via SQL migrations.

---

## 5. Money Math Helpers (`packages/shared/src/common/money.ts:1-146`)

Exact integer minor-unit (`bigint` cents) arithmetic with `NUMERIC(12, 2)` bounds (`MAX_MINOR_UNITS = 999_999_999_999n`):
- `MONEY_REGEX = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/`
- `MoneyStringSchema` (Zod string schema)
- `parseMoneyToMinorUnits(value: string): bigint`
- `formatMinorUnitsToMoney(minorUnits: bigint): string`
- `normalizeMoneyString(value: string): string`
- `formatMoneyDisplay(value: string): string` (comma-grouped string formatting, no floats)
- `calculateOrderLineTotals(input: OrderLineInput): CalculatedOrderLineTotals`
- `calculateOrderHeaderTotals(inputs: readonly OrderLineInput[]): CalculatedOrderHeaderTotals`

---

## 6. Dashboard Endpoints, Web Navigation, API Client, & Playwright E2E

### Dashboard Endpoints
- `GET /api/v1/businessflow/dashboard` → `BusinessFlowDashboardController` (`apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.controller.ts:14-31`), guarded by `@RequirePermissions('reports.businessflow.view')`.
- `GET /api/v1/routepulse/dashboard` → `RoutePulseDashboardController` (`apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.controller.ts:13-26`), guarded by `@RequirePermissions('routepulse.report.view')`.

### Web Navigation (`apps/web/src/modules/core/navigation.ts:21-221`)
- `CORE_NAV_GROUPS`: 3 groups (`core`, `businessflow`, `routepulse`). Each item has `{ id, label, href, icon, requiredPermissions? }`.
- `getBreadcrumbsForPath(pathname)` maps static routes (`CORE_ROUTE_TITLES`, `BUSINESSFLOW_ROUTE_TITLES`, `ROUTEPULSE_ROUTE_TITLES`) and dynamic detail prefixes (`/businessflow/products/`, `/businessflow/purchase-orders/`, `/businessflow/sales-orders/`, `/routepulse/deliveries/`).

### API Client (`apps/web/src/lib/api-client.ts:1-232`)
- `API_BASE_URL` defaults to `http://localhost:4000/api/v1` (`NEXT_PUBLIC_API_URL`).
- Holds in-memory `accessToken` & `activeCompanyId`; auto-attaches `Authorization: Bearer ...`, `X-Company-Id`, and optional `Idempotency-Key`.
- Single-flight token refresh via `POST /auth/refresh` with `navigator.locks` (`'bf-auth-refresh'`).
- Exports `apiRequest<T>(path, options)` (unwraps `json.data`) and `apiRequestPaginated<T>(path, options)` (returns `{ data, meta }`).

### Playwright E2E (`playwright.config.ts:1-58`)
- `testDir: './tests/e2e'`, `workers: 1`, `fullyParallel: false`, `timeout: 120_000`.
- Spawns isolated API (`E2E_API_PORT=4100`) and Next.js web (`E2E_WEB_PORT=3100`, `NEXT_DIST_DIR='.next-e2e'`).
- Existing suites: `tests/e2e/phase1/core-platform.spec.ts`, `tests/e2e/phase2/businessflow.spec.ts`, `tests/e2e/phase3/routepulse.spec.ts`, `tests/e2e/phase4/mvp-smoke.spec.ts`.
