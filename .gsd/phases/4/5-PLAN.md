---
phase: 4
plan: 5
wave: 3
gap_closure: false
depends_on:
  - 4.1
  - 4.3
  - 4.4
files_modified:
  - apps/web/src/lib/dashboard-api.ts
  - apps/web/src/app/(app)/dashboard/page.tsx
  - apps/web/src/test/dashboard-page.test.tsx
autonomous: true

must_haves:
  truths:
    - "Dashboard page replaces the stale RoutePulse 'Phase 3' placeholder with live permission-gated BusinessFlow & RoutePulse KPI sections"
    - "Users lacking reports.businessflow.view or routepulse.report.view never trigger 403 network requests for those dashboard APIs"
    - "Dashboard surfaces low-stock alerts, action-needed deliveries, recent sales orders, recent deliveries, and completion rate with loading, empty, and error/retry states"
    - "All TanStack Query keys include activeCompanyId so switching companies never shows stale tenant KPIs"
    - "Dashboard RTL test suite covers Owner, Inventory Manager, Delivery Manager, Driver, empty/error states, and company switch"
  artifacts:
    - "apps/web/src/lib/dashboard-api.ts"
    - "apps/web/src/app/(app)/dashboard/page.tsx"
    - "apps/web/src/test/dashboard-page.test.tsx"
---

# Plan 4.5: Unified Operational Dashboard UI & RTL Tests

## Objective
Upgrade `apps/web/src/app/(app)/dashboard/page.tsx` from the Phase 1 Core summary into a live, responsive, RBAC-gated operational dashboard combining Core Platform context, BusinessFlow KPIs & low-stock alerts, and RoutePulse KPIs & pending delivery alerts—backed by typed API helpers and React Testing Library tests.

## Context
Load these files for context:
- `docs/03-design/DESIGN.md`
- `packages/shared/src/businessflow/dashboard.schema.ts`
- `packages/shared/src/routepulse/dashboard.schema.ts`
- `apps/web/src/lib/api-client.ts`
- `apps/web/src/lib/businessflow-api.ts`
- `apps/web/src/app/(app)/dashboard/page.tsx`
- `apps/web/src/test/routepulse-pages.test.tsx`

## Tasks

<task type="auto">
  <name>Create typed dashboard API helper and upgrade dashboard page UI</name>
  <files>
    apps/web/src/lib/dashboard-api.ts
    apps/web/src/app/(app)/dashboard/page.tsx
  </files>
  <action>
    Build the typed dashboard client and live operational dashboard UI matching `DESIGN.md` tokens and shared `@workspace/ui` primitives.

    Steps:
    1. Create `apps/web/src/lib/dashboard-api.ts`:
       - `getBusinessFlowDashboard(query?: Partial<BusinessFlowDashboardQuery>): Promise<BusinessFlowDashboardSummary>` calling `apiRequest('/businessflow/dashboard...')`.
       - `getRoutePulseDashboard(query?: Partial<RoutePulseDashboardQuery>): Promise<RoutePulseDashboardSummary>` calling `apiRequest('/routepulse/dashboard...')`.
    2. Upgrade `apps/web/src/app/(app)/dashboard/page.tsx`:
       - Keep Core Platform summary cards (Active Company, Assigned Roles, Accessible Companies switcher).
       - Replace the stale RoutePulse `"Phase 3"` badge and placeholder text with `"Active"` badge and live permission-gated quick links (`/routepulse/fleet`, `/routepulse/deliveries`).
       - Add TanStack Query hooks strictly gated with `enabled`:
         - `['dashboard-businessflow', activeCompanyId]` enabled only when `Boolean(activeCompanyId && canViewBusinessFlow)` where `canViewBusinessFlow = permissions.includes('reports.businessflow.view')`.
         - `['dashboard-routepulse', activeCompanyId]` enabled only when `Boolean(activeCompanyId && canViewRoutePulse)` where `canViewRoutePulse = permissions.includes('routepulse.report.view')`.
         - Keep `['dashboard-recent-audit', activeCompanyId]` gated on `audit.log.view`.
       - When `canViewBusinessFlow` is true, render the **BusinessFlow KPIs** section:
         - Responsive KPI grid (`grid gap-4 sm:grid-cols-2 lg:grid-cols-4`): Active Products (`activeProducts` / `totalProducts` total), Inventory Value (`$${formatMoneyDisplay(inventoryValue)}`), Low-Stock Alerts (`lowStockCount`, subtitle `Available ≤ ${lowStockThreshold} units`, warning accent when > 0), Confirmed Sales Value (`$${formatMoneyDisplay(confirmedSalesValue)}`, subtitle with pending PO count `pendingPurchasesCount`).
         - **Low-Stock Alerts** card linking each item to `/businessflow/inventory` with SKU, warehouse code, on-hand/reserved/available quantities, and `<StatusBadge>` (`warning` for low stock, `danger` when `quantityAvailable === 0`). Include `<EmptyState>` when none.
         - **Recent Sales Orders** card linking order numbers to `/businessflow/sales-orders/[id]`, displaying customer name, `<StatusBadge status={order.status} />`, and exact formatted total (`$${formatMoneyDisplay(order.totalAmount)}`).
         - Handle `<LoadingState />` and `<ErrorState onRetry={...} />`.
       - When `canViewRoutePulse` is true, render the **RoutePulse KPIs** section:
         - Responsive KPI grid (`grid gap-4 sm:grid-cols-2 lg:grid-cols-4`): Total Deliveries (`totalDeliveries`, subtitle with `IN_TRANSIT` count), Pending / Failed (`PENDING + ASSIGNED + FAILED`), Completion Rate (`completionRatePercent !== null ? `${completionRatePercent}%` : '—'`), Fleet Ready (`availableDrivers` / `activeDrivers` drivers, `activeVehicles` vehicles, `vehiclesInTransit` in transit).
         - **Deliveries Requiring Action** card (`actionNeededDeliveries`) linking to `/routepulse/deliveries/[id]` with `<StatusBadge>`, customer name, driver/vehicle or `"Unassigned"`, and failure reason when `FAILED`.
         - **Recent Deliveries** card (`recentDeliveries`) linking to `/routepulse/deliveries/[id]` and back to `/businessflow/sales-orders/[salesOrderId]` when permitted (`sales.order.view`).
         - Handle `<LoadingState />` and `<ErrorState onRetry={...} />`.
       - Ensure zero hardcoded demo values, clean dark/light token colors (`text-text-primary`, `text-text-secondary`, `divide-border`), and accessible semantic headings (`h2`/`h3`).

    AVOID: Fetching `/businessflow/dashboard` or `/routepulse/dashboard` unconditionally and hiding errors—that creates noisy 403 responses for Drivers, Sales Staff, and single-module managers.
    AVOID: Using `Number(inventoryValue).toLocaleString()` — use `formatMoneyDisplay()` from `@workspace/shared` so large aggregate sums never suffer JS float rounding!
    USE: `formatMoneyDisplay()` and existing `@workspace/ui` components (`Card`, `Badge`, `StatusBadge`, `LoadingState`, `EmptyState`, `ErrorState`, `PermissionGuard`, `Button`).
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
    pnpm --filter @workspace/web lint
  </verify>
  <done>
    Dashboard API helper and upgraded dashboard page compile and pass ESLint with zero errors or warnings.
  </done>
