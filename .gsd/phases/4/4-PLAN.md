---
phase: 4
plan: 4
wave: 2
gap_closure: false
depends_on:
  - 4.1
files_modified:
  - apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.dto.ts
  - apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.service.ts
  - apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.controller.ts
  - apps/api/src/modules/routepulse/routepulse.module.ts
autonomous: true

must_haves:
  truths:
    - "GET /api/v1/routepulse/dashboard returns tenant-scoped RoutePulse KPIs computed via SQL aggregations with zero N+1 queries"
    - "Endpoint enforces @RequirePermissions('routepulse.report.view') and executes strictly inside runInTenantTransaction(companyId, ...)"
    - "completionRatePercent returns null when DELIVERED + FAILED + RETURNED equals 0, otherwise rounds to 1 decimal place"
    - "actionNeededDeliveries surfaces PENDING, ASSIGNED, and FAILED deliveries while excluding DELIVERED, RETURNED, and CANCELLED"
  artifacts:
    - "apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.dto.ts"
    - "apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.service.ts"
    - "apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.controller.ts"
---

# Plan 4.4: RoutePulse KPI Dashboard Backend Endpoint

## Objective
Implement `GET /api/v1/routepulse/dashboard` inside the RoutePulse module using tenant-scoped PostgreSQL aggregations (zero N+1 queries) to deliver delivery status breakdowns, fleet availability (drivers and vehicles), completion rate, action-needed delivery alerts, and recent delivery activity gated by `routepulse.report.view`.

## Context
Load these files for context:
- `packages/shared/src/routepulse/dashboard.schema.ts`
- `apps/api/src/modules/routepulse/routepulse.module.ts`
- `apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts`
- `apps/api/src/infrastructure/database/database.service.ts`
- `apps/api/src/infrastructure/database/schema/routepulse.schema.ts`
- `apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts`
- `apps/api/src/infrastructure/database/schema/businessflow-partners.schema.ts`

## Tasks

<task type="auto">
  <name>Create RoutePulse dashboard DTO and SQL aggregation service</name>
  <files>
    apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.dto.ts
    apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.service.ts
  </files>
  <action>
    Implement the DTO and service following existing `apps/api/src/modules/routepulse/` patterns.

    Steps:
    1. Create `routepulse-dashboard.dto.ts` wrapping `RoutePulseDashboardQuerySchema` with `createZodDto`.
    2. Create `RoutePulseDashboardService` injecting `DatabaseService`, exposing `getSummary(companyId: string, query: RoutePulseDashboardQuery): Promise<RoutePulseDashboardSummary>`.
    3. Execute ALL queries sequentially inside a single `this.databaseService.runInTenantTransaction(companyId, async (tx) => { ... })` so RLS protects every read in addition to explicit `eq(..., companyId)` filters:
       - Deliveries `GROUP BY status`: `COUNT(*)::int`. Initialize every key of `DeliveryStatusCounts` (`PENDING`, `ASSIGNED`, `IN_TRANSIT`, `DELIVERED`, `FAILED`, `RETURNED`, `CANCELLED`) to `0`. Compute `totalDeliveries` as sum of status counts.
       - Compute `completionRatePercent`:
         - `terminal = DELIVERED + FAILED + RETURNED`
         - If `terminal === 0`, return `null`; otherwise `Math.round((DELIVERED / terminal) * 1000) / 10`.
       - Driver fleet counts (excluding soft-deleted drivers, `isNull(drivers.deletedAt)`):
         - `activeDrivers`: `status = 'ACTIVE'`
         - `availableDrivers`: `status = 'ACTIVE' AND availabilityStatus = 'AVAILABLE'`
         - `onDeliveryDrivers`: `status = 'ACTIVE' AND availabilityStatus = 'ON_DELIVERY'`
         (Use conditional SQL `COUNT(*) FILTER (WHERE ...)::int` in one query!)
       - Vehicle fleet counts (excluding soft-deleted vehicles, `isNull(vehicles.deletedAt)`):
         - `activeVehicles`: `status = 'ACTIVE'`
         - `vehiclesInTransit`: `COUNT(DISTINCT delivery_assignments.vehicle_id)::int` where `delivery_assignments.companyId = companyId AND delivery_assignments.status = 'IN_TRANSIT'`.
       - `actionNeededDeliveries` (limit `query.recentLimit`): deliveries with `status IN ('PENDING', 'ASSIGNED', 'FAILED')`, ordered by priority (`FAILED` first, then `PENDING`, then `ASSIGNED`, then `delivery_date ASC, created_at ASC`). Join `salesOrders` -> `customers`, and `LEFT JOIN` active/latest `deliveryAssignments` -> `drivers` / `vehicles` (filter carefully so one row per delivery — e.g. lateral/subquery for latest assignment `id` OR `DISTINCT ON` / second single `inArray` lookup of latest assignments to avoid row multiplication!).
       - `recentDeliveries` (limit `query.recentLimit`): all deliveries ordered by `updated_at DESC, created_at DESC`, using the exact same single-row-per-delivery lookup helper (batch latest assignment via one `inArray(deliveryAssignments.deliveryId, ids)` query — NOT per-row loop!).

    AVOID: Naive `LEFT JOIN delivery_assignments` without deduplicating reassigned deliveries, which would duplicate rows in `actionNeededDeliveries` or `recentDeliveries`.
    AVOID: Running `Promise.all` against a single `DrizzleTx` client inside one transaction.
    USE: Single batched `inArray` lookup (or correlated `LATERAL` / `ROW_NUMBER()` CTE) for latest assignment driver/vehicle names.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>
    DTO and service compile cleanly with strict typing and match `RoutePulseDashboardSummary`.
  </done>
</task>

<task type="auto">
  <name>Create RoutePulse dashboard controller and wire into RoutePulseModule</name>
  <files>
    apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.controller.ts
    apps/api/src/modules/routepulse/routepulse.module.ts
  </files>
  <action>
    Steps:
    1. Create `routepulse-dashboard.controller.ts`:
       - `@ApiTags('RoutePulse — Dashboard')`
       - `@ApiBearerAuth()`
       - `@Controller('routepulse/dashboard')`
       - `@Get()` with `@RequirePermissions('routepulse.report.view')` and `@ApiOperation({ summary: 'Get RoutePulse KPI dashboard summary for the active company' })`
       - Pass `tenant.companyId` from `@CurrentTenant()` and `query` (`RoutePulseDashboardQueryDto`). NEVER trust client-supplied `companyId`.
    2. Register `RoutePulseDashboardController` and `RoutePulseDashboardService` in `apps/api/src/modules/routepulse/routepulse.module.ts`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
    pnpm --filter @workspace/api build
  </verify>
  <done>
    `GET /api/v1/routepulse/dashboard` is registered in `RoutePulseModule`, gated by `routepulse.report.view`, and the API builds cleanly.
  </done>
</task>

## Must-Haves
- [ ] `GET /api/v1/routepulse/dashboard` guarded by `routepulse.report.view`
- [ ] Zero row duplication on reassigned deliveries in `actionNeededDeliveries` and `recentDeliveries`
- [ ] `completionRatePercent` returns `null` when zero terminal deliveries exist
- [ ] All queries execute sequentially inside `runInTenantTransaction(tenant.companyId, ...)` with explicit `companyId` predicates

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No circular dependencies introduced in `RoutePulseModule`
