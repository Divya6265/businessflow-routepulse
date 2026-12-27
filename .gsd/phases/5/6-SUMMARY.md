---
phase: 5
plan: 6
completed_at: 2026-12-27T11:42:30Z
status: implemented_pending_coordinator_test_and_commit
---

# Summary: Plan 5.6 — Backend Payments Module (Idempotency, Row Locking & Concurrency)

## Results
- 2/2 tasks implemented in main workspace.
- `pnpm --filter @workspace/api typecheck` and `pnpm --filter @workspace/api lint` passed cleanly (exit code 0).
- Live PostgreSQL integration suite (`finance-payments.spec.ts`) and git commits are deferred to the coordinator per coordinator instructions (no `BypassSandbox`, no `git add`/`git commit` inside subagent).

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implement `PaymentsModule` (DTOs, Service, Controller, Module) | pending coordinator | ✅ Implemented, typecheck & lint passed |
| 2 | Write `finance-payments.spec.ts` (lifecycle, concurrency, idempotency, void reversal, audit, isolation) | pending coordinator | ✅ Written, typecheck & lint passed (live DB run pending coordinator) |

## Deviations Applied
- [Rule 2 - Missing Critical] Added `try/catch` around `parseMoneyToMinorUnits(input.amount)` in `PaymentsService.record` to return `AppError('VALIDATION_ERROR', 422, ...)` if called directly with invalid/non-positive decimal strings outside the Zod pipe.
- [Rule 2 - Missing Critical] Wrapped `PaymentsService.record` with `extractPgError` mapping PostgreSQL `23505` unique collisions (generated `payment_number`) to `AppError('CONFLICT', 409, ...)`, matching `InvoicesService`.
- [Rule 2 - Missing Critical] Joined `invoices` on the `COUNT(*)` query in `PaymentsService.list` so `search` predicates referencing `invoices.invoiceNumber` and `invoices.customerNameSnapshot` execute correctly.
- [Rule 2 - Missing Critical] Added cross-tenant isolation and `list()` filtering/search/pagination test cases to `finance-payments.spec.ts` alongside the 8 planned scenarios.

## Files Changed
- `apps/api/src/modules/finance/payments/payments.dto.ts` — `nestjs-zod` DTOs (`PaymentQueryDto`, `CreatePaymentDto`, `VoidPaymentDto`).
- `apps/api/src/modules/finance/payments/payments.service.ts` — Tenant-scoped `list`, `getById`, `record` (idempotency + `SELECT ... FOR UPDATE` + exact bigint balance validation + `payment.recorded` audit log), and `voidPayment` (consistent invoice→payment lock order + SQL `SUM(ACTIVE)` recomputation + `payment.voided` audit log).
- `apps/api/src/modules/finance/payments/payments.controller.ts` — `@Controller('finance/payments')` endpoints protected by `finance.payment.view`, `finance.payment.create`, and `finance.payment.void` with optional `Idempotency-Key` header and `@HttpCode(200)` on void.
- `apps/api/src/modules/finance/payments/payments.module.ts` — Imports `IdempotencyModule` and `AuditLogsModule`; exports `PaymentsService`.
- `apps/api/src/test/integration/finance-payments.spec.ts` — Live PostgreSQL integration, concurrency race, exact-split concurrency, idempotency replay/mismatch, void reversal, double-void rejection, invoice-void unlock, audit log, list filter/search, and cross-tenant isolation tests.

## Verification
- `Select-String -Path "packages\shared\src\**\*.ts" -Pattern "finance\.payment"`: ✅ Confirmed `finance.payment.view`, `finance.payment.create`, `finance.payment.void` exist in `packages/shared/src/rbac/permissions.ts` and `system-roles.ts` (exit code 0).
- `pnpm --filter @workspace/api typecheck`: ✅ Passed (`tsc --noEmit`, exit code 0).
- `pnpm --filter @workspace/api lint`: ✅ Passed (`eslint src`, exit code 0).
- `pnpm --filter @workspace/api test src/test/integration/finance-payments.spec.ts`: ⏳ Pending coordinator execution (live PostgreSQL / sandbox restriction).

## Deferred / Notes for Coordinator
- Run `pnpm --filter @workspace/api test src/test/integration/finance-payments.spec.ts` against live PostgreSQL (`app_runtime`).
- Commit the task changes (`payments.dto.ts`, `payments.service.ts`, `payments.controller.ts`, `payments.module.ts`, `finance-payments.spec.ts`, and `.gsd/phases/5/6-SUMMARY.md`).
- Module registration in `FinanceModule` / `AppModule` was intentionally left untouched as it is out of scope for Plan 5.6 (`files_modified`).
