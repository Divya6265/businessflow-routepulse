---
phase: 5
plan: 9
completed_at: 2026-12-27T12:43:30Z
duration_minutes: 15
---

# Summary: Plan 5.9 — Web Finance API Client, Navigation, Shell Tests & Sales Order Integration

## Results
- 3/3 tasks completed
- All verifications passed (`typecheck`, `core-shell.test.tsx`, `lint`)
- Commits intentionally skipped per coordinator instructions (coordinator will run tests/build and commit)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create typed `finance-api.ts` client | pending coordinator | ✅ |
| 2 | Add collapsible Finance navigation group and update `core-shell.test.tsx` | pending coordinator | ✅ |
| 3 | Wire linked invoices card and Create Invoice action on Sales Order detail page | pending coordinator | ✅ |

## Deviations Applied
None — executed as planned.

Notes:
- Per coordinator instructions, `git add` / `git commit` were not executed and sandbox was not bypassed; commits are left for the coordinator.
- `idempotencyKey` on `createInvoiceFromSalesOrder`, `issueInvoice`, and `recordPayment` is typed as optional (`idempotencyKey?: string`) to match the existing `businessflow-api.ts` / `routepulse-api.ts` convention and backend `@ApiHeader({ name: 'Idempotency-Key', required: false })` contracts.
- Re-exported both `uploadFileToPresignedUrl` and `PaginatedResult` from `./routepulse-api` to avoid duplication.

## Files Changed
- `apps/web/src/lib/finance-api.ts` - Created typed Finance API client covering invoices (including `from-sales-order`, `issue`, `void`, `invoiceable-items`), payments (`list`, `get`, `record`, `void`), expense categories (`list`, `create`, `update`, `delete`), expenses (`list`, `get`, `create`, `update`, `record`, `void`, `presignReceipt`, `attachReceipt`), and `getFinanceDashboard`, preserving decimal strings and forwarding `Idempotency-Key`.
- `apps/web/src/modules/core/navigation.ts` - Added Lucide icons (`DollarSign`, `FileText`, `Receipt`), collapsible `Finance` nav group (`Overview & P&L`, `Invoices`, `Expenses`) with `finance.*` permission gating, `FINANCE_ROUTE_TITLES`, and dynamic `/finance/invoices/` detail breadcrumbs.
- `apps/web/src/test/core-shell.test.tsx` - Added RBAC assertions ensuring Driver and Sales Staff cannot see Finance links, Accountant/Manager sees all three Finance links and can toggle `aria-expanded`, and breadcrumb assertions for `/finance`, `/finance/invoices`, `/finance/invoices/inv-123`, and `/finance/expenses`.
- `apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx` - Added `INVOICE_ELIGIBLE_STATUSES`, permission-gated `listInvoices` query (`finance.invoice.view`), and `Invoices & Billing` card with RBAC-gated `Create Invoice` shortcut (`/finance/invoices?salesOrderId=...`), restricted/loading/error/empty states, and linked invoices table with `<StatusBadge status={inv.effectiveStatus} />`.

## Verification
- `pnpm --filter @workspace/web typecheck`: ✅ Passed (exit 0)
- `pnpm --filter @workspace/web test src/test/core-shell.test.tsx`: ✅ Passed (1 file, 5/5 tests)
- `pnpm --filter @workspace/web lint`: ✅ Passed (exit 0)
