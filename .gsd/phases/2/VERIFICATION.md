---
phase: 2
verified: 2026-12-20T12:03:00Z
status: gaps_found
score: 6/16 must-haves empirically verified (1 failed, 9 awaiting unsandboxed PostgreSQL/Docker test run)
is_re_verification: false
gaps:
  - truth: "All 8 BusinessFlow operational web pages and 3 detail views work correctly across tabs, dialogs, RBAC guards, exact bigint previews, and stable Idempotency-Key retries"
    status: failed
    reason: "On /businessflow/inventory, clicking the Warehouses tab does not set userPickedTabRef.current = true, so the initialization useEffect (which depends on activeTab) immediately snaps users with inventory.stock.view back to the Stock Balances tab."
    artifacts:
      - path: "apps/web/src/app/(app)/businessflow/inventory/page.tsx"
        issue: "Line 326 Warehouses tab onClick calls setActiveTab('warehouses') without setting userPickedTabRef.current = true (unlike Balances line 302 and Movements line 314), while lines 54-62 revert activeTab back to 'balances' whenever !userPickedTabRef.current && canViewStock && activeTab !== 'balances'."
    missing:
      - "Set userPickedTabRef.current = true inside the Warehouses tab onClick handler (or initialize tab once via a boolean ref instead of re-running on activeTab changes)."
      - "Add an RTL regression test in apps/web/src/test/businessflow-pages.test.tsx verifying a user with both inventory.stock.view and inventory.warehouse.view can click and stay on the Warehouses tab."
  - truth: "Live PostgreSQL RLS, concurrency, security, integration tests (pnpm --filter @workspace/api test), and Playwright Phase 2 E2E pass"
    status: uncertain
    reason: "Sandbox denies loopback TCP 127.0.0.1:5432 and Docker named pipe (npipe:////./pipe/docker_engine); STATE.md also lists pnpm --filter @workspace/api test as pending and 3-SUMMARY.md notes businessflow-rls.spec.ts needed re-run after a CHECK constraint assertion edit."
    artifacts:
      - path: "apps/api/src/test/integration/businessflow-rls.spec.ts"
        issue: "Re-run unverified empirically after assertion edit."
      - path: "apps/api/src/test/security/businessflow-isolation.spec.ts"
        issue: "Not executed in-sandbox (Postgres unreachable)."
      - path: "apps/api/src/test/security/businessflow-concurrency.spec.ts"
        issue: "Not executed in-sandbox (Postgres unreachable)."
      - path: "tests/e2e/phase2/businessflow.spec.ts"
        issue: "Not executed in-sandbox (Docker/Postgres/Mailpit unreachable)."
    missing:
      - "Run pnpm --filter @workspace/api test against live PostgreSQL (app_runtime) outside sandbox and confirm all 13 spec files pass."
      - "Run Playwright Phase 2 E2E suite (tests/e2e/phase2/businessflow.spec.ts) after fixing /businessflow/inventory Warehouses tab."
---

# Phase 2 Verification — BusinessFlow Core Operations

**Verdict:** `gaps_found` (`6/16` empirically verified in-sandbox; `1` real UI defect found; `9` statically verified & built cleanly, awaiting live PostgreSQL/Docker test execution outside the sandbox).

---

## Commands Executed & Empirical Results

