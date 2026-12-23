---
phase: 3
plan: 6
completed_at: 2026-12-22T17:00:30Z
duration_minutes: 5
---

# Summary: RoutePulse Deliveries Module, POD Uploads & App Wiring

## Results
- 2/2 tasks completed
- API typecheck and production build passed (`exit 0`)
- Commits were skipped because `.git/index.lock` is blocked (`Permission denied`) in this sandbox; suggested commit messages and exact file list are provided below.

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implement Deliveries DTOs and `DeliveriesService` with full lifecycle, idempotency, conflict checks, resource-level driver restriction, POD uploads, and outbox events | pending (sandbox `.git/index.lock` blocked) | ✅ |
| 2 | Create `DeliveriesController`, `DeliveriesModule`, `RoutePulseModule`, wire into `AppModule`, and connect `SalesOrdersService.listDeliveries` via decoupled reader callback | pending (sandbox `.git/index.lock` blocked) | ✅ |

## Suggested Commits
1. `feat(phase-3): implement deliveries DTOs and DeliveriesService lifecycle`
   - `apps/api/src/modules/routepulse/deliveries/deliveries.dto.ts`
   - `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts`
2. `feat(phase-3): add DeliveriesController, RoutePulseModule, and wire AppModule & SalesOrders`
   - `apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts`
   - `apps/api/src/modules/routepulse/deliveries/deliveries.module.ts`
   - `apps/api/src/modules/routepulse/routepulse.module.ts`
   - `apps/api/src/app.module.ts`
   - `apps/api/src/modules/businessflow/orders/sales-orders.service.ts`

## Implementation Highlights
- **DTOs (`deliveries.dto.ts`)**: Wrapped `DeliveryQuerySchema`, `CreateDeliverySchema`, `UpdateDeliverySchema`, `AssignDeliverySchema`, `CompleteDeliverySchema`, `FailDeliverySchema`, `ReturnDeliverySchema`, `PresignDeliveryAttachmentSchema`, and `AttachDeliveryEvidenceSchema` via `createZodDto`.
- **Resource-level driver access (`DeliveriesService`)**: Callers without `routepulse.delivery.assign` are restricted in `list`, `getById`, `presignAttachment`, and `attachEvidence` to deliveries whose latest non-cancelled assignment's `driver.userId === actorUserId`, and in `start`, `complete`, and `fail` to deliveries whose active (`ASSIGNED`/`IN_TRANSIT`) assignment belongs to them (`403 PERMISSION_DENIED`). Cross-tenant or missing IDs always return `404 RESOURCE_NOT_FOUND` first.
- **Multi-delivery allocation & idempotency (`create`)**: Runs inside `runInTenantTransaction` + `idempotencyService.execute` (`endpoint: 'POST:/routepulse/deliveries'`, `statusCode: 201`), locks the sales order via `SalesFulfillmentService.getOrderForDelivery`, sums allocations across deliveries where `status NOT IN ('CANCELLED', 'RETURNED')`, rejects over-allocation with `422 VALIDATION_ERROR`, generates `DLV-YYYYMMDD-XXXXXX`, emits `routepulse.delivery.created.v1`, and records `delivery.created` audit log.
- **Conflict-checked assignments (`assign`, `start`)**:
  - `assign` locks delivery `FOR UPDATE`, permits `PENDING`/`ASSIGNED`/`FAILED`, locks and validates active non-deleted driver & vehicle in `companyId`, rejects any existing `IN_TRANSIT` assignment (`409 CONFLICTING_ASSIGNMENT`), cancels prior `ASSIGNED` assignments, inserts a new `ASSIGNED` row, clears `failureReason` when rescheduling from `FAILED`, emits `routepulse.delivery.assigned.v1`, and records `delivery.assigned`.
  - `start` locks delivery/assignment/driver/vehicle, checks conflicts and maps PG `23505` on `delivery_assignments_active_driver_uq` / `delivery_assignments_active_vehicle_uq` to `409 CONFLICTING_ASSIGNMENT`, sets driver `availabilityStatus = 'ON_DELIVERY'`, calls `SalesFulfillmentService.deductReservedStockOnDispatch` only when `delivery.dispatchedAt` is null (preventing double-deduction on rescheduled `FAILED` deliveries), sets `dispatchedAt = delivery.dispatchedAt ?? now`, emits `routepulse.delivery.in_transit.v1`, and records `delivery.started`.
