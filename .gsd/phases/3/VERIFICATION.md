---
phase: 3
verified: 2026-12-23T17:10:00Z
status: gaps_found
score: 8/12 must-haves verified
is_re_verification: false
gaps:
  - truth: "RBAC permits authorized company viewer roles (Accountant, Warehouse Staff) to view deliveries while restricting Driver role strictly to own assigned deliveries"
    status: failed
    reason: "isRestrictedToOwnDriver() checks !actorPermissions.includes('routepulse.delivery.assign'), which falsely treats Accountant and Warehouse Staff (who hold routepulse.delivery.view without update_status or assign) as Drivers — returning [] on list and 403 PERMISSION_DENIED on getById"
    artifacts:
      - path: "apps/api/src/modules/routepulse/deliveries/deliveries.service.ts"
        issue: "Line 77-79: isRestrictedToOwnDriver() omits check for routepulse.delivery.update_status"
      - path: "apps/api/src/test/security/routepulse-isolation.spec.ts"
        issue: "No regression test verifying accountant and warehouse_staff can read company deliveries while remaining blocked from mutations"
    missing:
      - "Update isRestrictedToOwnDriver() to actorPermissions.includes('routepulse.delivery.update_status') && !actorPermissions.includes('routepulse.delivery.assign')"
      - "Add warehouse_staff and accountant delivery read/mutation-deny tests in routepulse-isolation.spec.ts"
  - truth: "Live DB RLS, composite FK, partial unique index, and processed_events tests pass against app_runtime"
    status: partial
    reason: "Static SQL/schema verification passed, but live pnpm --filter @workspace/api test execution is blocked inside this sandbox by ERR_SWC_NATIVE_CACHE (os error 5) and lack of live PostgreSQL"
    artifacts:
      - path: "apps/api/src/test/integration/routepulse-rls.spec.ts"
        issue: "Cannot execute in sandbox due to SWC cache Access Denied and no live PG"
    missing:
      - "Run pnpm db:migrate:test and pnpm --filter @workspace/api test outside the sandbox against live PostgreSQL 16"
  - truth: "Live RoutePulse API integration, fleet CRUD, outbox sync, driver RBAC, cross-company isolation, and concurrent IN_TRANSIT race suites pass"
    status: partial
    reason: "All 4 spec files exist and cover required assertions, but live Vitest execution is blocked inside this sandbox by ERR_SWC_NATIVE_CACHE (os error 5)"
    artifacts:
      - path: "apps/api/src/test/integration/routepulse-deliveries.spec.ts"
        issue: "Blocked in sandbox (ERR_SWC_NATIVE_CACHE)"
      - path: "apps/api/src/test/integration/routepulse-fleet.spec.ts"
        issue: "Blocked in sandbox (ERR_SWC_NATIVE_CACHE)"
      - path: "apps/api/src/test/security/routepulse-isolation.spec.ts"
        issue: "Blocked in sandbox (ERR_SWC_NATIVE_CACHE)"
    missing:
      - "Run pnpm --filter @workspace/api test outside the sandbox"
  - truth: "Playwright Phase 3 E2E journey passes end-to-end against live app stack"
    status: partial
    reason: "Test parses cleanly via playwright --list (1 test), but live execution requires Docker Compose (PG16, MinIO, Mailpit) plus running API & Web servers outside the sandbox"
    artifacts:
      - path: "tests/e2e/phase3/routepulse.spec.ts"
        issue: "Not executed live in sandbox; also completes POD without exercising live browser MinIO PUT upload"
    missing:
      - "Run pnpm exec playwright test tests/e2e/phase3/routepulse.spec.ts outside the sandbox"
      - "Verify live browser presigned PUT upload to MinIO succeeds without CORS errors"
---

# Phase 3 Verification Report — RoutePulse & Sales-to-Delivery Integration

**Commit inspected:** `c5d637d feat(phase-3): complete RoutePulse and Sales-to-Delivery integration` (69 files changed; workspace clean)  
**Verification method:** Independent codebase inspection + real command execution inside sandbox (no reliance on `*-SUMMARY.md` claims). No application source files were modified; no `git commit` was attempted.

---

## Commands Executed (Empirical Evidence)