| Command | Exit Code | Result |
|---|---|---|
| `git status -s` | `0` | Clean except pre-existing uncommitted diff in `apps/web/tsconfig.json` (not modified). |
| `pnpm -r typecheck` | `0` | `4/4` workspace packages passed (`packages/shared`, `packages/ui`, `apps/api`, `apps/web`). |
| `pnpm -r lint` | `0` | `4/4` workspace packages passed (`eslint src` clean across all packages). |
| `pnpm --filter @workspace/shared test` | `0` | `3/3` test files, `15/15` tests passed (`schemas.test.ts`, `businessflow-contracts.test.ts`, `rbac.test.ts`). |
| `pnpm --filter @workspace/ui test` | `0` | `1/1` test file, `10/10` tests passed (`components.test.tsx`). |
| `pnpm --filter @workspace/web test` | `0` | `3/3` test files, `15/15` tests passed (`auth-client.test.tsx`, `businessflow-pages.test.tsx`, `core-shell.test.tsx`). Note: stderr showed one React controlled/uncontrolled warning on `Select` in `DeleteVariantDialog` test. |
| `pnpm -r build` | `0` | `packages/shared` (`tsc`), `apps/api` (`nest build`), and `apps/web` (`next build` — all 23 static/dynamic routes compiled cleanly) succeeded. Note: Next.js ESLint plugin warning only. |
| Anti-pattern scan (`Select-String` across Phase 2 files) | `0` | No matches for `TODO`, `FIXME`, `XXX`, `HACK`, `coming soon`, `console.log`, `parseFloat`, or `not implemented`. |
| `Test-NetConnection 127.0.0.1 -Port 5432` | `0` (`False`) | Sandbox blocks loopback TCP `5432`. |
| `docker ps` | `1` | Sandbox denies `npipe:////./pipe/docker_engine` and `C:\Users\dell\.docker\config.json`. |
| `pnpm --filter @workspace/api test` | Not run | Blocked in-sandbox (requires live PostgreSQL on `5432`). Also listed as remaining step in `.gsd/STATE.md`. |
| `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts` | Not run | Blocked in-sandbox (requires live Docker/PostgreSQL/Mailpit and ports). |

---

## Pre-Existing Uncommitted Diff (Untouched)

`apps/web/tsconfig.json` has an uncommitted diff reordering `include` entries and adding `.next-e2e/types/**/*.ts` (likely auto-generated during the Playwright E2E Next.js build using `.next-e2e`). It was left untouched during verification.

---

## Must-Haves

### Truths