- **Completion, failure, explicit return, cancel**:
  - `complete` requires `IN_TRANSIT`, verifies optional `recipientSignatureFileId` via `FilesService.getAuthorizedFile`, inserts `proof_of_delivery`, completes the assignment, resets driver `availabilityStatus = 'AVAILABLE'`, updates delivery `DELIVERED`, computes `allItemsDelivered` across all `DELIVERED` deliveries for the sales order, emits `routepulse.delivery.delivered.v1`, and audits `delivery.completed`.
  - `fail` requires `IN_TRANSIT` and `failureReason`, completes the assignment, resets driver `availabilityStatus = 'AVAILABLE'`, sets `FAILED` without auto-restocking inventory, emits `routepulse.delivery.failed.v1`, and audits `delivery.failed`.
  - `returnToWarehouse` requires `FAILED`, resolves `warehouseId` (input or originating sales order's warehouse), calls `SalesFulfillmentService.returnStockFromFailedDelivery`, sets `RETURNED` + `returnedAt`, emits `routepulse.delivery.returned.v1`, and audits `delivery.returned`.
  - `cancel` allows only `PENDING`/`ASSIGNED`, cancels `ASSIGNED` rows, sets `CANCELLED`, emits `routepulse.delivery.cancelled.v1`, and audits `delivery.cancelled`.
- **POD uploads (`presignAttachment`, `attachEvidence`)**: Uses `FilesService.createPresignedDeliveryProofUpload`, `getAuthorizedFile`, and `attachDownloadUrls`, linking tenant-owned files in `delivery_attachments`.
- **Decoupled Sales Order delivery listing**: `SalesOrdersService.registerDeliveryReader(...)` lets `DeliveriesService.onModuleInit()` register `listBySalesOrder(companyId, salesOrderId)` with zero circular module imports. `SalesOrdersService.listDeliveries(companyId, orderId)` returns the linked `DeliverySummary[]` array (compatible with `apps/web/src/lib/businessflow-api.ts`'s `SalesOrderDeliveryLink[]` and returning `[]` when no reader is registered).
- **Wiring**: `DeliveriesController` exposes all 12 endpoints under `/api/v1/routepulse/deliveries` guarded by `@RequirePermissions`. `DeliveriesModule` and `RoutePulseModule` wire into `AppModule` alongside `StorageModule` and `FilesModule`.

## Deviations Applied
- [Rule 2 - Compatibility / Contract Preservation] `SalesOrdersService.listDeliveries` returns `result.deliveries` (`DeliverySummary[]`) instead of wrapping `{ deliveries, remainingByOrderItemId }`, because `apps/web/src/lib/businessflow-api.ts` (`listSalesOrderDeliveries`) and `apps/web/src/test/businessflow-pages.test.tsx` expect an array (`SalesOrderDeliveryLink[]`) and `apps/api/src/test/integration/sales-orders.spec.ts` asserts `toEqual([])`. `DeliveriesService.listBySalesOrder` still computes and returns `{ deliveries, remainingByOrderItemId }` cleanly for internal/RoutePulse consumers.
- [Rule 1 - Safety] In `DeliveriesService.start`, replaced raw `sql\`coalesce(${deliveries.dispatchedAt}, ${now})\`` with `delivery.dispatchedAt ?? now` since the delivery row is already locked `FOR UPDATE`, avoiding potential `Date` serialization issues in raw SQL templates.
- `apps/api/src/modules/businessflow/orders/sales-orders.controller.ts` required no changes because `GET :id/deliveries` already delegates directly to `SalesOrdersService.listDeliveries(tenant.companyId, id)`.

## Files Changed
- `apps/api/src/modules/routepulse/deliveries/deliveries.dto.ts` (created) — Zod DTO wrappers for all delivery requests/queries
- `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts` (created) — Full delivery lifecycle, idempotency, conflict checks, driver ownership guard, POD uploads, outbox events, `listBySalesOrder`
- `apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts` (created) — 12 RBAC-guarded REST endpoints at `routepulse/deliveries`
- `apps/api/src/modules/routepulse/deliveries/deliveries.module.ts` (created) — NestJS module importing `IdempotencyModule`, `OutboxModule`, `AuditLogsModule`, `FilesModule`, `BusinessFlowModule`
- `apps/api/src/modules/routepulse/routepulse.module.ts` (created) — Aggregator module exporting `FleetModule` and `DeliveriesModule`
- `apps/api/src/app.module.ts` (modified) — Imported `StorageModule`, `FilesModule`, and `RoutePulseModule`
- `apps/api/src/modules/businessflow/orders/sales-orders.service.ts` (modified) — Added `SalesOrderDeliveryReader`, `registerDeliveryReader()`, and delegated `listDeliveries()` to the registered reader

## Verification
- `pnpm --filter @workspace/api typecheck` (`tsc --noEmit`): ✅ Passed (exit code 0)
- `pnpm --filter @workspace/api build` (`nest build`): ✅ Passed (exit code 0)
- `pnpm --filter @workspace/api test -- --passWithNoTests sales-orders`: ⚠️ Could not start in sandbox due to `ERR_SWC_NATIVE_CACHE` (`Access is denied` creating SWC native binding cache under `AppData\Local\swc`, `.swc-cache`, and `ProgramData`). Not a required verification command in Plan 3.6.

## Deferred
- Automated integration/E2E tests for RoutePulse delivery lifecycle, conflict race conditions, idempotency replay, cross-tenant POD isolation, and `SalesOrdersService.listDeliveries` with `RoutePulseModule` loaded (expected in subsequent Phase 3 testing plans).
- Commit step deferred due to sandbox blocking `.git/index.lock`.
