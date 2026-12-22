---
phase: 2
verified: 2026-12-22T16:29:50Z
status: human_needed
score: 6/16 must-haves empirically verified (0 code failures, 10 awaiting unsandboxed execution)
is_re_verification: true
gaps:
  - truth: "Clean workspace production build (pnpm -r build, specifically @workspace/web next build) succeeds"
    status: uncertain
    reason: "packages/shared (tsc) and apps/api (nest build) exited 0, while @workspace/web next build failed in-sandbox: first run hit [Error: Invariant: no direct app page entry found for /_not-found] with a partial pre-existing .next/server/app-paths-manifest.json (2 of 24 entries), and a clean rebuild after removing gitignored apps/web/.next failed with getaddrinfo ENOTFOUND fonts.googleapis.com (offline sandbox)."
    artifacts:
      - path: "apps/web/src/app/layout.tsx"
        issue: "next/font/google cannot fetch Inter in the offline sandbox."
    missing:
      - "Run a clean pnpm -r build (after removing stale apps/web/.next if needed) in an environment with internet access or warm font cache and confirm exit code 0."
  - truth: "Live PostgreSQL RLS, concurrency, security, integration tests (pnpm --filter @workspace/api test, 13 spec files), and Playwright Phase 2/1 E2E pass"
    status: uncertain
    reason: "Inside this sandbox, pnpm --filter @workspace/api test fails at startup with ERR_SWC_NATIVE_CACHE (Access is denied on SWC cache directories), Docker named pipe and config are denied, and loopback TCP ports 127.0.0.1:5433, 5432, 8025, and 1025 are all unreachable. Playwright E2E was not invoked because it requires those services plus online Google Fonts and runs next dev with NEXT_DIST_DIR=.next-e2e (which mutates apps/web/tsconfig.json)."
    artifacts:
      - path: "apps/api/src/test/integration/businessflow-rls.spec.ts"
        issue: "Not executed in-sandbox (ERR_SWC_NATIVE_CACHE + PostgreSQL 5433/5432 unreachable)."
      - path: "apps/api/src/test/security/businessflow-isolation.spec.ts"
        issue: "Not executed in-sandbox (ERR_SWC_NATIVE_CACHE + PostgreSQL 5433/5432 unreachable)."
      - path: "apps/api/src/test/security/businessflow-concurrency.spec.ts"
        issue: "Not executed in-sandbox (ERR_SWC_NATIVE_CACHE + PostgreSQL 5433/5432 unreachable)."
      - path: "tests/e2e/phase2/businessflow.spec.ts"
        issue: "Not executed in-sandbox (Docker/Postgres/Mailpit unreachable; offline fonts; next dev would mutate tsconfig.json)."
    missing:
      - "Run pnpm --filter @workspace/api test outside the sandbox against live PostgreSQL (app_runtime) and confirm all 13 spec files pass."
      - "Run pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts --timeout=180000 and tests/e2e/phase1/core-platform.spec.ts outside the sandbox."
---

# Phase 2 Re-Verification — BusinessFlow Core Operations

**Verdict:** `human_needed` (`6/16` must-haves empirically verified with exit code `0` in-sandbox; **0 code defects remaining** — previously failed `T14` (`Warehouses` tab snap-back bug) and all 5 minor warning cleanups from `.gsd/phases/2/15-PLAN.md` are **fixed and verified**; `10/16` truths require unsandboxed execution for live PostgreSQL `app_runtime`, SWC cache, Playwright E2E, and online/clean `@workspace/web` `next build`).

> **Note on repository state:** At the time of re-verification, `git log -5 --oneline` shows `b3b5c2c fix(phase-2): close warehouses tab bug and minor warnings` is already committed at `HEAD` (containing the Plan 2.15 edits, `.gsd/phases/2/15-PLAN.md`, `.gsd/phases/2/VERIFICATION.md`, `.gsd/STATE.md`, `apps/web/tsconfig.json`, and `apps/web/next-env.d.ts`). All verification checks were performed against the actual codebase on disk, not against `STATE.md` or `SUMMARY.md` claims. `apps/web/tsconfig.json` was not modified (`git diff -- apps/web/tsconfig.json` produced no diff). As a standard side effect of running `next build` without `NEXT_DIST_DIR`, `apps/web/next-env.d.ts` line 3 switched from `./.next-e2e/types/routes.d.ts` back to `./.next/types/routes.d.ts`.