| # | Truth | Status | Evidence |
|---|---|---|---|
| T1 | `PERMISSION_CATALOG` includes `purchases.order.cancel` (granted to Owner, Admin, Manager; excluded from Purchase Staff), and `Sales Staff` includes `inventory.warehouse.view` | ✓ VERIFIED | Inspected `packages/shared/src/rbac/permissions.ts` and `system-roles.ts`; `rbac.test.ts` passed (`4/4`). |
| T2 | Monetary fields use `NUMERIC(12, 2)` strings and exact `bigint` minor-unit math with zero JS float drift | ✓ VERIFIED | Inspected `packages/shared/src/common/money.ts`; `businessflow-contracts.test.ts` (`6/6`) and `businessflow-pages.test.tsx` (`19.99 * 3 - 5.00 + 2.48 = 57.45`) passed. |
| T3 | BusinessFlow Zod schemas validate integer stock, signed non-zero adjustments, distinct transfer warehouses (no duplicate variants), no duplicate PO receive items, single active default variant rules, required SO `warehouseId`, and `IdempotencyKeySchema` | ✓ VERIFIED | Inspected `packages/shared/src/businessflow/{catalog,inventory,partners,orders}.schema.ts`; `businessflow-contracts.test.ts` passed. |
| T4 | `Sidebar` supports `collapsible`/`defaultOpen` groups with `aria-expanded` and active-path auto-expand; `DatePicker` and `Textarea` forward refs with design tokens and `hasError`/`aria-invalid` | ✓ VERIFIED | Inspected `packages/ui/src/layouts/sidebar.tsx`, `components/date-picker.tsx`, `components/textarea.tsx`, `src/index.ts`; `@workspace/ui` tests passed (`10/10`). |
| T5 | 15-table Phase 2 Drizzle schema, composite `(company_id, id)` FKs, partial unique indexes, CHECK constraints, inline `ENABLE`+`FORCE RLS`, `REVOKE UPDATE, DELETE` on `stock_movements` & `idempotency_keys` from `app_runtime`, and `resetTestDb()` sync | ? UNCERTAIN | Statically verified all schema files, `0002_businessflow_schema.sql`, `0003_businessflow_rls_grants.sql`, `meta/_journal.json`, `test-db.ts`, and `businessflow-rls.spec.ts`. Live `app_runtime` DB execution blocked by sandbox (`5432` denied); `3-SUMMARY.md` noted `5/6` on first run prior to CHECK assertion edit. |
| T6 | Shared `@Global() IdempotencyModule` serializes duplicate keys with `pg_advisory_xact_lock(hashtextextended(...))`, hashes canonical sorted-key JSON via SHA-256, replays matching payloads, and throws `409 DUPLICATE_IDEMPOTENCY_KEY` on mismatch | ? UNCERTAIN | Statically verified `idempotency.service.ts` and `idempotency.module.ts`; compiles & builds cleanly. Live PG concurrency/replay test blocked by sandbox. |
| T7 | `WarehousesModule` & `InventoryModule` enforce unique codes, delete reference guards, audit logs, append-only signed `stock_movements`, non-negative availability, and sorted ASCII `(warehouseId, productVariantId)` `FOR UPDATE` locking | ? UNCERTAIN | Statically verified `warehouses.service.ts`, `inventory.service.ts` (`sortInventoryKeys`, `receiveStockInTx`, `reserveStockInTx`, `releaseReservedStockInTx`), and controllers; compiles & builds cleanly. Live PG concurrency test blocked by sandbox. |
| T8 | `CatalogModule` enforces case-insensitive unique category names, cycle checks, batched `inArray` variant loading (no N+1), internal simple default sync, and `FOR UPDATE` atomic default-variant replacement (`409 DEFAULT_VARIANT_REQUIRED`) | ? UNCERTAIN | Statically verified `categories.service.ts`, `products.service.ts`, and controllers; compiles & builds cleanly. Live PG concurrency test blocked by sandbox. |
| T9 | `PartnersModule` provides paginated, searchable, tenant-scoped Customers & Suppliers CRUD with soft-delete (`deletedAt` + `status = 'INACTIVE'`) and audit logging | ? UNCERTAIN | Statically verified `customers.{service,controller}.ts` and `suppliers.{service,controller}.ts`; compiles & builds cleanly. Live PG integration test blocked by sandbox. |
| T10 | `PurchaseOrdersModule` computes exact `bigint` totals, preserves snapshots, locks edits to `DRAFT`, resolves `warehouseId ?? defaultWarehouseId` (`422` if neither), prevents over-receiving, honors `Idempotency-Key` on receive, and enforces `purchases.order.cancel` | ? UNCERTAIN | Statically verified `purchase-orders.{service,controller}.ts`; compiles & builds cleanly. Live PG integration test blocked by sandbox. |
| T11 | `SalesOrdersModule` requires `warehouseId`, computes exact `bigint` totals & snapshots, locks edits to `DRAFT`, reserves stock atomically with `Idempotency-Key` on confirm, releases reservations on cancelling `CONFIRMED`, and returns tenant-scoped `[]` from `GET /:id/deliveries` | ? UNCERTAIN | Statically verified `sales-orders.{service,controller}.ts`; compiles & builds cleanly. Live PG integration test blocked by sandbox. |
| T12 | `BusinessFlowModule` + `IdempotencyModule` wired into `AppModule` without circular deps; Supertest isolation/RBAC/concurrency suites and OpenAPI `cleanupOpenApiDoc` exist and pass | ? UNCERTAIN | Wiring verified in `businessflow.module.ts` & `app.module.ts` (acyclic DAG) and `nest build` exited `0`. `businessflow-isolation.spec.ts` and `businessflow-concurrency.spec.ts` exist and typecheck cleanly, but live Supertest execution is blocked by sandbox and still pending per `STATE.md`. |
| T13 | `api-client.ts` emits `Idempotency-Key`, `businessflow-api.ts` centralizes all Phase 2 calls with caller-managed keys, and `navigation.ts` enables 8 BusinessFlow routes under collapsible sidebar with detail breadcrumbs | ✓ VERIFIED | Inspected `api-client.ts`, `businessflow-api.ts`, `navigation.ts`, `dashboard/page.tsx`; `core-shell.test.tsx` passed (`5/5`) asserting `Idempotency-Key` header, RBAC filtering, toggle `aria-expanded`, and detail breadcrumbs. |
| T14 | All 8 BusinessFlow web pages + 3 detail views function cleanly across tabs, forms, RBAC gating, exact decimal previews, and stable `Idempotency-Key` retries | ✗ FAILED | **Bug in `apps/web/src/app/(app)/businessflow/inventory/page.tsx:326`**: Clicking the `Warehouses` tab omits `userPickedTabRef.current = true`, so the `useEffect` at lines 54–62 immediately resets `activeTab` back to `'balances'` for any user holding `inventory.stock.view`. |
| T15 | Web RTL tests (`businessflow-pages.test.tsx`), `shared`/`ui`/`web` Vitest suites, `typecheck`, `lint`, `build`, and `docs/02-architecture/API.md` §5/§8.2 alignment pass | ✓ VERIFIED | `shared` (`15/15`), `ui` (`10/10`), `web` (`15/15`), `typecheck` (`4/4`), `lint` (`4/4`), `build` (`3/3`) all exited `0`. Verified all 8 `API.md` §5 endpoint tables and §8.2 error codes against NestJS controllers. |
| T16 | Live PostgreSQL API test suite (`pnpm --filter @workspace/api test`, 13 specs) and Playwright Phase 2 E2E (`tests/e2e/phase2/businessflow.spec.ts`) pass | ? UNCERTAIN | Cannot run inside sandbox (PostgreSQL port `5432` and Docker pipe denied). Must be run outside sandbox after fixing T14. |

