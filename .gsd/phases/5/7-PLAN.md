---
phase: 5
plan: 7
wave: 3
depends_on:
  - 4
  - 5
files_modified:
  - apps/api/src/modules/finance/dashboard/finance-dashboard.dto.ts
  - apps/api/src/modules/finance/dashboard/finance-dashboard.service.ts
  - apps/api/src/modules/finance/dashboard/finance-dashboard.controller.ts
  - apps/api/src/test/integration/finance-dashboard.spec.ts
autonomous: true

must_haves:
  truths:
    - "GET /api/v1/finance/dashboard returns tenant-scoped SQL aggregations with zero JS floating-point arithmetic"
    - "Accrual net profit (Total Invoiced - Recorded Expenses) and Cash net profit (Total Collected - Recorded Expenses) are both explicitly labeled and support negative values"
    - "AR aging buckets (current, 1-30, 31-60, 61-90, 90+ days) and overdue count/amount are computed accurately in UTC across open ISSUED and PARTIALLY_PAID invoices"
  artifacts:
    - "apps/api/src/modules/finance/dashboard/finance-dashboard.service.ts"
    - "apps/api/src/modules/finance/dashboard/finance-dashboard.controller.ts"
    - "apps/api/src/test/integration/finance-dashboard.spec.ts"
---

# Plan 5.7: Backend Finance Dashboard (P&L, AR Summary & Aging Buckets)

## Objective
Build the Finance Dashboard controller and service (`GET /api/v1/finance/dashboard`) executing sequential tenant-scoped PostgreSQL aggregations for P&L (explicitly distinguishing accrual vs cash basis), AR outstanding balance, overdue count/amount, 5-bucket AR aging, top overdue invoices, recent payments, and recent expenses.

## Context
Load these files for context:
- packages/shared/src/finance/dashboard.schema.ts
- packages/shared/src/common/money.ts
- apps/api/src/infrastructure/database/schema/finance.schema.ts
- apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.service.ts
- apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.controller.ts

## Tasks

<task type="auto">
  <name>Implement FinanceDashboard DTO, Service, and Controller</name>
  <files>
    apps/api/src/modules/finance/dashboard/finance-dashboard.dto.ts
    apps/api/src/modules/finance/dashboard/finance-dashboard.service.ts
    apps/api/src/modules/finance/dashboard/finance-dashboard.controller.ts
  </files>
  <action>
    Mirror `BusinessFlowDashboardService` and `BusinessFlowDashboardController`:
    1. `finance-dashboard.dto.ts`: `export class FinanceDashboardQueryDto extends createZodDto(FinanceDashboardQuerySchema) {}`.
    2. `finance-dashboard.service.ts`: Execute all queries sequentially inside `this.databaseService.runInTenantTransaction(companyId, async (tx) => ...)`:
       - Define SQL UTC today constant `sql\`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date\``.
       - Date filters:
         - `totalInvoiced`: sum `invoices.totalAmount::numeric(18,2)` where `status IN ('ISSUED','PARTIALLY_PAID','PAID')` + optional `issueDate >= from` / `<= to`.
         - `totalCollected`: sum `payments.amount::numeric(18,2)` where `status = 'ACTIVE'` + optional `paymentDate >= from` / `<= to`.
         - `totalRecordedExpenses`: sum `expenses.amount::numeric(18,2)` where `status = 'RECORDED'` + optional `expenseDate >= from` / `<= to`.
         - Compute `netProfitAccrual` and `netProfitCash` in PostgreSQL via `formatSignedMinorUnitsToMoney(parseMoneyToMinorUnits(invoiced) - parseMoneyToMinorUnits(expenses))` or SQL `(a - b)::numeric(18,2)::text` — zero JS floats! Wait: since `totalInvoiced`/`totalCollected`/`totalRecordedExpenses` are `NUMERIC(18,2)`, use `parseSignedMoneyToMinorUnits` + `formatSignedMinorUnitsToMoney` in `bigint` (handles arbitrarily huge `NUMERIC(18,2)` cleanly without overflowing `NUMERIC(12,2)` bounds!).
       - Open AR & Overdue (point-in-time across open `ISSUED` / `PARTIALLY_PAID` invoices where `total_amount > amount_paid`):
         - `arOutstanding`: sum `(total_amount - amount_paid)::numeric(18,2)`
         - `overdueCount` & `overdueAmount`: filtered by `due_date < todayUtc`
       - `invoicesByStatus`: group counts by `status` + separate `OVERDUE` computed count.
       - `arAging`: single SQL aggregation using `CASE WHEN due_date >= todayUtc THEN 'current' WHEN (todayUtc - due_date) BETWEEN 1 AND 30 THEN 'days1To30' WHEN (todayUtc - due_date) BETWEEN 31 AND 60 THEN 'days31To60' WHEN (todayUtc - due_date) BETWEEN 61 AND 90 THEN 'days61To90' ELSE 'days90Plus' END` computing `COUNT(*)::int` and `COALESCE(SUM(total_amount - amount_paid), 0)::numeric(18,2)::text`.
       - `topOverdueInvoices`: top `recentLimit` open overdue invoices ordered by `dueDate ASC`, `id ASC`, computing `daysOverdue` directly in SQL as `sql<number>\`((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date - \${invoices.dueDate})::int\``.
       - `recentPayments`: top `recentLimit` `ACTIVE` payments joined to `invoices`, ordered by `paymentDate DESC`, `createdAt DESC`.
       - `recentExpenses`: top `recentLimit` non-`VOIDED` expenses joined to `expenseCategories`, ordered by `expenseDate DESC`, `createdAt DESC`.
       - Include `profitBasisLabels: { accrual: 'Total Invoiced − Recorded Expenses', cash: 'Total Collected − Recorded Expenses' }`.
    3. `finance-dashboard.controller.ts`: `@Controller('finance/dashboard')`, `@ApiTags('Finance — Dashboard')`, `@Get()`, `@RequirePermissions('finance.report.view')`.
    AVOID: Including `DRAFT` or `VOID` invoices in `totalInvoiced`, `VOIDED` payments in `totalCollected`, or `DRAFT`/`VOIDED` expenses in `totalRecordedExpenses`.
  </action>
  <verify>pnpm --filter @workspace/api typecheck && pnpm --filter @workspace/api lint</verify>
  <done>FinanceDashboard controller, DTO, and service compile cleanly with strict typing.</done>
