---
phase: 5
plan: 4
completed_at: 2026-12-27T05:34:00Z
status: ready_for_coordinator_test_and_commit
---

# Summary: Plan 5.4 — Backend Invoices Module (AR, SO Allocation & Lifecycle)

## Results
- 3/3 tasks authored and verified with `typecheck` and `lint` in sandbox (exit code 0)
- Per coordinator instruction, `git add`, `git commit`, and `BypassSandbox: true` commands were not executed inside this subagent. Integration tests (`finance-invoices.spec.ts`) and per-task commits are ready for the coordinator to run.

## Tasks Completed (Authored — Pending Coordinator Test Run & Commit)
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Add one-way invoice reader hook on SalesOrdersService & Controller | pending coordinator | Authored & typechecked |
| 2 | Implement InvoicesModule (DTOs, Service, Controller) | pending coordinator | Authored, typechecked & linted |
| 3 | Write Invoices integration & concurrency tests against app_runtime | pending coordinator | Authored, typechecked & linted (ready for vitest) |

## Deviations Applied
- `[Rule 2 - Missing Critical]` Also blocked changing `customerId` on a sales-order-linked `DRAFT` invoice in `InvoicesService.update()` (`409 CONFLICT`) to preserve consistency with the linked Sales Order's customer.
- Per coordinator instruction (subagent unsandboxed permission prompts time out), skipped `git add`/`git commit` and unsandboxed `vitest` execution; left exact clean diff ready for coordinator.

## Files Changed
- `apps/api/src/modules/businessflow/orders/sales-orders.service.ts` — Added `SalesOrderInvoiceReader`, `invoiceReader`, `registerInvoiceReader()`, and `listInvoices(companyId, orderId)` (404 when SO missing in tenant, returns `[]` if unregistered).
- `apps/api/src/modules/businessflow/orders/sales-orders.controller.ts` — Added `GET :id/invoices` guarded by `@RequirePermissions('sales.order.view', 'finance.invoice.view')`.
- `apps/api/src/modules/finance/invoices/invoices.dto.ts` — Created `nestjs-zod` DTOs: `InvoiceQueryDto`, `CreateInvoiceDto`, `CreateInvoiceFromSalesOrderDto`, `UpdateInvoiceDto`, `VoidInvoiceDto`.
- `apps/api/src/modules/finance/invoices/invoices.service.ts` — Implemented `InvoicesService` (`OnModuleInit` reader registration, UTC dynamic `OVERDUE`, `list`, `listBySalesOrder`, `getById`, `getInvoiceableSalesOrderItems`, `create`, `createFromSalesOrder` with `FOR UPDATE` lock + exact `bigint` penny-conserving final chunk allocation + `Idempotency-Key`, `update`, `issue` with `Idempotency-Key` and `> 0` / non-empty guards, `voidInvoice` guarding against `ACTIVE` payments and `amountPaid > 0`, audit logs for all mutations).
- `apps/api/src/modules/finance/invoices/invoices.controller.ts` — Implemented `InvoicesController` (`/finance/invoices/...`) and `InvoiceableSalesOrdersController` (`/finance/sales-orders/:salesOrderId/invoiceable-items`) with RBAC `@RequirePermissions` and `@ApiHeader('Idempotency-Key')`.
- `apps/api/src/modules/finance/invoices/invoices.module.ts` — Wired `IdempotencyModule`, `AuditLogsModule`, `BusinessFlowModule`; exported `InvoicesService` (one-way dependency, zero circular imports).
- `apps/api/src/test/integration/finance-invoices.spec.ts` — Integration & concurrency tests against `createTestRuntimeDatabaseService({ max: 5 })` and `resetTestDb()` covering standalone snapshot/totals/date guard, SO status gating, partial allocation penny conservation & over-invoice guard, concurrent `Promise.allSettled` race, `Idempotency-Key` replay & payload mismatch, `$0.00` issue guard, draft/SO-linked/issued update guards, void guard with active payment & SO freeing after void, UTC computed `OVERDUE`, `SalesOrdersService.listInvoices` reader hook & tenant isolation, and audit logs.

## Verification
- `pnpm --filter @workspace/api typecheck`: ✅ Passed (exit code 0, 25s)
- `pnpm --filter @workspace/api lint`: ✅ Passed (exit code 0, 12s)
- `git status --short`: Only plan-scoped files modified/added (+ `4-SUMMARY.md`)
- `pnpm --filter @workspace/api exec vitest run src/test/integration/finance-invoices.spec.ts`: ⏳ Pending coordinator run (requires `%LOCALAPPDATA%\swc` cache outside sandbox)

## Coordinator Next Steps
1. Run: `pnpm --filter @workspace/api exec vitest run src/test/integration/finance-invoices.spec.ts`
2. Commit per task (3 atomic commits):
   - Task 1: `sales-orders.service.ts`, `sales-orders.controller.ts` → `feat(phase-5): add one-way invoice reader hook on sales orders`
   - Task 2: `apps/api/src/modules/finance/invoices/` → `feat(phase-5): implement finance invoices module`
   - Task 3: `apps/api/src/test/integration/finance-invoices.spec.ts` → `test(phase-5): add invoices integration and concurrency tests`
3. Note: `InvoicesModule` is not yet mounted in `FinanceModule`/`AppModule` (deferred to the Finance module wiring plan per Plan 5.4 scope).