---

### Artifacts (3-Level Check: Exists, Substantive, Wired)

| Path | Exists | Substantive | Wired | Notes |
|---|---|---|---|---|
| `packages/shared/src/common/money.ts` | ✓ | ✓ | ✓ | Pure `bigint` minor-unit math; consumed by API orders & web order dialogs. |
| `packages/shared/src/businessflow/*.schema.ts` | ✓ | ✓ | ✓ | 4 schema modules exported via `packages/shared/src/index.ts`. |
| `packages/ui/src/components/{date-picker,textarea}.tsx` | ✓ | ✓ | ✓ | ForwardRef + `hasError` + exported via `packages/ui/src/index.ts`. |
| `packages/ui/src/layouts/sidebar.tsx` | ✓ | ✓ | ✓ | Collapsible groups with `aria-expanded` + auto-expand active route. |
| `apps/api/src/infrastructure/database/schema/{businessflow-*,idempotency}.schema.ts` | ✓ | ✓ | ✓ | 15 tables exported from `schema/index.ts`. |
| `apps/api/drizzle/0002_businessflow_schema.sql` | ✓ | ✓ | ✓ | Registered in `_journal.json` (`idx: 2`); 15 tables, composite FKs, partial unique indexes, CHECK constraints. |
| `apps/api/drizzle/0003_businessflow_rls_grants.sql` | ✓ | ✓ | ✓ | Registered in `_journal.json` (`idx: 3`); `ENABLE`+`FORCE RLS` + append-only revokes on `stock_movements` & `idempotency_keys`. |
| `apps/api/src/common/idempotency/idempotency.{module,service}.ts` | ✓ | ✓ | ✓ | `@Global()` module imported by `AppModule`, `PurchaseOrdersModule`, `SalesOrdersModule`. |
| `apps/api/src/modules/businessflow/catalog/*` | ✓ | ✓ | ✓ | `Categories` & `Products` controllers/services wired in `CatalogModule`. |
| `apps/api/src/modules/businessflow/inventory/*` | ✓ | ✓ | ✓ | `Warehouses` & `Inventory` controllers/services wired in `InventoryModule`. |
| `apps/api/src/modules/businessflow/partners/*` | ✓ | ✓ | ✓ | `Customers` & `Suppliers` controllers/services wired in `PartnersModule`. |
| `apps/api/src/modules/businessflow/orders/*` | ✓ | ✓ | ✓ | `PurchaseOrders` & `SalesOrders` wired in `BusinessFlowModule`. |
| `apps/api/src/modules/businessflow/businessflow.module.ts` | ✓ | ✓ | ✓ | Imported in `apps/api/src/app.module.ts`. |
| `apps/api/src/test/{integration,security}/businessflow-*.spec.ts` (+ module specs) | ✓ | ✓ | ? | 8 Phase 2 spec files present; live execution blocked by sandbox. |
| `apps/web/src/lib/{api-client,businessflow-api}.ts` | ✓ | ✓ | ✓ | `idempotencyKey` header + typed client for all Phase 2 endpoints. |
| `apps/web/src/modules/core/navigation.ts` | ✓ | ✓ | ✓ | 8 BusinessFlow routes under collapsible section + detail breadcrumbs. |
| `apps/web/src/app/(app)/businessflow/{categories,products,products/[id],inventory,transfers,customers,suppliers,purchase-orders,purchase-orders/[id],sales-orders,sales-orders/[id]}/page.tsx` | ✓ | ✓ | ✓ (bug in `inventory/page.tsx`) | All 11 routes compile & build cleanly; `inventory/page.tsx:326` tab-snap bug. |
| `apps/web/src/modules/businessflow/**` | ✓ | ✓ | ✓ | All 10 dialogs present and wired. |
| `apps/web/src/test/businessflow-pages.test.tsx` | ✓ | ✓ | ✓ | `5/5` tests passing under Vitest + RTL. |
| `tests/e2e/phase2/businessflow.spec.ts` | ✓ | ✓ | ? | Substantive full-stack multi-tenant E2E; execution blocked by sandbox. |
| `docs/02-architecture/API.md` | ✓ | ✓ | ✓ | §5 and §8.2 aligned with controllers (minor `(UUID)` doc wording noted). |

