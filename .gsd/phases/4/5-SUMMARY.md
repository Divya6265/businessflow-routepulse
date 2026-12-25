---
phase: 4
plan: 5
completed_at: 2026-12-25T16:38:00Z
duration_minutes: 14
---

# Summary: Plan 4.5 — Unified Operational Dashboard UI & RTL Tests

## Results
- 2/2 tasks completed
- `@workspace/web` `typecheck`, `lint`, `test` (5/5 files, 29/29 tests), and `next build` (25/25 static pages) all passed with exit code 0
- Commits skipped: sandbox blocks `.git/index.lock` (per executor instructions; working tree holds all changes ready to commit outside sandbox)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create typed dashboard API helper (`dashboard-api.ts`) and upgrade `/dashboard` page UI | skipped (sandbox `.git/index.lock`) | ✅ |
| 2 | Add RTL test suite for operational dashboard (`dashboard-page.test.tsx`) | skipped (sandbox `.git/index.lock`) | ✅ |

## Files Changed
- `apps/web/src/lib/dashboard-api.ts` — Created typed API helpers `getBusinessFlowDashboard` and `getRoutePulseDashboard`, plus `formatAggregateMoneyDisplay` (delegates `NUMERIC(12, 2)` strings to `@workspace/shared`'s `formatMoneyDisplay` and formats `NUMERIC(18, 2)` sums via string grouping without JS float rounding).
- `apps/web/src/app/(app)/dashboard/page.tsx` — Upgraded from Phase 1 Core summary to unified operational dashboard:
  - Kept Core Platform summary cards (Active Company, Assigned Roles, Accessible Companies switcher).
  - Replaced stale RoutePulse `"Phase 3"` badge and `"Scheduled in Phase 3..."` text with `"Active"` badge and permission-gated shortcuts to `/routepulse/fleet` (`mode="any"` on `routepulse.driver.view` / `routepulse.vehicle.view`) and `/routepulse/deliveries` (`routepulse.delivery.view`).
  - Added subtle role-empty shortcut hint text in workspace cards when a user holds zero module shortcut permissions.
  - Gated TanStack Queries with `enabled` and tenant-scoped keys:
    - `['dashboard-businessflow', activeCompanyId]` (`reports.businessflow.view`)
    - `['dashboard-routepulse', activeCompanyId]` (`routepulse.report.view`)
    - `['dashboard-recent-audit', activeCompanyId]` (`audit.log.view`)
  - Added BusinessFlow KPIs section (`Active Products`, `Inventory Value`, `Low-Stock Alerts` with `Available ≤ ${lowStockThreshold} units`, `Confirmed Sales Value` with pending PO count), Low-Stock Alerts list linking to `/businessflow/inventory` with `Out of Stock` (`danger`) / `Low Stock` (`warning`) badges, and Recent Sales Orders list linking to `/businessflow/sales-orders/[id]` with `<StatusBadge>` and exact formatted totals.
  - Added RoutePulse KPIs section (`Total Deliveries`, `Pending / Failed`, `Completion Rate` with `—` when `null`, `Fleet Ready`), Deliveries Requiring Action queue linking to `/routepulse/deliveries/[id]` with failure reasons and `"Unassigned"` fallback, and Recent Deliveries linking back to `/businessflow/sales-orders/[salesOrderId]` only when `sales.order.view` is granted.
  - Included `<LoadingState>`, `<ErrorState onRetry={...}>`, and `<EmptyState>` states across all sections using semantic design tokens (`text-text-primary`, `text-text-secondary`, `text-warning`, `text-danger`, `divide-border`).
- `apps/web/src/test/dashboard-page.test.tsx` — Created 6 RTL tests covering:
  1. Owner (all dashboard & audit APIs fetched with `X-Company-Id`, large `NUMERIC(18, 2)` sum `$123,456,789,012.34`, low-stock/out-of-stock badges, `Available ≤ 10 units`, `80%` completion rate, failure reason, `"Unassigned"`, SO back-link, audit log item, absence of `"Phase 3"` / `"Scheduled in Phase 3"`).
  2. Inventory Manager (fetches only `/businessflow/dashboard`; skips `/routepulse/dashboard` and `/audit-logs`).
  3. Delivery Manager (fetches only `/routepulse/dashboard`; skips `/businessflow/dashboard`; renders `—` for `null` completion rate; renders SO number as plain text without `sales.order.view`).
  4. Driver (skips both dashboard endpoints and `/audit-logs`; renders workspace cards and `Deliveries` link only).
  5. Error (`500` on `/businessflow/dashboard`) with working Retry (`Try again`) and empty states (`Stock levels healthy`, `No recent sales orders`, `No deliveries need action`, `No recent deliveries`).
  6. Multi-company switch (`PATCH /companies/current` to `comp-b`, refetches both dashboards with `X-Company-Id: comp-b`, replaces Company A KPIs with Company B KPIs).

## Deviations Applied
- `[Rule 1 - Bug / Precision Safety]` `formatMoneyDisplay()` in `packages/shared/src/common/money.ts` enforces `MONEY_REGEX` (`NUMERIC(12, 2)`, max 10 integer digits), whereas `BusinessFlowDashboardSummarySchema` allows `AGGREGATE_MONEY_REGEX` (`NUMERIC(18, 2)`, up to 16 integer digits). Added `formatAggregateMoneyDisplay()` in `apps/web/src/lib/dashboard-api.ts` (avoiding out-of-scope edits to `packages/shared/**`) so `NUMERIC(12, 2)` values delegate to `formatMoneyDisplay()` and larger `NUMERIC(18, 2)` aggregate sums format accurately via string grouping without throwing or using JS floats.
- `[Rule 1 - Bug / UI Mapping]` Used `<Badge variant={isOutOfStock ? 'danger' : 'warning'}>` (`Out of Stock` / `Low Stock`) for low-stock alert rows because `<StatusBadge>`'s `STATUS_TONE_MAP` does not define `LOW_STOCK` / `OUT_OF_STOCK` (they would render as `neutral`).
- `[Rule 2 - Missing Critical]` Used `mode="any"` on the RoutePulse `Fleet` quick link (`['routepulse.driver.view', 'routepulse.vehicle.view']`) so single-permission fleet viewers still see the shortcut.
- `[Rule 1 - Test Fix]` During verification, fixed two test-only issues in `apps/web/src/test/dashboard-page.test.tsx`: replaced `metadata: {}` with `oldValues: null, newValues: null` to match `AuditLogItem`, and scoped the `SO-1001` link assertion to the `Recent Sales Orders` card since `SO-1001` is also linked in `Recent Deliveries` for Owner.
- `[Environment]` Skipped `git commit` because the sandbox blocks `.git/index.lock`.

## Verification
- `pnpm --filter @workspace/web typecheck` (`tsc --noEmit`): ✅ Passed (exit 0)
- `pnpm --filter @workspace/web lint` (`eslint src`): ✅ Passed (exit 0)
- `pnpm --filter @workspace/web test` (`vitest run`): ✅ Passed (5/5 files, 29/29 tests)
  - `src/test/auth-client.test.tsx`: 5/5 passed
  - `src/test/dashboard-page.test.tsx`: 6/6 passed
  - `src/test/businessflow-pages.test.tsx`: 5/5 passed
  - `src/test/routepulse-pages.test.tsx`: 8/8 passed
  - `src/test/core-shell.test.tsx`: 5/5 passed
- `pnpm --filter @workspace/web build` (`next build`): ✅ Passed (exit 0, Next.js 15.5.29, compiled in 16.9s, 25/25 static pages generated; `/dashboard` 5.02 kB / 298 kB First Load JS). Only warning: `"The Next.js plugin was not detected in your ESLint configuration"` (pre-existing).

## Deferred / Out-of-Scope Notes
- Consider widening `formatMoneyDisplay()` in `packages/shared/src/common/money.ts` (or adding an exported `formatAggregateMoneyDisplay()`) so `NUMERIC(18, 2)` aggregate formatting lives in `@workspace/shared` rather than `apps/web/src/lib/dashboard-api.ts`.
- Consider adding `LOW_STOCK` and `OUT_OF_STOCK` entries to `STATUS_TONE_MAP` in `packages/ui/src/components/status-badge.tsx`.
- Visual screenshot verification against a running API + PostgreSQL stack was not performed inside this unit/RTL plan (deferred to E2E / live host verification).
- Commit changes outside the sandbox once `.git/index.lock` is writable.
