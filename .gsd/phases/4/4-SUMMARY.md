---
phase: 4
plan: 4
completed_at: 2026-12-25T16:23:15Z
---

# Summary: Plan 4.4 — RoutePulse KPI Dashboard Backend Endpoint

## Results
- 2/2 tasks completed
- All Wave 2 parallel-safe verification checks passed (`eslint` and `tsc --noEmit` exit code `0`)
- `nest build` intentionally deferred to orchestrator after Wave 2 closes (avoids concurrent `dist/` overwrite with Plan 4.3)
- `git commit` intentionally skipped (sandbox blocks `.git/index.lock`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create RoutePulse dashboard DTO and SQL aggregation service | Skipped (sandbox blocks `.git/index.lock`) | ✅ |
| 2 | Create RoutePulse dashboard controller and wire into `RoutePulseModule` | Skipped (sandbox blocks `.git/index.lock`) | ✅ |

## Deviations Applied
- [Operational] Skipped `nest build` and `git commit` per Wave 2 parallel execution constraints (orchestrator will run `nest build` after Plan 4.3 completes; sandbox blocks `.git/index.lock`).
- [Operational] Did not modify `.gsd/STATE.md` or `.gsd/ROADMAP.md` to avoid conflicts with parallel Plan 4.3 executor.
- [Code quality] Added `id` as final deterministic tiebreaker in `actionNeededDeliveries` (`asc(deliveries.id)`) and `recentDeliveries` (`desc(deliveries.id)`), and reused a single batched `inArray` assignment query covering both lists to avoid redundant queries.

## Files Changed
- `apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.dto.ts` — Created `RoutePulseDashboardQueryDto` wrapping `RoutePulseDashboardQuerySchema` via `createZodDto`.
- `apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.service.ts` — Created `RoutePulseDashboardService` executing up to 7 sequential SQL queries inside a single `runInTenantTransaction(companyId, ...)`:
  - `deliveries` `GROUP BY status` with `COUNT(*)::int`, zero-initialized across all 7 `DeliveryStatusCounts` keys and summed into `totalDeliveries`.
  - `completionRatePercent`: `null` when `DELIVERED + FAILED + RETURNED === 0`, otherwise `Math.round((DELIVERED / terminalCount) * 1000) / 10`.
  - `drivers` conditional `COUNT(*) FILTER (WHERE ...)::int` excluding soft-deleted rows (`isNull(drivers.deletedAt)`) for `activeDrivers`, `availableDrivers`, and `onDeliveryDrivers`.
  - `vehicles` conditional `COUNT(*) FILTER (WHERE status = 'ACTIVE')::int` excluding soft-deleted rows (`isNull(vehicles.deletedAt)`) for `activeVehicles`.
  - `delivery_assignments` `COUNT(DISTINCT vehicle_id)::int` for `vehiclesInTransit` where `companyId` matches and `status = 'IN_TRANSIT'`.
  - `actionNeededDeliveries` (`PENDING`, `ASSIGNED`, `FAILED`), ordered `FAILED` -> `PENDING` -> `ASSIGNED`, then `deliveryDate ASC, createdAt ASC, id ASC`, limited to `query.recentLimit`.
  - `recentDeliveries` ordered `updatedAt DESC, createdAt DESC, id DESC`, limited to `query.recentLimit`.
  - Batched latest-assignment lookup via one `inArray(deliveryAssignments.deliveryId, uniqueDeliveryIds)` query filtering `ne(deliveryAssignments.status, 'CANCELLED')`, ordered `assignedAt DESC, createdAt DESC, id DESC`, deduplicated in a `Map` (first row per `deliveryId`), matching `DeliveriesService`.
- `apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.controller.ts` — Created `RoutePulseDashboardController` at `@Controller('routepulse/dashboard')` with `@Get()` guarded by `@RequirePermissions('routepulse.report.view')`, passing `tenant.companyId` from `@CurrentTenant()`.
- `apps/api/src/modules/routepulse/routepulse.module.ts` — Registered `RoutePulseDashboardController` and `RoutePulseDashboardService` (no circular dependencies; depends only on global `DatabaseService`).

## Must-Haves Check
- [x] `GET /api/v1/routepulse/dashboard` guarded by `routepulse.report.view` (verified `'routepulse.report.view'` exists in `packages/shared/src/rbac/permissions.ts:400`).
- [x] Zero row duplication on reassigned deliveries in `actionNeededDeliveries` and `recentDeliveries` (base queries join only 1:1 `salesOrders` and `customers`; latest assignment deduplicated via batched `inArray` + `Map`).
- [x] `completionRatePercent` returns `null` when zero terminal deliveries exist.
- [x] All queries execute sequentially inside `runInTenantTransaction(tenant.companyId, ...)` with explicit `companyId` predicates and composite `(companyId, id)` joins (zero `Promise.all` on `DrizzleTx`).

## Verification
- Task 1 `pnpm --filter @workspace/api exec tsc --noEmit`: ✅ Exit code `0` (only sandbox `.npmrc` `EPERM` warning).
- Task 2 `pnpm --filter @workspace/api exec eslint src/modules/routepulse/dashboard src/modules/routepulse/routepulse.module.ts`: ✅ Exit code `0` (only sandbox `.npmrc` `EPERM` warning).
- Task 2 `pnpm --filter @workspace/api exec tsc --noEmit`: ✅ Exit code `0` (only sandbox `.npmrc` `EPERM` warning).
- `nest build`: Deferred to orchestrator after Wave 2 closes (parallel Plan 4.3 execution).
- Live HTTP/PostgreSQL integration verification: Deferred to Phase 4 test/E2E plans outside sandbox.

## Concerns / Notes
- In `routepulse-dashboard.service.ts`, `vehiclesInTransit` follows the plan specification (`COUNT(DISTINCT delivery_assignments.vehicle_id)::int` where `companyId = companyId AND status = 'IN_TRANSIT'`).
- In `mapDeliveryItem`, `row.status` (inferred `string` from `varchar(32)`) is cast to `DeliveryStatus`; status aggregation buckets are guarded with `Object.hasOwn`.
- Uncommitted working tree changes require host-side commit once sandbox lock restriction does not apply.