---

## Previous Failure & Minor Warning Cleanups (Plan 2.15)

| Item | File & Line | Status | Evidence |
|---|---|---|---|
| **Previously Failed:** `Warehouses` tab click guard | `apps/web/src/app/(app)/businessflow/inventory/page.tsx:354-367` | ✓ FIXED & VERIFIED | `onClick` now executes `userPickedTabRef.current = true;` before `setActiveTab('warehouses')`, preventing the `useEffect` at lines 52–61 from resetting `activeTab` to `'balances'` when `canViewStock` is true. |
| **Regression Test (RTL):** Direct `Warehouses` tab click | `apps/web/src/test/businessflow-pages.test.tsx:480-489` | ✓ VERIFIED | User holds both `inventory.stock.view` and `inventory.warehouse.view`; test clicks `getByRole('tab', { name: 'Warehouses' })` as the **first** tab interaction and asserts `aria-selected="true"` and `WH-MAIN` render. Passed under `pnpm --filter @workspace/web test` (`15/15`). |
| **Regression Test (E2E):** Direct `Warehouses` tab click | `tests/e2e/phase2/businessflow.spec.ts:116-120` | ✓ CODE VERIFIED (E2E run unsandboxed) | Clicks `Warehouses` tab after creating `Main Warehouse` and `East Hub`, asserting `aria-selected="true"` and visibility of both warehouse names. Live execution pending unsandboxed Docker/Postgres/Mailpit run. |
| **Cleanup 1:** Category delete confirmation copy | `apps/web/src/app/(app)/businessflow/categories/page.tsx:251` | ✓ VERIFIED | Copy reads `will be permanently deleted. Categories referenced by child categories or products cannot be deleted.`, matching `CategoriesService.delete` (`categories.service.ts:253-321`, hard delete + `409 CONFLICT` if child categories or non-deleted products exist). |
| **Cleanup 2:** `ProductFormDialog` uncheck `hasVariants` | `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx:206-209` | ✓ VERIFIED | `handleToggleHasVariants(false)` calls `form.setValue('variants', [])` and `form.clearErrors('variants')`. |
| **Cleanup 3:** `ReceivePoDialog` refetch reset guard | `apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx:51-65` | ✓ VERIFIED | `wasOpenRef` guards the reset `useEffect` so background refetches while open cannot reset entered quantities or rotate `idempotencyKey`. |
| **Cleanup 4:** `DeleteVariantDialog` controlled `SelectInput` | `apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx:365-372` | ✓ VERIFIED | Passes controlled string `value={replacementId}` (initialized to `''`). `pnpm --filter @workspace/web test` now emits **zero** React controlled/uncontrolled warnings in stderr. |
| **Cleanup 5:** `API.md` §8.2 `Idempotency-Key` format | `docs/02-architecture/API.md:405` | ✓ VERIFIED | Updated to `(1–128 ASCII chars matching [A-Za-z0-9._-]+; UUID recommended)`, matching `IdempotencyKeySchema` in `packages/shared/src/businessflow/orders.schema.ts:11-16`. |

---

## Commands Executed & Empirical Results