---

### Key Links

| From | To | Via | Status |
|---|---|---|---|
| `packages/shared/src/index.ts` | `apps/api` & `apps/web` | `@workspace/shared` exports | ✓ WIRED |
| `apps/api/src/app.module.ts` | `BusinessFlowModule` & `IdempotencyModule` | NestJS `imports` | ✓ WIRED |
| `PurchaseOrdersService` & `SalesOrdersService` | `InventoryService` & `IdempotencyService` | `receiveStockInTx`, `reserveStockInTx`, `releaseReservedStockInTx`, `IdempotencyService.execute` | ✓ WIRED |
| `apps/web` pages & dialogs | `apps/api` `/api/v1/businessflow/*` | `businessflow-api.ts` -> `api-client.ts` (`Idempotency-Key` + `X-Company-Id` + `Authorization`) | ✓ WIRED |
| `Sidebar` collapsible group | `/businessflow/*` routes | `CORE_NAV_GROUPS` + `useEffect` auto-expand on `currentPath` | ✓ WIRED |
| `ReceivePoDialog` & `SalesOrderDetailPage` | `POST .../receive` & `POST .../confirm` | Dialog-scoped `crypto.randomUUID()` `idempotencyKey` state | ✓ WIRED |

---

## Anti-Patterns & Warnings Found

