---
phase: 4
plan: 1
wave: 1
gap_closure: false
depends_on: []
files_modified:
  - packages/shared/src/businessflow/dashboard.schema.ts
  - packages/shared/src/routepulse/dashboard.schema.ts
  - packages/shared/src/index.ts
  - packages/shared/src/test/dashboard.schema.test.ts
autonomous: true

must_haves:
  truths:
    - "Shared BusinessFlow and RoutePulse dashboard Zod schemas and TS types compile cleanly and export from @workspace/shared"
    - "Aggregate money fields accept totals larger than NUMERIC(12,2) without floating-point rounding"
    - "Dashboard query schema validates lowStockThreshold and recentLimit bounds with deterministic defaults"
    - "RoutePulse completionRatePercent allows null when no terminal deliveries exist"
  artifacts:
    - "packages/shared/src/businessflow/dashboard.schema.ts"
    - "packages/shared/src/routepulse/dashboard.schema.ts"
    - "packages/shared/src/test/dashboard.schema.test.ts"
---

# Plan 4.1: Dashboard Zod Contracts & Unit Tests (`packages/shared`)

## Objective
Define Zod-first shared contracts, query schemas, aggregate monetary string validators, and TypeScript types for both BusinessFlow and RoutePulse KPI dashboards in `packages/shared`, keeping module contracts decoupled so `apps/api` and `apps/web` share one strict runtime/type contract.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `packages/shared/src/index.ts`
- `packages/shared/src/common/enums.ts`
- `packages/shared/src/common/money.ts`
- `packages/shared/src/common/pagination.schema.ts`

## Tasks

<task type="auto">
  <name>Create BusinessFlow and RoutePulse dashboard Zod schemas and export them</name>
  <files>
    packages/shared/src/businessflow/dashboard.schema.ts
    packages/shared/src/routepulse/dashboard.schema.ts
    packages/shared/src/index.ts
  </files>
  <action>
    Create tenant dashboard schemas following existing `packages/shared` Zod v4 conventions.

    Steps:
    1. Create `packages/shared/src/businessflow/dashboard.schema.ts` defining:
       - `AGGREGATE_MONEY_REGEX = /^(0|[1-9]\d{0,15})(\.\d{2})$/` and `AggregateMoneyStringSchema` (supports totals up to `NUMERIC(18,2)` without JS float math).
       - `BusinessFlowDashboardQuerySchema`:
         - `lowStockThreshold`: `z.coerce.number().int().min(0).max(10_000).default(10)`
         - `recentLimit`: `z.coerce.number().int().min(1).max(10).default(5)`
       - `SalesOrderStatusCountsSchema` covering every key from `SalesOrderStatusSchema` (`DRAFT`, `CONFIRMED`, `PROCESSING`, `PARTIALLY_DELIVERED`, `DELIVERED`, `CANCELLED`) as non-negative integers.
       - `PurchaseOrderStatusCountsSchema` covering every key from `PurchaseOrderStatusSchema` (`DRAFT`, `CONFIRMED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELLED`) as non-negative integers.
       - `LowStockItemSchema`: `inventoryId`, `warehouseId`, `warehouseName`, `warehouseCode`, `productId`, `productName`, `productVariantId`, `variantName`, `sku`, `quantityOnHand`, `quantityReserved`, `quantityAvailable`.
       - `RecentSalesOrderItemSchema`: `id`, `orderNumber`, `orderDate`, `status` (`SalesOrderStatusSchema`), `totalAmount` (`AggregateMoneyStringSchema`), `customerId`, `customerName`, `createdAt`.
       - `RecentStockMovementItemSchema`: `id`, `movementType` (`StockMovementTypeSchema`), `quantity` (signed integer, non-zero), `warehouseName`, `sku`, `productName`, `referenceType` (nullable), `createdAt`.
       - `BusinessFlowDashboardSummarySchema`: `totalProducts`, `activeProducts`, `totalWarehouses`, `activeWarehouses`, `totalOnHandUnits`, `totalReservedUnits`, `inventoryValue` (`AggregateMoneyStringSchema`), `lowStockThreshold`, `lowStockCount`, `lowStockItems` (array), `salesByStatus`, `confirmedSalesValue` (`AggregateMoneyStringSchema`, sum of non-DRAFT/non-CANCELLED orders), `pendingPurchasesCount` (sum of `CONFIRMED` + `PARTIALLY_RECEIVED`), `draftPurchasesCount`, `purchasesByStatus`, `recentSalesOrders` (array), `recentMovements` (array).
       - Export inferred types for every schema.
    2. Create `packages/shared/src/routepulse/dashboard.schema.ts` defining:
       - `RoutePulseDashboardQuerySchema`:
         - `recentLimit`: `z.coerce.number().int().min(1).max(10).default(5)`
       - `DeliveryStatusCountsSchema` covering every key from `DeliveryStatusSchema` (`PENDING`, `ASSIGNED`, `IN_TRANSIT`, `DELIVERED`, `FAILED`, `RETURNED`, `CANCELLED`) as non-negative integers.
       - `DashboardDeliveryItemSchema`: `id`, `deliveryNumber`, `deliveryDate`, `status` (`DeliveryStatusSchema`), `salesOrderId`, `salesOrderNumber`, `customerName`, `driverName` (nullable), `vehicleRegistration` (nullable), `failureReason` (nullable), `updatedAt`, `createdAt`.
       - `RoutePulseDashboardSummarySchema`: `totalDeliveries`, `deliveriesByStatus`, `activeDrivers`, `availableDrivers`, `onDeliveryDrivers`, `activeVehicles`, `vehiclesInTransit`, `completionRatePercent` (`z.number().min(0).max(100).nullable()` — `null` when `DELIVERED + FAILED + RETURNED === 0`), `actionNeededDeliveries` (array of `DashboardDeliveryItemSchema`), `recentDeliveries` (array of `DashboardDeliveryItemSchema`).
       - Export inferred types for every schema.
    3. Export both files from `packages/shared/src/index.ts` under their respective BusinessFlow and RoutePulse sections.

    AVOID: Reusing `MoneyStringSchema` for aggregated dashboard sums because `MoneyStringSchema` caps at `NUMERIC(12,2)` and would reject legitimate tenant-wide totals exceeding `9,999,999,999.99`.
    AVOID: Defining `completionRatePercent` as non-nullable `0` when no terminal deliveries exist because `0%` misleads operators on a new workspace.
    USE: Exact canonical 2-decimal regex strings and explicit status count objects so API and UI stay deterministic.
  </action>
  <verify>
    pnpm --filter @workspace/shared build
    pnpm --filter @workspace/shared typecheck
  </verify>
  <done>
    Both schema files compile, export from `@workspace/shared`, and pass `tsc --noEmit` with zero errors.
  </done>
