---
phase: 3
plan: 4
completed_at: 2026-12-22T16:56:00Z
---

# Summary: Plan 3.4 — BusinessFlow SalesFulfillmentService & Inventory Dispatch/Return Helpers

## Results
- 2/2 tasks implemented
- Typecheck (`tsc --noEmit`), build (`nest build`), and ESLint on modified files passed
- Integration test `sales-orders.spec.ts` could not run inside the sandbox (see Verification below) — needs host execution to confirm DB runtime behavior
- Git commits skipped because the sandbox blocks `.git/index.lock` with `Permission denied`

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Add `deductReservedStockInTx` and `returnStockInTx` to `InventoryService` | pending (sandbox blocks `.git/index.lock`) | ✅ |
| 2 | Create `SalesFulfillmentService`, wire idempotent `processed_events` outbox consumer, and export from `SalesOrdersModule` | pending (sandbox blocks `.git/index.lock`) | ✅ |

## Suggested Commit Messages
- Task 1: `feat(phase-3): add deductReservedStockInTx and returnStockInTx to InventoryService`
- Task 2: `feat(phase-3): add SalesFulfillmentService and idempotent delivery outbox consumer`
- Combined (if committing whole plan): `feat(phase-3): add SalesFulfillmentService and inventory dispatch/return helpers`

## Deviations Applied
- `[Rule 3 - Blocking]` Marked `outboxWorker` constructor parameter in `SalesFulfillmentService` with `@Optional()` (`@Optional() private readonly outboxWorker?: OutboxWorker`). `OutboxModule` is `@Global()` in `AppModule` so production always injects the real `OutboxWorker` singleton and registers the domain event handler in `onModuleInit()`, while isolated Nest testing modules like `src/test/integration/sales-orders.spec.ts` (which import `SalesOrdersModule` without `OutboxModule`) continue to compile without `UnknownDependenciesException`. If `outboxWorker` is absent during `onModuleInit()`, a warning is logged.
- `[Rule 3 - Blocking]` Left `apps/api/src/modules/businessflow/businessflow.module.ts` unchanged. It already imports and exports `SalesOrdersModule`, so exporting `SalesFulfillmentService` from `SalesOrdersModule` exposes it to all consumers of `BusinessFlowModule`; adding `SalesFulfillmentService` directly to `BusinessFlowModule.exports` without providing it there would fail NestJS boot with `UnknownExportException`.
- `[Convention Alignment]` `deductReservedStockInTx` and `returnStockInTx` forward `params.referenceType` into `stock_movements.reference_type`, matching the existing `receiveStockInTx`, `reserveStockInTx`, and `releaseReservedStockInTx` methods in `InventoryService`. `SalesFulfillmentService` passes `'DELIVERY'` and `'DELIVERY_RETURN'` respectively.

## Files Changed
- `apps/api/src/modules/businessflow/inventory/inventory.service.ts` — Added `deductReservedStockInTx` (sorted-UUID `FOR UPDATE` locks, validates `quantityReserved >= qty` and `quantityOnHand >= qty` else `409 INSUFFICIENT_STOCK`, decrements both `quantity_on_hand` and `quantity_reserved`, inserts immutable `SALE` movement with `quantity: -qty`) and `returnStockInTx` (seeds missing rows in sorted-UUID order, locks `FOR UPDATE`, increments `quantity_on_hand`, inserts immutable `SALE_RETURN` movement with `quantity: qty`). Both updates include `companyId` in the `WHERE` predicate.
- `apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts` — New cross-module application service implementing `OnModuleInit` with:
  - `getOrderForDelivery(tx, companyId, salesOrderId)` — locks SO `FOR UPDATE` scoped to `companyId`, enforces status in `['CONFIRMED', 'PROCESSING', 'PARTIALLY_DELIVERED']` (`409 INVALID_STATUS_TRANSITION` otherwise), loads customer snapshot (`id`, `name`, `phone`, `shippingAddress`, `billingAddress`) and `sales_order_items`.
  - `deductReservedStockOnDispatch(tx, input)` — delegates to `inventoryService.deductReservedStockInTx` with `referenceType: 'DELIVERY'`.
  - `returnStockFromFailedDelivery(tx, input)` — validates return warehouse belongs to `companyId` and is `ACTIVE`, delegates to `inventoryService.returnStockInTx` with `referenceType: 'DELIVERY_RETURN'`.
  - `applyDeliveryStatusEvent(jobPayload)` — validates non-null `companyId`, runs in `databaseService.runInTenantTransaction(companyId, ...)`, gates idempotency via `INSERT INTO processed_events ... ON CONFLICT (company_id, event_id, consumer_name) DO NOTHING RETURNING id`, transitions `CONFIRMED` → `PROCESSING` on `routepulse.delivery.created.v1`, transitions eligible SO (`CONFIRMED`/`PROCESSING`/`PARTIALLY_DELIVERED`) → `DELIVERED` (`allItemsDelivered`) or `PARTIALLY_DELIVERED` (`anyItemDelivered` when not already `PARTIALLY_DELIVERED`) on `routepulse.delivery.delivered.v1` with `audit_logs` entry (`sales_order.status_synced`, `userId: null`), and records `processed_events` without reverting SO on `failed.v1`, `returned.v1`, or `cancelled.v1`. Errors propagate so the transaction rolls back and `pg-boss` retries.
  - `onModuleInit()` — registers `businessflow.sales_fulfillment` on `OutboxWorker` for all 5 `routepulse.delivery.*` event types.
- `apps/api/src/modules/businessflow/orders/sales-orders.module.ts` — Added `SalesFulfillmentService` to `providers` and `exports`.
- `apps/api/src/modules/businessflow/businessflow.module.ts` — No edit required (already imports and exports `SalesOrdersModule`).

## Verification
- `pnpm --filter @workspace/api typecheck`: ✅ Passed (exit code 0, `tsc --noEmit`)
- `pnpm --filter @workspace/api build`: ✅ Passed (exit code 0, `nest build`)
- `pnpm --filter @workspace/api exec eslint src/modules/businessflow/inventory/inventory.service.ts src/modules/businessflow/orders/sales-fulfillment.service.ts src/modules/businessflow/orders/sales-orders.module.ts`: ✅ Passed (exit code 0, no warnings/errors)
- `pnpm --filter @workspace/api test src/test/integration/sales-orders.spec.ts`: ⚠️ Not executed in sandbox — sandboxed invocation failed on `@swc/core` native binding cache (`ERR_SWC_NATIVE_CACHE`: Access denied on `AppData\Local\swc`, `.swc-cache`, `ProgramData\swc-native-*`; custom scratch path exceeded Windows MAX_PATH). Unsandboxed permission prompt timed out after 60s without response. Run on host when convenient to verify zero regressions against PostgreSQL.

## Deferred / Notes
- Run `pnpm --filter @workspace/api test src/test/integration/sales-orders.spec.ts` on the host environment and commit the modified files listed above (alongside pending Plan 3.1–3.3 files).
- Future Plan 3.x tests should cover `SalesFulfillmentService` (`getOrderForDelivery`, `deductReservedStockOnDispatch`, `returnStockFromFailedDelivery`, idempotent replay of `processed_events`, partial/full delivery sync, rollback-on-failure, and cross-tenant rejection).