| Command | Exit Code | Result |
|---|---|---|
| `git log -5 --oneline` | `0` | HEAD is `b3b5c2c fix(phase-2): close warehouses tab bug and minor warnings`. |
| `git diff -- apps/web/tsconfig.json` | `0` | Empty (not modified). |
| `pnpm -r typecheck` | `0` | `4/4` workspace packages passed (`packages/shared`, `packages/ui`, `apps/api`, `apps/web`). |
| `pnpm -r lint` | `0` | `4/4` workspace packages passed (`eslint src` clean across all packages). |
| `pnpm --filter @workspace/shared test` | `0` | `3/3` test files, `15/15` tests passed (`rbac.test.ts` 4, `schemas.test.ts` 5, `businessflow-contracts.test.ts` 6). |
| `pnpm --filter @workspace/ui test` | `0` | `1/1` test file, `10/10` tests passed (`components.test.tsx`). |
| `pnpm --filter @workspace/web test` | `0` | `3/3` test files, `15/15` tests passed (`auth-client.test.tsx` 5, `businessflow-pages.test.tsx` 5, `core-shell.test.tsx` 5). Zero React controlled/uncontrolled warnings in stderr. |
| Anti-pattern scan (`Select-String` across the 5 edited UI files) | `0` | Zero matches for `TODO`, `FIXME`, `XXX`, `HACK`, `coming soon`, `console.log`, `parseFloat`, `not implemented`. |
| `pnpm -r build` | `1` | `packages/shared` (`tsc`) and `apps/api` (`nest build`) succeeded (`Done`). `apps/web` (`next build`) compiled in `14.0s`, passed linting/type checks (Next.js ESLint plugin notice only), then failed in `Collecting page data` with `[Error: Invariant: no direct app page entry found for /_not-found]` (`apps/web/.next/server/app-paths-manifest.json` had only 2 entries despite all 24 `page.js` files including `_not-found/page.js` existing under `apps/web/.next/server/app/`). |
| `Remove-Item -Recurse -Force apps/web/.next` + `pnpm --filter @workspace/web build` | `1` | Offline sandbox DNS failure: `getaddrinfo ENOTFOUND fonts.googleapis.com` (`next/font` error fetching `Inter` in `src\app\layout.tsx`). |
| `pnpm --filter @workspace/api test` | `1` | Sandbox startup failure before DB connection: `ERR_SWC_NATIVE_CACHE` (`Access is denied` on `C:\Users\dell\AppData\Local\swc\...`, `C:\Users\dell\.swc-cache`, and `C:\ProgramData\swc-native-...`). |
| `Test-NetConnection -ComputerName 127.0.0.1 -Port 5433 -InformationLevel Quiet` | `0` (`False`) | Sandbox cannot reach PostgreSQL on `127.0.0.1:5433` (`WARNING: TCP connect to (127.0.0.1 : 5433) failed`). |
| `Test-NetConnection -ComputerName 127.0.0.1 -Port 5432 -InformationLevel Quiet` | `0` (`False`) | Sandbox cannot reach PostgreSQL on `127.0.0.1:5432`. |
| `Test-NetConnection -ComputerName 127.0.0.1 -Port 8025 -InformationLevel Quiet` | `0` (`False`) | Sandbox cannot reach Mailpit HTTP on `127.0.0.1:8025`. |
| `Test-NetConnection -ComputerName 127.0.0.1 -Port 1025 -InformationLevel Quiet` | `0` (`False`) | Sandbox cannot reach Mailpit SMTP on `127.0.0.1:1025`. |
| `docker ps` | `1` | `Access is denied` reading `C:\Users\dell\.docker\config.json` and `npipe:////./pipe/docker_engine`. |
| `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts --timeout=180000` | Not run | Blocked by sandbox: Docker/PostgreSQL (`5433`/`5432`)/Mailpit (`1025`/`8025`) unreachable, offline `fonts.googleapis.com`, and `playwright.config.ts` launches `next dev` with `NEXT_DIST_DIR=.next-e2e` (which mutates `apps/web/tsconfig.json`). |

---

## Must-Haves

### Truths