| Command | Exit | Result |
|---|---:|---|
| `pnpm typecheck` | `0` | `packages/shared`, `packages/ui`, `apps/web`, `apps/api` — all `tsc --noEmit` Done |
| `pnpm lint` | `0` | `packages/shared`, `packages/ui`, `apps/web`, `apps/api` — all `eslint src` Done |
| `pnpm --filter @workspace/shared test` | `0` | `Test Files 4 passed (4)`, `Tests 22 passed (22)` (incl. `routepulse-contracts.test.ts`: 7 tests) |
| `pnpm --filter @workspace/ui test` | `0` | `Test Files 1 passed (1)`, `Tests 10 passed (10)` |
| `pnpm --filter @workspace/web test` | `0` | `Test Files 4 passed (4)`, `Tests 22 passed (22)` (incl. `routepulse-pages.test.tsx`: 7 tests) |
| `pnpm --filter @workspace/api build` | `0` | `nest build` completed cleanly |
| `pnpm --filter @workspace/web build` | `0` | `next build` completed cleanly — `Generating static pages (25/25)`, incl. `/routepulse/deliveries`, `/routepulse/deliveries/[id]`, `/routepulse/fleet` *(note: sandbox did NOT block `next build`)* |
| `pnpm exec playwright test --list tests/e2e/phase3/routepulse.spec.ts` | `0` | `Total: 1 test in 1 file` |
| `pnpm --filter @workspace/api test` | `1` | **Blocked in sandbox** — `ERR_SWC_NATIVE_CACHE`: `Access is denied. (os error 5)` on `C:\Users\dell\AppData\Local\swc\...`, `C:\Users\dell\.swc-cache`, and `C:\ProgramData\swc-native-...` (plus no live PG) |
| `pnpm test:e2e` | N/A | **Not executed** — requires live Docker Compose (PG16, MinIO, Mailpit) + API/Web servers outside sandbox |

---

## Must-Haves

### Truths

