---
phase: 4
plan: 3
wave: 2
gap_closure: false
depends_on:
  - 4.1
files_modified:
  - apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.dto.ts
  - apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.service.ts
  - apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.controller.ts
  - apps/api/src/modules/businessflow/businessflow.module.ts
autonomous: true

must_haves:
  truths:
    - "GET /api/v1/businessflow/dashboard returns tenant-scoped BusinessFlow KPIs computed via SQL aggregations with zero N+1 queries"
    - "Endpoint enforces @RequirePermissions('reports.businessflow.view') and executes strictly inside runInTenantTransaction(companyId, ...)"
    - "Inventory value and confirmed sales value use PostgreSQL NUMERIC(18,2) string math with zero JS floating-point drift"
    - "Low-stock alerts return active stocked variants in active warehouses where (quantity_on_hand - quantity_reserved) <= lowStockThreshold"
  artifacts:
    - "apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.dto.ts"
    - "apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.service.ts"
    - "apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.controller.ts"
---

# Plan 4.3: BusinessFlow KPI Dashboard Backend Endpoint

## Objective
Implement `GET /api/v1/businessflow/dashboard` inside the BusinessFlow module using tenant-scoped PostgreSQL aggregations (zero N+1 queries) to deliver catalog, inventory valuation, low-stock alert, sales/purchase status summary, and recent operational activity KPIs gated by `reports.businessflow.view`.

## Context
Load these files for context:
- `packages/shared/src/businessflow/dashboard.schema.ts`
- `apps/api/src/modules/businessflow/businessflow.module.ts`
- `apps/api/src/modules/businessflow/orders/sales-orders.controller.ts`
- `apps/api/src/infrastructure/database/database.service.ts`
- `apps/api/src/infrastructure/database/schema/businessflow-catalog.schema.ts`
- `apps/api/src/infrastructure/database/schema/businessflow-inventory.schema.ts`
- `apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts`
- `apps/api/src/infrastructure/database/schema/businessflow-partners.schema.ts`

## Tasks

<task type="auto">
  <name>Create BusinessFlow dashboard DTO and SQL aggregation service</name>
  <files>
    apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.dto.ts
    apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.service.ts
  </files>
  <action>
    Implement the DTO and service following existing `apps/api/src/modules/businessflow/` patterns.

    Steps:
    1. Create `businessflow-dashboard.dto.ts` wrapping `BusinessFlowDashboardQuerySchema` with `createZodDto`.
    2. Create `BusinessFlowDashboardService` injecting `DatabaseService`, exposing `getSummary(companyId: string, query: BusinessFlowDashboardQuery): Promise<BusinessFlowDashboardSummary>`.
    3. Execute ALL queries inside a single `this.databaseService.runInTenantTransaction(companyId, async (tx) => { ... })` so RLS (`app.current_company_id`) protects every read in addition to explicit `eq(..., companyId)` filters:
       - Product counts: `COUNT(*)::int` total (where `isNull(products.deletedAt)`) and active (`status = 'ACTIVE'`).
       - Warehouse counts: `COUNT(*)::int` total and active (`status = 'ACTIVE'`).
       - Inventory totals + exact valuation (join `inventory` -> `productVariants` -> `products` -> `warehouses` filtered by `companyId`, `isNull(productVariants.deletedAt)`, `isNull(products.deletedAt)`):
         - `COALESCE(SUM(quantity_on_hand), 0)::int`
         - `COALESCE(SUM(quantity_reserved), 0)::int`
         - `COALESCE(SUM(quantity_on_hand * product_variants.cost_price), 0)::numeric(18,2)::text` (never compute money sums with JS floats).
       - Low-stock count & top `query.recentLimit` low-stock rows: active stocked variants (`products.productType = 'STOCKED'`, `products.status = 'ACTIVE'`, `productVariants.status = 'ACTIVE'`, `warehouses.status = 'ACTIVE'`, not deleted) where `(inventory.quantity_on_hand - inventory.quantity_reserved) <= query.lowStockThreshold`, ordered by `(quantity_on_hand - quantity_reserved) ASC, sku ASC`.
       - Sales orders `GROUP BY status`: `COUNT(*)::int` and `COALESCE(SUM(total_amount), 0)::numeric(18,2)::text` for `status NOT IN ('DRAFT', 'CANCELLED')` (`confirmedSalesValue`). Populate every key of `SalesOrderStatusCounts` defaulting to `0`.
       - Purchase orders `GROUP BY status`: `COUNT(*)::int`. Populate every key of `PurchaseOrderStatusCounts` defaulting to `0`; compute `draftPurchasesCount = purchasesByStatus.DRAFT` and `pendingPurchasesCount = purchasesByStatus.CONFIRMED + purchasesByStatus.PARTIALLY_RECEIVED`.
       - Recent sales orders (limit `query.recentLimit`): join `customers`, ordered by `created_at DESC`.
       - Recent stock movements (limit `query.recentLimit`): join `warehouses`, `productVariants`, `products`, ordered by `created_at DESC`.
    4. Run independent read queries cleanly via `await Promise.all([...])` OR sequentially inside the same `tx` (IMPORTANT: `node-postgres` Drizzle transactions use ONE single client connection — run queries sequentially inside `tx` to avoid concurrent-query-on-single-client warnings/races!).

    AVOID: Running `Promise.all` against the same `DrizzleTx` client inside a single transaction because `pg` serializes/warns on concurrent queries over one transaction connection.
    AVOID: Fetching full tables and summing/filtering in JS (N+1 / memory blowup).
    USE: Explicit `companyId` predicates + `runInTenantTransaction()` + SQL `::numeric(18,2)::text` casts.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>
    DTO and service compile cleanly with strict typing and match `BusinessFlowDashboardSummary`.
  </done>
</task>

<task type="auto">
  <name>Create BusinessFlow dashboard controller and wire into BusinessFlowModule</name>
  <files>
    apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.controller.ts
    apps/api/src/modules/businessflow/businessflow.module.ts
  </files>
  <action>
    Steps:
    1. Create `businessflow-dashboard.controller.ts`:
       - `@ApiTags('BusinessFlow — Dashboard')`
       - `@ApiBearerAuth()`
       - `@Controller('businessflow/dashboard')`
       - `@Get()` with `@RequirePermissions('reports.businessflow.view')` and `@ApiOperation({ summary: 'Get BusinessFlow KPI dashboard summary for the active company' })`
       - Inject `BusinessFlowDashboardService`; pass `tenant.companyId` (from `@CurrentTenant()`) and `query` (`BusinessFlowDashboardQueryDto`). NEVER read `companyId` from query/body.
    2. Register `BusinessFlowDashboardController` and `BusinessFlowDashboardService` in `apps/api/src/modules/businessflow/businessflow.module.ts` (keeping existing module imports/exports intact and avoiding circular dependencies).
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
    pnpm --filter @workspace/api build
  </verify>
  <done>
    `GET /api/v1/businessflow/dashboard` is registered in `BusinessFlowModule`, gated by `reports.businessflow.view`, and the API builds cleanly.
  </done>
</task>

## Must-Haves
- [ ] `GET /api/v1/businessflow/dashboard` guarded by `reports.businessflow.view`
- [ ] All queries run sequentially inside `runInTenantTransaction(tenant.companyId, ...)` with explicit `companyId` filters
- [ ] Exact `NUMERIC(18,2)` SQL aggregations for `inventoryValue` and `confirmedSalesValue`
- [ ] No N+1 loops and deterministic zero-initialized status count maps

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No circular dependencies introduced in `BusinessFlowModule`