| # | Truth | Status | Evidence |
|---|---|---|---|
| T1 | `PERMISSION_CATALOG` includes `purchases.order.cancel` (granted to Owner, Admin, Manager; excluded from Purchase Staff), and `Sales Staff` includes `inventory.warehouse.view` | ✓ VERIFIED | Regression-checked: `@workspace/shared` `rbac.test.ts` passed (`4/4`). |
| T2 | Monetary fields use `NUMERIC(12, 2)` strings and exact `bigint` minor-unit math with zero JS float drift | ✓ VERIFIED | Regression-checked: `businessflow-contracts.test.ts` (`6/6`) and `businessflow-pages.test.tsx` (`19.99 * 3 - 5.00 + 2.48 = 57.45`) passed. |
| T3 | BusinessFlow Zod schemas validate integer stock, signed non-zero adjustments, distinct transfer warehouses, no duplicate PO receive items, single active default variant rules, required SO `warehouseId`, and `IdempotencyKeySchema` | ✓ VERIFIED | Regression-checked: `businessflow-contracts.test.ts` passed (`6/6`); `IdempotencyKeySchema` confirmed at `orders.schema.ts:11-16`. |
| T4 | `Sidebar` supports `collapsible`/`defaultOpen` groups with `aria-expanded` and active-path auto-expand; `DatePicker` and `Textarea` forward refs with design tokens and `hasError`/`aria-invalid` | ✓ VERIFIED | Regression-checked: `@workspace/ui` tests passed (`10/10`). |
| T5 | 15-table Phase 2 Drizzle schema, composite `(company_id, id)` FKs, partial unique indexes, CHECK constraints, inline `ENABLE`+`FORCE RLS`, `REVOKE UPDATE, DELETE` on `stock_movements` & `idempotency_keys` from `app_runtime`, and `resetTestDb()` sync | ? UNCERTAIN | Statically verified in initial run; `apps/api/src/test/integration/businessflow-rls.spec.ts` confirmed present (13 API spec files listed). Live `app_runtime` execution blocked in-sandbox (`ERR_SWC_NATIVE_CACHE` + ports `5433`/`5432` unreachable). |
| T6 | Shared `@Global() IdempotencyModule` serializes duplicate keys with `pg_advisory_xact_lock`, hashes canonical JSON via SHA-256, replays matching payloads, and throws `409 DUPLICATE_IDEMPOTENCY_KEY` on mismatch | ? UNCERTAIN | Wiring verified in `apps/api/src/app.module.ts` and `apps/api` `nest build` exited `0`; live PG test blocked in-sandbox. |
| T7 | `WarehousesModule` & `InventoryModule` enforce unique codes, delete reference guards, audit logs, append-only signed `stock_movements`, non-negative availability, and sorted `(warehouseId, productVariantId)` `FOR UPDATE` locking | ? UNCERTAIN | `apps/api` `nest build` exited `0`; live PG concurrency test (`inventory-concurrency.spec.ts`) blocked in-sandbox. |
| T8 | `CatalogModule` enforces case-insensitive unique category names, cycle checks, batched variant loading, internal simple default sync, and `FOR UPDATE` atomic default-variant replacement | ? UNCERTAIN | `CategoriesService.delete` confirmed hard-delete + `409` reference checks (`categories.service.ts:253-321`); `nest build` exited `0`; live PG test (`catalog-default-variant.spec.ts`) blocked in-sandbox. |
| T9 | `PartnersModule` provides paginated, searchable, tenant-scoped Customers & Suppliers CRUD with soft-delete and audit logging | ? UNCERTAIN | `nest build` exited `0`; live PG test (`partners.spec.ts`) blocked in-sandbox. |
| T10 | `PurchaseOrdersModule` computes exact `bigint` totals, preserves snapshots, locks edits to `DRAFT`, resolves `warehouseId ?? defaultWarehouseId`, prevents over-receiving, honors `Idempotency-Key`, and enforces `purchases.order.cancel` | ? UNCERTAIN | `nest build` exited `0`; live PG test (`purchase-orders.spec.ts`) blocked in-sandbox. |
| T11 | `SalesOrdersModule` requires `warehouseId`, computes exact `bigint` totals & snapshots, locks edits to `DRAFT`, reserves stock atomically with `Idempotency-Key`, releases reservations on cancelling `CONFIRMED`, and returns tenant-scoped `[]` from `GET /:id/deliveries` | ? UNCERTAIN | `nest build` exited `0`; live PG test (`sales-orders.spec.ts`) blocked in-sandbox. |
| T12 | `BusinessFlowModule` + `IdempotencyModule` wired into `AppModule` without circular deps; Supertest isolation/RBAC/concurrency suites exist and pass | ? UNCERTAIN | Verified acyclic imports in `app.module.ts` & `businessflow.module.ts`; `nest build` exited `0`; all 13 spec files present. Live Supertest execution blocked in-sandbox. |
| T13 | `api-client.ts` emits `Idempotency-Key`, `businessflow-api.ts` centralizes all Phase 2 calls, and `navigation.ts` enables 8 BusinessFlow routes under collapsible sidebar with detail breadcrumbs | ✓ VERIFIED | Regression-checked: `core-shell.test.tsx` passed (`5/5`). |
| T14 | All 8 BusinessFlow web pages + 3 detail views function cleanly across tabs, forms, RBAC gating, exact decimal previews, and stable `Idempotency-Key` retries | ✓ VERIFIED | **Fixed since initial verification.** `apps/web/src/app/(app)/businessflow/inventory/page.tsx:354-367` now sets `userPickedTabRef.current = true` on `Warehouses` tab click. Direct regression test in `businessflow-pages.test.tsx:480-489` passes (`5/5`), plus all 4 UI warning cleanups verified. |
| T15 | Web RTL tests, `shared`/`ui`/`web` Vitest suites, `typecheck`, `lint`, `build`, and `docs/02-architecture/API.md` §5/§8.2 alignment pass | ? UNCERTAIN | `shared` (`15/15`), `ui` (`10/10`), `web` (`15/15`), `typecheck` (`4/4`), `lint` (`4/4`), `shared` build, `api` build, and `API.md` §8.2 alignment all passed. `@workspace/web` `next build` exited `1` (`Invariant: no direct app page entry found for /_not-found` on stale `.next`, then `ENOTFOUND fonts.googleapis.com` on clean `.next` offline) — needs unsandboxed clean build. |
| T16 | Live PostgreSQL API test suite (`pnpm --filter @workspace/api test`, 13 specs) and Playwright Phase 2 E2E (`tests/e2e/phase2/businessflow.spec.ts`) pass | ? UNCERTAIN | Blocked by sandbox (`ERR_SWC_NATIVE_CACHE`, ports `5433`/`5432`/`8025`/`1025` unreachable, Docker denied, offline fonts). |