</task>

<task type="auto">
  <name>Add unit tests for dashboard schemas and build @workspace/shared</name>
  <files>
    packages/shared/src/test/dashboard.schema.test.ts
  </files>
  <action>
    Write Vitest unit tests following existing tests under `packages/shared/src/test/`.

    Steps:
    1. Test `BusinessFlowDashboardQuerySchema` defaults (`lowStockThreshold: 10`, `recentLimit: 5`), valid string coercion (`"25"`, `"3"`), and rejection of out-of-range values (`lowStockThreshold: -1`, `lowStockThreshold: 10001`, `recentLimit: 0`, `recentLimit: 11`, non-integers).
    2. Test `AggregateMoneyStringSchema` accepts `"0.00"`, `"1234.56"`, and `"999999999999.99"` (exceeding `NUMERIC(12,2)`), and rejects negative values, single-decimal `"12.5"`, missing decimals `"100"`, and non-numeric strings.
    3. Test `BusinessFlowDashboardSummarySchema` parses a complete realistic summary payload with all sales/purchase status keys present and rejects missing status keys.
    4. Test `RoutePulseDashboardQuerySchema` defaults and bounds, and `RoutePulseDashboardSummarySchema` accepting both `completionRatePercent: null` and `completionRatePercent: 66.7`, while rejecting `< 0` or `> 100`.
    5. Rebuild `@workspace/shared` so downstream packages (`apps/api`, `apps/web`) consume the updated `dist/`.
  </action>
  <verify>
    pnpm --filter @workspace/shared test
    pnpm --filter @workspace/shared lint
  </verify>
  <done>
    All `@workspace/shared` unit tests (including the new dashboard schema tests) and lint pass cleanly.
  </done>
</task>

## Must-Haves
- [ ] `BusinessFlowDashboardSummarySchema` and `RoutePulseDashboardSummarySchema` exported from `@workspace/shared`
- [ ] `AggregateMoneyStringSchema` handles totals above `NUMERIC(12,2)` strictly as 2-decimal strings
- [ ] `completionRatePercent` supports `null` when zero terminal deliveries exist
- [ ] `packages/shared` build, typecheck, lint, and tests all pass

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in existing `@workspace/shared` tests