| # | Must-Have | Status | Evidence |
|---:|---|---|---|
| 1 | RoutePulse enums & Zod contracts exported from `@workspace/shared`; MIME allowlist (`image/png`, `image/jpeg`, `image/webp`, `application/pdf`) & `<= 10 MB`; no `companyId` in request bodies | ✓ VERIFIED | Verified in [enums.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/packages/shared/src/common/enums.ts), [fleet.schema.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/packages/shared/src/routepulse/fleet.schema.ts), [deliveries.schema.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/packages/shared/src/routepulse/deliveries.schema.ts), [index.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/packages/shared/src/index.ts). `pnpm --filter @workspace/shared test` passed `22/22` tests (`routepulse-contracts.test.ts`: 7 tests). |
| 2 | Migrations `0004`/`0005`: 9 tenant tables have `ENABLE` + `FORCE ROW LEVEL SECURITY`, composite FKs, partial unique indexes for `IN_TRANSIT` driver/vehicle & active license/reg, append-only `processed_events` with `UNIQUE(company_id, event_id, consumer_name)`, `resetTestDb()` sync | ◐ PARTIAL | Static SQL/schema verified in [0004_routepulse_files_schema.sql](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/drizzle/0004_routepulse_files_schema.sql), [0005_routepulse_rls_grants.sql](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/drizzle/0005_routepulse_rls_grants.sql), [_journal.json](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/drizzle/meta/_journal.json), [files.schema.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/infrastructure/database/schema/files.schema.ts), [routepulse.schema.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/infrastructure/database/schema/routepulse.schema.ts), [businessflow-orders.schema.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts#L169), [test-db.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/test/helpers/test-db.ts#L56-L70). Live `app_runtime` execution (`routepulse-rls.spec.ts`) blocked in sandbox (`ERR_SWC_NATIVE_CACHE`). |
| 3 | `StorageService` (S3/MinIO) & `FilesService` tenant-scoped object keys (`companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}`), MIME/size validation, sanitized display filename | ✓ VERIFIED | `@aws-sdk/client-s3` & `@aws-sdk/s3-request-presigner` installed in [package.json](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/package.json#L18-L19); 6 S3 env vars with safe defaults in [env.config.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/common/config/env.config.ts#L41-L49); implemented in [storage.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/infrastructure/storage/storage.service.ts) and [files.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/files/files.service.ts#L78-L80). `nest build` exit `0`. |
| 4 | Decoupled `OutboxWorker` dispatches `routepulse.delivery.*` events to `pg-boss` queue `routepulse.events` via handler registry | ✓ VERIFIED | [outbox.worker.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/infrastructure/outbox/outbox.worker.ts#L10-L185): `DOMAIN_OUTBOX_QUEUE = 'routepulse.events'`, `registerDomainEventHandler()`, `isDomainEvent()`, `singletonKey: event.id`, `retryLimit: 5`, `retryBackoff: true`. |
| 5 | `SalesFulfillmentService` sole cross-module interface + `InventoryService.deductReservedStockInTx` (`SALE`) / `returnStockInTx` (`SALE_RETURN`) + idempotent `processed_events` consumer | ✓ VERIFIED | [inventory.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/businessflow/inventory/inventory.service.ts#L280-L370) acquires sorted-UUID `FOR UPDATE` locks and inserts matching `stock_movements`. [sales-fulfillment.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts#L92-L330) registers `businessflow.sales_fulfillment` on `OutboxWorker`, enforces `onConflictDoNothing` on `processed_events`, and syncs `CONFIRMED → PROCESSING → PARTIALLY_DELIVERED → DELIVERED` without regressing status. |
| 6 | RoutePulse Fleet module (`/api/v1/routepulse/drivers` & `/vehicles`): RBAC, soft deactivation, `IN_TRANSIT` guard, PG `23505 -> 409`, membership validation, audit logs | ✓ VERIFIED | [drivers.controller.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/fleet/drivers.controller.ts), [drivers.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/fleet/drivers.service.ts), [vehicles.controller.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/fleet/vehicles.controller.ts), [vehicles.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/fleet/vehicles.service.ts). |
| 7 | Deliveries lifecycle: multi-delivery allocation, cross-SO item rejection, optional `Idempotency-Key`, conflict-checked `assign`/`start` (`23505 -> 409 CONFLICTING_ASSIGNMENT`), `dispatchedAt` double-deduction guard, POD + `delivered.v1`, fail w/o auto-restock, explicit `POST /:id/return`, `GET /businessflow/sales-orders/:id/deliveries` wired | ✓ VERIFIED | [deliveries.controller.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts), [deliveries.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/deliveries/deliveries.service.ts) (`if (!delivery.dispatchedAt)` at line 1299; `registerDeliveryReader` in `onModuleInit`; `IdempotencyService.execute` at line 743), [sales-orders.controller.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/businessflow/orders/sales-orders.controller.ts#L117-L125), [sales-orders.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/businessflow/orders/sales-orders.service.ts#L696-L717), [app.module.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/app.module.ts). |
| 8 | RBAC enforcement: Driver restricted to own assigned deliveries AND authorized company viewer roles (`Accountant`, `Warehouse Staff`) can view deliveries | ✗ FAILED | Driver IS properly restricted on all 7 methods (`lines 591, 717, 1165, 1426, 1622, 1916, 1960`) and blocked from manager endpoints. **HOWEVER**, `isRestrictedToOwnDriver()` ([deliveries.service.ts:77-79](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/deliveries/deliveries.service.ts#L77-L79)) checks `!actorPermissions.includes('routepulse.delivery.assign')`. In [system-roles.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/packages/shared/src/rbac/system-roles.ts#L89-L170), both `accountant` and `warehouse_staff` hold `routepulse.delivery.view` without `update_status` or `assign`, so they are falsely treated as Drivers — `GET /deliveries` returns `[]` and `GET /deliveries/:id` returns `403 PERMISSION_DENIED`. |
| 9 | Web RoutePulse client, enabled nav, Sales Order linked deliveries, `/routepulse/fleet` RBAC tabs, `/routepulse/deliveries` (`Idempotency-Key` + `?salesOrderId=`), `/routepulse/deliveries/[id]` gated lifecycle dialogs & POD upload | ✓ VERIFIED | [routepulse-api.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/lib/routepulse-api.ts), [navigation.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/modules/core/navigation.ts#L121-L143), [sales-orders/[id]/page.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx#L276-L353), [fleet/page.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/app/(app)/routepulse/fleet/page.tsx), [deliveries/page.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/app/(app)/routepulse/deliveries/page.tsx), [deliveries/[id]/page.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/app/(app)/routepulse/deliveries/[id]/page.tsx), [create-delivery-dialog.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/modules/routepulse/deliveries/create-delivery-dialog.tsx), [delivery-action-dialogs.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx). `@workspace/web test` passed `22/22`; `next build` exit `0` (`25/25` pages). |
| 10 | Docs sync (`API.md` & `SETUP.md`) | ✓ VERIFIED | [API.md](file:///c:/Users/dell/Desktop/Learning/saas%20project/docs/02-architecture/API.md#L320-L343) documents all 12 delivery endpoints incl. `/return`, `/attachments/presign`, `/proof-of-delivery`, and optional `Idempotency-Key`; [SETUP.md](file:///c:/Users/dell/Desktop/Learning/saas%20project/docs/04-development/SETUP.md#L168-L176) documents `S3_REGION` and `S3_FORCE_PATH_STYLE`. |
| 11 | Live API suites (`@workspace/api test`: RLS, fleet, deliveries, isolation, driver RBAC, concurrency) | ◐ PARTIAL | 4 substantive suites exist (18 tests total, 2,906 LOC): `routepulse-rls.spec.ts`, `routepulse-fleet.spec.ts`, `routepulse-deliveries.spec.ts`, `routepulse-isolation.spec.ts`. Execution blocked in sandbox (`ERR_SWC_NATIVE_CACHE`, exit `1`). |
| 12 | Live Playwright Phase 3 E2E (`tests/e2e/phase3/routepulse.spec.ts`) | ◐ PARTIAL | [routepulse.spec.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/tests/e2e/phase3/routepulse.spec.ts) (258 LOC) lists cleanly (`Total: 1 test in 1 file`). Live execution pending outside sandbox against Docker Compose (PG16, MinIO, Mailpit) + API/Web servers. |

---

### Artifacts (3-Level Check)

| Path | Exists | Substantive | Wired |
|---|:-:|:-:|:-:|
| `packages/shared/src/routepulse/fleet.schema.ts` | ✓ | ✓ | ✓ |
| `packages/shared/src/routepulse/deliveries.schema.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/infrastructure/database/schema/files.schema.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/infrastructure/database/schema/routepulse.schema.ts` | ✓ | ✓ | ✓ |
| `apps/api/drizzle/0004_routepulse_files_schema.sql` | ✓ | ✓ | ✓ |
| `apps/api/drizzle/0005_routepulse_rls_grants.sql` | ✓ | ✓ | ✓ |
| `apps/api/src/infrastructure/storage/storage.service.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/modules/files/files.service.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/infrastructure/outbox/outbox.worker.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/modules/routepulse/fleet/{drivers,vehicles}.{controller,service}.ts` | ✓ | ✓ | ✓ |
| `apps/api/src/modules/routepulse/deliveries/deliveries.{controller,service}.ts` | ✓ | ✓ (Bug #1 RBAC logic) | ✓ |
| `apps/api/src/modules/routepulse/routepulse.module.ts` | ✓ | ✓ | ✓ (`AppModule`) |
| `apps/web/src/lib/routepulse-api.ts` | ✓ | ✓ | ✓ |
| `apps/web/src/app/(app)/routepulse/fleet/page.tsx` | ✓ | ✓ | ✓ |
| `apps/web/src/app/(app)/routepulse/deliveries/page.tsx` | ✓ | ✓ | ✓ |
| `apps/web/src/app/(app)/routepulse/deliveries/[id]/page.tsx` | ✓ | ✓ | ✓ |
| `apps/web/src/modules/routepulse/deliveries/create-delivery-dialog.tsx` | ✓ | ✓ | ✓ |
| `apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx` | ✓ | ✓ (Warning #2) | ✓ |
| `apps/api/src/test/integration/routepulse-{rls,fleet,deliveries}.spec.ts` | ✓ | ✓ | ◐ (runtime blocked) |
| `apps/api/src/test/security/routepulse-isolation.spec.ts` | ✓ | ✓ | ◐ (runtime blocked) |
| `apps/web/src/test/routepulse-pages.test.tsx` | ✓ | ✓ | ✓ (`7/7` passed) |
| `tests/e2e/phase3/routepulse.spec.ts` | ✓ | ✓ | ◐ (live run pending) |

### Key Links

| From | To | Via | Status |
|---|---|---|---|
| `AppModule` | `StorageModule`, `FilesModule`, `RoutePulseModule` | `@Module({ imports })` | ✓ WIRED |
| `DeliveriesService.onModuleInit` | `SalesOrdersService.registerDeliveryReader` | `listBySalesOrder()` callback | ✓ WIRED |
| `DeliveriesService` | `SalesFulfillmentService` | `getOrderForDelivery`, `deductReservedStockOnDispatch`, `returnStockFromFailedDelivery` | ✓ WIRED |
| `SalesFulfillmentService.onModuleInit` | `OutboxWorker.registerDomainEventHandler` | `routepulse.events` (`businessflow.sales_fulfillment`) | ✓ WIRED |
| `DeliveriesService` | `FilesService` / `StorageService` | `createPresignedDeliveryProofUpload`, `getAuthorizedFile`, `attachDownloadUrls` | ✓ WIRED |
| `sales-orders/[id]/page.tsx` | RoutePulse Deliveries | `listDeliveries({ salesOrderId })` + `Link` to `/routepulse/deliveries?salesOrderId=...` | ✓ WIRED *(note below)* |
| `CompleteDeliveryDialog` | MinIO + API | `presignDeliveryAttachment` → `uploadFileToPresignedUrl` → `attachDeliveryEvidence` → `completeDelivery` | ✓ WIRED |

---

## Anti-Patterns & Findings

- 🛑 **Blocker (Bug #1 — Over-restrictive Viewer RBAC):** `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts:77-79` — `isRestrictedToOwnDriver()` returns `!actorPermissions.includes('routepulse.delivery.assign')`, falsely locking `accountant` and `warehouse_staff` (both hold `routepulse.delivery.view` without `update_status`/`assign`) out of viewing company deliveries (`[]` on list, `403` on detail). Fix in `12-PLAN.md`.
- ⚠️ **Warning (Unconditional `listWarehouses` call):** `apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx:711-715` — `ReturnDeliveryDialog` calls `GET /api/v1/businessflow/warehouses` without checking `permissions.includes('inventory.warehouse.view')`, triggering a `403` network error banner for `Delivery Manager` (gracefully falls back to `delivery.warehouseName`). Fix in `12-PLAN.md`.
- ℹ️ **Info (No TODO/FIXME/console.log/placeholder stubs):** `Select-String` scan across Phase 3 backend & web files found only benign UI input `placeholder=` props. No untrusted `req.body.companyId` usage found.
- ℹ️ **Info (`RETURNED` delivery re-allocation):** `NON_ALLOCATING_STATUSES` includes `'RETURNED'` while `returnStockInTx` credits `quantity_on_hand` (not `quantity_reserved`) per Plan 3.4. Creating a second delivery for the returned quantity will safely fail closed at `start()` with `409 INSUFFICIENT_STOCK` unless stock is re-reserved. Consider clarifying/addressing in Phase 4.
- ℹ️ **Info (`sales-orders/[id]/page.tsx` & `CreateDeliveryDialog`):** `sales-orders/[id]/page.tsx:71` calls `listDeliveries({ salesOrderId })` rather than `GET /api/v1/businessflow/sales-orders/:id/deliveries`, and `CreateDeliveryDialog` performs client-side N+1 `getDelivery` calls to calculate allocation hints (server re-validates under `FOR UPDATE`). Both are functional optimizations for Phase 4.
- ℹ️ **Info (`docker-compose.yml` MinIO CORS):** `minio-init` creates `businessflow-dev` bucket but does not explicitly configure CORS policy for browser `PUT` from `http://localhost:3000`; verify empirically during live run.

---

## Human / Outside-Sandbox Verification Needed

1. **Live API Test Gate:** Run `pnpm db:migrate:test` and `pnpm --filter @workspace/api test` outside the sandbox against PostgreSQL 16 (`app_runtime`) and confirm all Phase 1, 2, and 3 specs pass (including `routepulse-rls.spec.ts`, `routepulse-fleet.spec.ts`, `routepulse-deliveries.spec.ts`, `routepulse-isolation.spec.ts`).
2. **Live Playwright Phase 3 E2E:** Run `pnpm exec playwright test tests/e2e/phase3/routepulse.spec.ts` against running Docker Compose (`postgres`, `minio`, `mailpit`), API (`4100`), and Web (`3000`) servers and confirm SO transitions to `DELIVERED` via `pg-boss` outbox sync and Company B gets `404`.
3. **Live MinIO Browser POD Upload:** Manually upload a PNG/PDF file in `CompleteDeliveryDialog` in a real browser against local MinIO to verify CORS, presigned `PUT`, attachment persistence, and presigned `GET` download link.

---

## Verdict

**`fail` (`gaps_found`) — `8/12` must-haves verified.**  
Typecheck, lint, `shared` (`22/22`), `ui` (`10/10`), `web` (`22/22`), `api` build, `web` build (`25/25` pages), Playwright test parsing, and direct architecture/security inspection are strong across the board. However, Phase 3 cannot pass verification because:
1. Direct codebase inspection caught a real RBAC defect in `isRestrictedToOwnDriver()` (`deliveries.service.ts:77-79`) that blocks `accountant` and `warehouse_staff` from viewing company deliveries.
2. Live `pnpm --filter @workspace/api test` (`ERR_SWC_NATIVE_CACHE`) and Playwright Phase 3 E2E could not execute inside this sandbox.

Gap closure plan written to [12-PLAN.md](file:///c:/Users/dell/Desktop/Learning/saas%20project/.gsd/phases/3/12-PLAN.md).