</task>

<task type="auto">
  <name>Write FinanceDashboard aggregation & tenant-isolation tests</name>
  <files>
    apps/api/src/test/integration/finance-dashboard.spec.ts
  </files>
  <action>
    Against live PostgreSQL (`createTestRuntimeDatabaseService({ max: 1 })` + `resetTestDb()`):
    1. Empty company returns all `'0.00'` totals, zero counts, zero aging buckets, and empty arrays.
    2. Seed Company A with:
       - `DRAFT` invoice (`500.00`) — must be excluded from `totalInvoiced`, `arOutstanding`, `arAging`
       - `VOID` invoice (`300.00`) — must be excluded from `totalInvoiced`, `arOutstanding`
       - `ISSUED` invoice (`100.00`, due today + 5 days → `current`)
       - `PARTIALLY_PAID` invoice (`200.00`, active payment `50.00`, due today − 10 days → `days1To30`, remaining `150.00`)
       - `ISSUED` invoice (`80.00`, due today − 45 days → `days31To60`)
       - `ISSUED` invoice (`60.00`, due today − 75 days → `days61To90`)
       - `ISSUED` invoice (`40.00`, due today − 120 days → `days90Plus`)
       - `VOIDED` payment (`99.00`) — must be excluded from `totalCollected`
       - `RECORDED` expense (`500.00`) — intentionally greater than `totalInvoiced` (`480.00`) to prove negative `netProfitAccrual === '-20.00'` and `netProfitCash === '-450.00'`!
       - `DRAFT` expense (`999.00`) and `VOIDED` expense (`888.00`) — must be excluded from `totalRecordedExpenses`
       - Seed Company B with distinct invoice/payment/expense totals and verify zero bleed into Company A summary.
    3. Verify date range filtering (`from`/`to`) narrows `totalInvoiced`, `totalCollected`, and `totalRecordedExpenses` accurately while `arOutstanding`/`arAging` stay point-in-time across open invoices.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/finance-dashboard.spec.ts</verify>
  <done>All Finance dashboard aggregation, negative net profit, AR aging bucket, date range, and tenant isolation tests pass.</done>
</task>

## Must-Haves
- [ ] All dashboard metrics use exact SQL / `bigint` arithmetic (no JS floats)
- [ ] `DRAFT`, `VOID`, and `VOIDED` records are strictly excluded from revenue/expense KPIs
- [ ] Negative net profit (`accrual` and `cash`) and all 5 AR aging buckets are empirically verified

## Success Criteria
- [ ] `finance-dashboard.spec.ts` passes cleanly against live PostgreSQL (`app_runtime`)
- [ ] `@workspace/api` typecheck and lint pass