- 🛑 **Functional Bug (Blocker):** `apps/web/src/app/(app)/businessflow/inventory/page.tsx:326` — The `Warehouses` tab button calls `setActiveTab('warehouses')` without setting `userPickedTabRef.current = true`. Lines 54–62 re-run whenever `activeTab` changes and immediately reset `activeTab` back to `'balances'` when `canViewStock` is true, trapping dual-permission users (`Owner`, `Admin`, `Manager`, `Inventory Manager`, `Warehouse Staff`) away from the Warehouses tab until they click `Stock Balances` or `Stock Movements` first.
- ⚠️ **Warning — Dialog reset dependency:** `apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx:51-63` lists `receivableItems` (derived via `useMemo` from `order.items`) in the reset `useEffect` dependency array; a background query refetch while open could reset entered quantities and rotate `idempotencyKey`.
- ⚠️ **Warning — Copy mismatch on Category Delete:** `apps/web/src/app/(app)/businessflow/categories/page.tsx:251` says the category `"will be deactivated. Products linked to it remain intact."`, whereas `CategoriesService.delete` hard-deletes unreferenced categories and returns `409 CONFLICT` if child categories or non-deleted products exist.
- ⚠️ **Warning — React controlled/uncontrolled Select warning:** `pnpm --filter @workspace/web test` emits `Select is changing from uncontrolled to controlled` in stderr (`DeleteVariantDialog` in `variant-dialogs.tsx:365` passes `value={replacementId || undefined}`; same pattern appears in `ReceivePoDialog` line 153).
- ⚠️ **Warning — `ProductFormDialog` toggle edge case:** `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx:191-211` clears simple fields when checking `hasVariants`, but does not clear `variants` when unchecking `hasVariants`, which would trigger a Zod error if a user toggles on, adds a variant, then toggles off.
- ℹ️ **Info — `API.md` wording:** `docs/02-architecture/API.md` §8.2 describes `Idempotency-Key` as `(UUID)`, whereas `IdempotencyKeySchema` accepts any `1..128` char `[A-Za-z0-9._-]+` string.
- ℹ️ **Info — Uncommitted diff:** `apps/web/tsconfig.json` includes `.next-e2e/types/**/*.ts` (uncommitted; left untouched).

---

## Human / Unsandboxed Verification Needed

### 1. Run Full Live PostgreSQL API Test Suite (`@workspace/api`)
**Test:** With Docker Compose PostgreSQL running (`docker compose up -d postgres`), run `pnpm --filter @workspace/api test`.
**Expected:** All 13 spec files pass — especially `businessflow-rls.spec.ts`, `inventory-concurrency.spec.ts`, `catalog-default-variant.spec.ts`, `partners.spec.ts`, `purchase-orders.spec.ts`, `sales-orders.spec.ts`, `businessflow-isolation.spec.ts`, and `businessflow-concurrency.spec.ts`.
**Why human/unsandboxed:** Sandbox blocks loopback TCP `127.0.0.1:5432` and Docker named pipe.

### 2. Re-Run Playwright Phase 2 E2E (Including Warehouses Tab Click)
**Test:** After applying Plan 2.15 (fixing `inventory/page.tsx:326`), run `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts` and `tests/e2e/phase1/core-platform.spec.ts`.
**Expected:** Both suites pass against isolated E2E servers, including switching directly to the **Warehouses** tab as `Owner A`.
**Why human/unsandboxed:** Sandbox cannot start Docker services or bind local ports.

### 3. Visual Review of BusinessFlow Pages (Light & Dark Themes)
**Test:** Open `/businessflow/products/[id]`, `/businessflow/inventory`, `/businessflow/transfers`, `/businessflow/purchase-orders/[id]`, and `/businessflow/sales-orders/[id]` in both light and dark modes on desktop and mobile widths.
**Expected:** Collapsible BusinessFlow sidebar auto-expands, tables remain readable without overflow clipping, status badges and monetary alignment follow `DESIGN.md`.
**Why human:** Visual polish and responsive layout require browser inspection.

---

## Gap Closure Plan Created

- `.gsd/phases/2/15-PLAN.md` (`gap_closure: true`) — Fixes the `/businessflow/inventory` Warehouses tab bug, adds RTL regression test, cleans up the small copy/warning items, and executes the unsandboxed API + Playwright verification gate.

---

## Verdict

**Status: `gaps_found`** — Phase 2 has one concrete functional bug in `/businessflow/inventory` (Warehouses tab snaps back to Stock Balances for dual-permission users) and 9 database-backed runtime truths that could not be empirically executed inside this sandbox (`pnpm --filter @workspace/api test` and Playwright E2E). All static checks, `@workspace/shared`, `@workspace/ui`, `@workspace/web` tests (`40/40`), `typecheck`, `lint`, and `pnpm -r build` passed cleanly.
