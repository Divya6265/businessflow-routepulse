---
phase: 5
plan: 11
completed_at: 2026-12-27T13:05:00Z
duration_minutes: 15
---

# Summary: Finance Invoices List, Create Dialogs & Detail Page

## Results
- 3/3 tasks completed
- All static checks (`typecheck` and `lint`) passed with exit code 0
- Git commits deferred to coordinator per coordinator instructions

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create standalone `InvoiceFormDialog` and `CreateInvoiceFromSoDialog` components | Pending (coordinator) | ✅ |
| 2 | Create `RecordPaymentDialog` and `/finance/invoices` list page | Pending (coordinator) | ✅ |
| 3 | Create `/finance/invoices/[id]` detail page with issue, void, record & void payment flows | Pending (coordinator) | ✅ |

## Deviations Applied
- [Rule 2 - Missing Critical] Added invalidation of `['fin-invoices']` alongside `['finance-invoices']` in invoice/payment mutations so the existing Sales Order detail page (`apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx`, which queries `['fin-invoices', { salesOrderId: soId }]`) stays fresh after creating/editing/issuing/voiding invoices or recording/voiding payments.
- [Rule 2 - Missing Critical] Validated `?salesOrderId=` query parameter against UUID format before auto-opening `CreateInvoiceFromSoDialog` and fetching `invoiceable-items`, preventing malformed API calls.
- [Rule 2 - Missing Critical] Added `sales.order.view` RBAC check in `CreateInvoiceFromSoDialog` (allowing `?salesOrderId=` flows without requiring `sales.order.view`), `customers.customer.view` gating for the customer filter on `/finance/invoices`, and current-customer fallback option when editing a standalone draft whose customer is no longer `ACTIVE`.

## Files Changed
- `apps/web/src/modules/finance/invoices/invoice-form-dialog.tsx` - Standalone draft create/edit dialog with dynamic lines, `calculateOrderHeaderTotals` + `formatMoneyDisplay` exact `bigint` live preview, SO-linked draft edit mode (dates/notes only with notice), `customers.customer.view` gating with edit snapshot fallback, and `dueDate >= issueDate` validation.
- `apps/web/src/modules/finance/invoices/create-invoice-from-so-dialog.tsx` - SO-linked invoice creation dialog loading `INVOICE_ELIGIBLE_SO_STATUSES` orders and `getInvoiceableSalesOrderItems`, supporting partial line allocation (`0` to skip, `1..remainingQty`), and sending a dialog-scoped stable `Idempotency-Key` reused across retries until success.
- `apps/web/src/modules/finance/invoices/record-payment-dialog.tsx` - Payment recording dialog defaulting to full `amountDue`, today UTC ISO, and `BANK_TRANSFER`; validates with `PositiveMoneyStringSchema` + `bigint` `<= amountDue` check and uses a dialog-scoped stable `Idempotency-Key`.
- `apps/web/src/app/(app)/finance/invoices/page.tsx` - `/finance/invoices` list page guarded by `finance.invoice.view`, `<React.Suspense>` around `useSearchParams()`, auto-open `CreateInvoiceFromSoDialog` for `?salesOrderId=<uuid>`, search/status (`OVERDUE` included)/customer filters, pagination, RBAC-gated creation actions, and loading/empty/error retry states.
- `apps/web/src/app/(app)/finance/invoices/[id]/page.tsx` - `/finance/invoices/[id]` detail page with `effectiveStatus` badge, KPI summary row, overdue/void/SO-link banners, snapshot & notes card, line item snapshots and totals footer, payments history table, and RBAC-gated Edit Draft, Issue (`ConfirmationDialog` + stable `Idempotency-Key`), Record Payment, Void Invoice (`Dialog` + optional `reason` `Textarea`, hidden when active payments exist), and Void Payment (`Dialog` + optional `reason` `Textarea`).

## Verification
- `pnpm --filter @workspace/web typecheck` (after Task 1): ✅ Exit code 0 (`tsc --noEmit`, 32s; only pre-existing sandbox `.npmrc` EPERM warning)
- `pnpm --filter @workspace/web typecheck` (after Tasks 2-3): ✅ Exit code 0 (`tsc --noEmit`, 10m55s; only pre-existing sandbox `.npmrc` EPERM warning)
- `pnpm --filter @workspace/web lint` (after Tasks 2-3): ✅ Exit code 0 (`eslint src`, 59s; only pre-existing sandbox `.npmrc` EPERM warning)

## Deferred
- Query key alignment in `apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx` (`['fin-invoices', { salesOrderId: soId }]` → `['finance-invoices', ...]`): out of Plan 5.11 scope; mitigated in the interim by also invalidating `['fin-invoices']`.
- Live browser screenshot / Playwright E2E verification and `next build` check: outside Plan 5.11's sandbox verification commands and deferred to the Phase 5 integration/E2E wave.