---

### Artifacts (Re-Verified Delta)

| Path | Exists | Substantive | Wired | Notes |
|---|---|---|---|---|
| `apps/web/src/app/(app)/businessflow/inventory/page.tsx` | ✓ | ✓ | ✓ | `userPickedTabRef.current = true` added on `Warehouses` tab click (lines 354–367). |
| `apps/web/src/app/(app)/businessflow/categories/page.tsx` | ✓ | ✓ | ✓ | Delete dialog copy matches `CategoriesService.delete` (line 251). |
| `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx` | ✓ | ✓ | ✓ | Unchecking `hasVariants` clears `variants` & errors (lines 206–209). |
| `apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx` | ✓ | ✓ | ✓ | `DeleteVariantDialog` uses controlled `value={replacementId}` (line 365). |
| `apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx` | ✓ | ✓ | ✓ | `wasOpenRef` guards reset `useEffect` (lines 51–65). |
| `apps/web/src/test/businessflow-pages.test.tsx` | ✓ | ✓ | ✓ | Direct `Warehouses` tab regression test passing (`5/5`). |
| `tests/e2e/phase2/businessflow.spec.ts` | ✓ | ✓ | ? | Checks `Warehouses` tab (`aria-selected="true"`, `Main Warehouse`, `East Hub`); execution pending unsandboxed run. |
| `docs/02-architecture/API.md` | ✓ | ✓ | ✓ | §8.2 `Idempotency-Key` matches `IdempotencyKeySchema` (line 405). |

---

## Anti-Patterns & Residual Notes

