---
phase: 5
plan: 10
wave: 6
depends_on:
  - 9
files_modified:
  - apps/web/src/modules/finance/finance-dashboard-view.tsx
  - apps/web/src/app/(app)/finance/page.tsx
autonomous: true

must_haves:
  truths:
    - "/finance displays P&L KPIs with explicitly labeled Accrual Net Profit (Total Invoiced - Recorded Expenses) and Cash Net Profit (Total Collected - Recorded Expenses), plus negative-value formatting without JS floats"
    - "AR Outstanding, Overdue Count & Amount, 5-bucket AR Aging table, Top Overdue Invoices, Recent Payments, and Recent Expenses render with links to invoice details"
    - "Page enforces finance.report.view gating, period date-range filtering (from/to), and loading/empty/error retry states"
  artifacts:
    - "apps/web/src/modules/finance/finance-dashboard-view.tsx"
    - "apps/web/src/app/(app)/finance/page.tsx"
---

# Plan 5.10: Finance Overview & P&L Dashboard Page (/finance)

## Objective
Build the `/finance` Overview & P&L dashboard page and modular view component displaying tenant-scoped revenue, collections, AR outstanding, overdue aging buckets, clearly labeled accrual and cash net profit (supporting negative profit), date range filtering, and recent payments/expenses.

## Context
Load these files for context:
- apps/web/src/lib/finance-api.ts
- apps/web/src/lib/dashboard-api.ts
- apps/web/src/app/(app)/dashboard/page.tsx
- packages/shared/src/common/money.ts
- packages/ui/src/index.ts

## Tasks

<task type="auto">
  <name>Build modular FinanceDashboardView component</name>
  <files>
    apps/web/src/modules/finance/finance-dashboard-view.tsx
  </files>
  <action>
    Create `FinanceDashboardView` receiving `{ data, from, to, onDateRangeChange, onClearDates, canViewInvoices, canViewExpenses }`:
    1. Use `formatSignedMoneyDisplay` from `@workspace/shared` for `netProfitAccrual` / `netProfitCash` — format currency symbol cleanly BEFORE the number and after any minus sign (`val.startsWith('-') ? \`-$\${formatSignedMoneyDisplay(val).slice(1)}\` : \`$\${formatSignedMoneyDisplay(val)}\``, never `'$-20.00'`) — and `formatAggregateMoneyDisplay` from `../../lib/dashboard-api` for non-negative `NUMERIC(18,2)` sums. Zero `Number()`/`parseFloat()` conversion!
    2. Period filter bar using `@workspace/ui` `DatePicker` (or `Input type="date"` matching repo pages) for `From` and `To` + `Apply` / `Clear` buttons, with inline validation rejecting `from > to`.
    3. KPI cards grid (`sm:grid-cols-2 lg:grid-cols-4`):
       - Total Invoiced (subtitle: period range or "All time")
       - Total Collected (active payments)
       - AR Outstanding (subtitle: `${data.overdueCount} overdue · $${formatAggregateMoneyDisplay(data.overdueAmount)}`)
       - Recorded Expenses
       - Plus a 2-column P&L Profit row clearly distinguishing:
         - **Net Operating Profit (Accrual Basis)** — label from `data.profitBasisLabels.accrual` (`Total Invoiced − Recorded Expenses`), danger tone when string starts with `'-'`.
         - **Net Operating Profit (Cash Basis)** — label from `data.profitBasisLabels.cash` (`Total Collected − Recorded Expenses`), danger tone when string starts with `'-'`.
    4. AR Aging Summary card displaying all 5 buckets (`Current`, `1–30 Days`, `31–60 Days`, `61–90 Days`, `90+ Days`) with invoice count and exact formatted dollar balance.
    5. Top Overdue Invoices card linking each `invoiceNumber` to `/finance/invoices/${inv.id}` (when `canViewInvoices`, else plain text) and showing `daysOverdue` badge & balance due. Include `EmptyState` when zero overdue invoices.
    6. Two-column bottom row:
       - **Recent Payments** (invoice #, customer, method badge, payment date, amount, link to invoice)
       - **Recent Expenses** (expense #, vendor, category, status badge, date, amount, link to `/finance/expenses`)
    AVOID: Merging accrual and cash profit into one ambiguous "Profit" number or using JS `parseFloat` to format money strings.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>`FinanceDashboardView` compiles cleanly with strict types and exact decimal formatting.</done>
</task>

<task type="auto">
  <name>Create /finance App Router page with RBAC gating and states</name>
  <files>
    apps/web/src/app/(app)/finance/page.tsx
  </files>
  <action>
    Implement `'use client'` page at `apps/web/src/app/(app)/finance/page.tsx`:
    1. Check `canViewReport = permissions.includes('finance.report.view')`; if false, render a clean `ErrorState` / restricted-access card without firing `GET /finance/dashboard`.
    2. Manage `appliedFrom` and `appliedTo` state and fetch `useQuery({ queryKey: ['finance-dashboard', activeCompanyId, appliedFrom, appliedTo], enabled: Boolean(activeCompanyId && canViewReport), queryFn: () => getFinanceDashboard({ from: appliedFrom || undefined, to: appliedTo || undefined }) })`.
    3. Render `PageHeader` (`title="Finance Overview & P&L"`, quick action links to `/finance/invoices` and `/finance/expenses` gated on `finance.invoice.view` / `finance.expense.view`).
    4. Render `LoadingState`, `ErrorState` with `onRetry`, or `FinanceDashboardView`.
    5. Check `activeCompanyId` changes reset/refetch automatically via `queryKey`.
  </action>
  <verify>pnpm --filter @workspace/web typecheck && pnpm --filter @workspace/web lint</verify>
  <done>`/finance` page compiles cleanly with zero TypeScript or ESLint errors.</done>
</task>

## Must-Haves
- [ ] Accrual and cash net profit are clearly labeled and negative values render properly
- [ ] AR aging buckets, top overdue invoices, recent payments, and recent expenses display accurately
- [ ] Unauthorized users do not fire `/finance/dashboard` requests

## Success Criteria
- [ ] `@workspace/web` typecheck and lint pass