</task>

<task type="auto">
  <name>Add RTL test suite for operational dashboard page</name>
  <files>
    apps/web/src/test/dashboard-page.test.tsx
  </files>
  <action>
    Write Vitest + React Testing Library tests following `apps/web/src/test/routepulse-pages.test.tsx`.

    Steps:
    1. Owner (has `reports.businessflow.view`, `routepulse.report.view`, `audit.log.view`, `sales.order.view`, `routepulse.delivery.view`):
       - Asserts both `/businessflow/dashboard` and `/routepulse/dashboard` are fetched with `X-Company-Id`.
       - Asserts KPI numbers, formatted money (`formatMoneyDisplay`), low-stock alert items, action-needed deliveries, completion rate `80%`, and recent audit logs render.
       - Asserts stale `"Phase 3"` / `"Scheduled in Phase 3"` text is NOT present anywhere.
    2. Inventory Manager (`reports.businessflow.view` only, no `routepulse.report.view`):
       - Asserts `/businessflow/dashboard` IS fetched and BusinessFlow KPIs render.
       - Asserts `/routepulse/dashboard` is NOT fetched and RoutePulse KPI section is hidden.
    3. Delivery Manager (`routepulse.report.view` only, no `reports.businessflow.view`):
       - Asserts `/routepulse/dashboard` IS fetched and RoutePulse KPIs render (including `—` when `completionRatePercent` is `null`).
       - Asserts `/businessflow/dashboard` is NOT fetched and BusinessFlow KPI section is hidden.
    4. Driver (`routepulse.delivery.view` only, neither report permission):
       - Asserts neither dashboard endpoint is called.
       - Asserts workspace cards and `Deliveries` quick link render cleanly.
    5. Error & Empty states:
       - Mock `500` on `/businessflow/dashboard` and verify `<ErrorState>` renders with Retry button that triggers a re-fetch.
       - Mock empty `lowStockItems`, `recentSalesOrders`, `actionNeededDeliveries`, `recentDeliveries` and verify empty states render.
    6. Multi-company switch:
       - Verify clicking Company B button in Accessible Companies triggers `PATCH /companies/current` and refetches dashboard KPIs with Company B's `X-Company-Id`.
  </action>
  <verify>
    pnpm --filter @workspace/web test
  </verify>
  <done>
    All `@workspace/web` RTL tests (existing + new `dashboard-page.test.tsx`) pass cleanly.
  </done>
</task>

## Must-Haves
- [ ] Stale `"Phase 3"` placeholder removed from `/dashboard`
- [ ] BusinessFlow and RoutePulse KPI widgets are RBAC-gated at both query (`enabled`) and render levels
- [ ] Money aggregates rendered using `formatMoneyDisplay()` (no JS float conversion)
- [ ] Low-stock alerts, pending/failed deliveries, loading, empty, and error/retry states tested in RTL

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero regressions in `core-shell.test.tsx`, `businessflow-pages.test.tsx`, or `routepulse-pages.test.tsx`