- **Blockers:** None found in source code.
- **Residual Info — `SelectInput` in two other dialogs:** `VariantFormDialog` (`apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx:245`) and `ReceivePoDialog` (`apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx:153`) still pass `value={... || undefined}` (only `DeleteVariantDialog` line 365 was changed per `15-PLAN.md`). If `defaultWarehouseId` is null or `replacementDefaultVariantId` starts empty, selecting an option could trigger React's controlled/uncontrolled warning at runtime. `@workspace/web test` currently emits zero warnings.
- **Residual Info — `ReceivePoDialog` effect deps:** `receivableItems` remains in the `useEffect` dependency array at line 65, but `if (open && !wasOpenRef.current)` prevents it from resetting state while the dialog remains open.
- **Residual Info — `apps/web/next-env.d.ts`:** Running `next build` updated line 3 from `./.next-e2e/types/routes.d.ts` to `./.next/types/routes.d.ts`. `apps/web/tsconfig.json` was untouched.

---

## Unsandboxed / Human Verification Needed

### 1. Clean Workspace Production Build (`pnpm -r build`)
**Test:** Remove `apps/web/.next` and run `pnpm -r build` in an environment with internet access (for `next/font/google` `Inter`).
**Expected:** All 3 builds (`packages/shared`, `apps/api`, `apps/web`) exit `0` with all 24 Next.js app routes collected (confirming the stale `.next` `/_not-found` manifest error does not reproduce on a clean build).
**Why human/unsandboxed:** Offline sandbox blocks `fonts.googleapis.com` (`ENOTFOUND`).

### 2. Full Live PostgreSQL API Test Suite (`@workspace/api`)
**Test:** Ensure PostgreSQL is running on the configured port (e.g., `docker compose up -d postgres`) and run `pnpm --filter @workspace/api test` outside the sandbox.
**Expected:** All 13 spec files pass (including `businessflow-rls.spec.ts`, `inventory-concurrency.spec.ts`, `catalog-default-variant.spec.ts`, `partners.spec.ts`, `purchase-orders.spec.ts`, `sales-orders.spec.ts`, `businessflow-isolation.spec.ts`, and `businessflow-concurrency.spec.ts`).
**Why human/unsandboxed:** Sandbox denies SWC cache (`ERR_SWC_NATIVE_CACHE`), Docker pipe, and ports `5433`/`5432`.

### 3. Playwright Phase 2 & Phase 1 E2E Suites
**Test:** With Docker Compose PostgreSQL and Mailpit running, run `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts --timeout=180000` and `pnpm exec playwright test tests/e2e/phase1/core-platform.spec.ts`.
**Expected:** Both suites exit `0`, including clicking the `Warehouses` tab directly and verifying `Main Warehouse` and `East Hub` remain visible.
**Why human/unsandboxed:** Sandbox blocks Docker, PostgreSQL, Mailpit, and online font fetches.

### 4. Visual Review (Light & Dark Modes)
**Test:** Inspect `/businessflow/products/[id]`, `/businessflow/inventory`, `/businessflow/transfers`, `/businessflow/purchase-orders/[id]`, and `/businessflow/sales-orders/[id]` in light and dark themes across desktop and mobile viewports.
**Expected:** Collapsible BusinessFlow sidebar auto-expands, tables avoid overflow clipping, and design tokens/badges match `DESIGN.md`.
**Why human:** Visual polish requires browser inspection.

---

## Verdict

**Status: `human_needed`** (`6/16` empirically verified in-sandbox; **0 code defects remaining**; `10/16` awaiting unsandboxed execution).

All Plan 2.15 code fixes — including the `Warehouses` tab snap-back defect in `inventory/page.tsx`, its RTL & E2E regression tests, and all 5 minor UI/doc warning cleanups — are confirmed in the codebase and verified by green `typecheck` (`4/4`), `lint` (`4/4`), `@workspace/shared test` (`15/15`), `@workspace/ui test` (`10/10`), and `@workspace/web test` (`15/15`, zero React warnings). Phase 2 cannot be marked `passed` until a clean `pnpm -r build`, all 13 `@workspace/api` live PostgreSQL spec files, and Playwright Phase 2/1 E2E are empirically executed and confirmed green outside this sandbox.
