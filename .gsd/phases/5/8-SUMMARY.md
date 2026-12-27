---
phase: 5
plan: 8
completed_at: 2026-12-27T12:27:00Z
duration_minutes: 5
---

# Summary: Plan 5.8 — Wire FinanceModule into AppModule, Seed RBAC & Supertest Security Suite

## Results
- All 3 tasks implemented and verified for compilation, strict typing, and lint compliance.
- Per coordinator instructions, `git add` / `git commit`, `db:seed` (already executed in Wave 1), and live PostgreSQL `vitest` runs were left to the coordinator (no `BypassSandbox: true` calls used).

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create `FinanceModule` and register it in `AppModule` (one-way dependency on `BusinessFlowModule`, no `forwardRef`) | Pending coordinator commit | Implemented; `build` passed |
| 2 | Write Supertest integration suite `finance-security.spec.ts` covering unauthenticated 401s, Company A vs B isolation, cross-tenant file attach denial, `X-Company-Id` spoofing, RBAC matrix (`Owner`, `Admin`, `Accountant`, `Manager`, `Sales Staff`), `Idempotency-Key` replay/mismatch, concurrent payment race, and OpenAPI path coverage | Pending coordinator commit | Implemented; `typecheck` & `lint` passed; `vitest` pending coordinator run |
| 3 | Run `@workspace/api` typecheck and lint verification | Pending coordinator commit | `typecheck` & `lint` passed; full `vitest` suite pending coordinator run |

## Deviations Applied
None — executed as planned, with coordinator-directed handoff of `git`, `db:seed`, and live PostgreSQL `vitest` execution.

Implementation notes:
- `apps/api/src/test/integration/finance-security.spec.ts` stubs `StorageService` and `MailService` via `Test.createTestingModule(...).overrideProvider(...)` so no external MinIO or Mailpit service is needed during HTTP security tests, while leaving `AppModule` and `create-test-app.ts` untouched.
- Tests are split into two `describe` blocks (each initializing and closing its own NestJS app instance) so each instance stays well under the production `ThrottlerGuard` limit (`120` req / `60s`) without disabling throttling.
- For `POST /api/v1/finance/invoices/:id/issue` idempotency mismatch testing, the test reuses the same `Idempotency-Key` against a second invoice `:id` because `InvoicesService.issue` hashes `{ id }` as `requestPayload`.

## Files Changed
- `apps/api/src/modules/finance/finance.module.ts` — New top-level module importing `InvoicesModule`, `PaymentsModule`, and `ExpensesModule`, registering `FinanceDashboardController` and `FinanceDashboardService`, and exporting the three sub-modules.
- `apps/api/src/app.module.ts` — Imported and registered `FinanceModule` alongside `BusinessFlowModule` and `RoutePulseModule`.
- `apps/api/src/test/integration/finance-security.spec.ts` — New Supertest integration suite covering auth (`401`), tenant isolation (`404`/`403 TENANT_ACCESS_DENIED`), cross-tenant receipt attachment (`404`), RBAC matrix (`Owner`, `Admin`, `Accountant`, `Manager`, `Sales Staff` including `GET /businessflow/sales-orders/:id/invoices`), `Idempotency-Key` replay/mismatch (`409 DUPLICATE_IDEMPOTENCY_KEY`), concurrent overpayment race (`[201, 409]`), and OpenAPI document paths.

## Verification
- `pnpm --filter @workspace/api build`: Passed (exit code 0, `nest build` completed cleanly with no circular dependencies).
- `pnpm --filter @workspace/api typecheck`: Passed (exit code 0, `tsc --noEmit`).
- `pnpm --filter @workspace/api lint`: Passed (exit code 0, `eslint src`).
- `pnpm --filter @workspace/api db:seed`: Skipped (already run in Wave 1; coordinator to re-run if needed).
- `pnpm --filter @workspace/api test src/test/integration/finance-security.spec.ts`: Pending coordinator run (requires sandbox bypass for PostgreSQL).
- `pnpm --filter @workspace/api test`: Pending coordinator run (requires sandbox bypass for PostgreSQL).
