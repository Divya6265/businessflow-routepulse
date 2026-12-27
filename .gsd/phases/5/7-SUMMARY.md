---
phase: 5
plan: 7
completed_at: 2026-12-27T12:15:00Z
duration_minutes: 6
---

# Summary: Plan 5.7 — Backend Finance Dashboard (P&L, AR Summary & Aging Buckets)

## Results
- 2/2 tasks implemented (code, DTO, controller, service, and integration tests written)
- `@workspace/api` typecheck and ESLint passed cleanly with zero errors/warnings
- Live PostgreSQL vitest execution and git commits left to coordinator per invocation instructions (sandboxed subagent; no `git add` / `git commit` / `BypassSandbox`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implement FinanceDashboard DTO, Service, and Controller | Pending coordinator commit | Implemented & typecheck/lint passed |
| 2 | Write FinanceDashboard aggregation & tenant-isolation tests | Pending coordinator commit | Written & typecheck/lint passed (vitest pending coordinator run) |

## Deviations Applied
None — executed strictly within `files_modified` scope.

## Files Changed
- `apps/api/src/modules/finance/dashboard/finance-dashboard.dto.ts` — Created `FinanceDashboardQueryDto` via `createZodDto(FinanceDashboardQuerySchema)`.
- `apps/api/src/modules/finance/dashboard/finance-dashboard.service.ts` — Created `FinanceDashboardService` running sequential tenant-scoped PostgreSQL aggregations inside `runInTenantTransaction(companyId, ...)`:
  - `totalInvoiced` (`status IN ('ISSUED','PARTIALLY_PAID','PAID')`, filtered by `issueDate` when `from`/`to` provided)
  - `totalCollected` (`status = 'ACTIVE'`, filtered by `paymentDate` when `from`/`to` provided)
  - `totalRecordedExpenses` (`status = 'RECORDED'`, filtered by `expenseDate` when `from`/`to` provided)
  - `netProfitAccrual` & `netProfitCash` computed via `parseSignedMoneyToMinorUnits` / `formatSignedMinorUnitsToMoney` (`bigint`, zero JS floats, signed `NUMERIC(18,2)` support)
  - `profitBasisLabels`: `{ accrual: 'Total Invoiced − Recorded Expenses', cash: 'Total Collected − Recorded Expenses' }`
  - Point-in-time `arOutstanding`, `overdueCount`, `overdueAmount` across open `ISSUED`/`PARTIALLY_PAID` invoices where `total_amount > amount_paid`, using `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date`
  - `invoicesByStatus` grouped by stored status plus computed `OVERDUE` count
  - 5-bucket `arAging` (`current`, `days1To30`, `days31To60`, `days61To90`, `days90Plus`) via single SQL `CASE` aggregation
  - `topOverdueInvoices` (ordered `dueDate ASC, id ASC`, limited by `recentLimit`, computing `daysOverdue` and `amountDue` in SQL, left-joining tenant-scoped `salesOrders` for `salesOrderNumber`, mapped strictly to `InvoiceSummary`)
  - `recentPayments` (`ACTIVE` only, joined to tenant-scoped `invoices`, ordered `paymentDate DESC, createdAt DESC, id DESC`)
  - `recentExpenses` (non-`VOIDED`, joined to tenant-scoped `expenseCategories`, ordered `expenseDate DESC, createdAt DESC, id DESC`)
- `apps/api/src/modules/finance/dashboard/finance-dashboard.controller.ts` — Created `FinanceDashboardController` (`@Controller('finance/dashboard')`, `@ApiTags('Finance — Dashboard')`, `@Get()`, `@RequirePermissions('finance.report.view')`).
- `apps/api/src/test/integration/finance-dashboard.spec.ts` — Created live-PostgreSQL integration suite (`createTestRuntimeDatabaseService({ max: 1 })` + `resetTestDb()` + `FinanceDashboardSummarySchema.parse()` assertions) covering:
  1. Empty company returning `'0.00'` totals, zero counts/buckets, and empty arrays.
  2. Rich Company A + isolated Company B dataset verifying exclusions (`DRAFT`/`VOID` invoices, `VOIDED` payment, `DRAFT`/`VOIDED` expenses), negative `netProfitAccrual` (`'-20.00'`) and `netProfitCash` (`'-450.00'`), all 5 AR aging buckets, `topOverdueInvoices` ordering, `recentPayments`/`recentExpenses` rules, and zero cross-tenant bleed.
  3. Date-range filtering (`from`/`to`) narrowing P&L flows while keeping `arOutstanding`, `overdueCount`, `overdueAmount`, and `arAging` point-in-time, plus `recentLimit` enforcement.

## Verification
- `pnpm --filter @workspace/api typecheck`: Passed (exit code `0`, `tsc --noEmit` produced no errors).
- `pnpm --filter @workspace/api lint`: Passed (exit code `0`, `eslint src` produced no errors or warnings).
- `pnpm --filter @workspace/api test src/test/integration/finance-dashboard.spec.ts`: Pending coordinator execution against live PostgreSQL (`app_runtime`).

## Deferred / Out-of-Scope Notes
- `FinanceDashboardController` and `FinanceDashboardService` are not registered in a `FinanceModule` or `AppModule` yet (`apps/api/src/modules/finance/finance.module.ts` does not exist yet and `app.module.ts` is outside Plan 5.7 `files_modified`). Wire them in the module assembly plan (Plan 5.8).
