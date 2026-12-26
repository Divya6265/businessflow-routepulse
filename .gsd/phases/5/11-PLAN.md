---
phase: 5
plan: 11
wave: 6
depends_on:
  - 9
files_modified:
  - apps/web/src/modules/finance/invoices/invoice-form-dialog.tsx
  - apps/web/src/modules/finance/invoices/create-invoice-from-so-dialog.tsx
  - apps/web/src/modules/finance/invoices/record-payment-dialog.tsx
  - apps/web/src/app/(app)/finance/invoices/page.tsx
  - apps/web/src/app/(app)/finance/invoices/[id]/page.tsx
autonomous: true

must_haves:
  truths:
    - "/finance/invoices supports filtering by status (including computed OVERDUE), customer, and search, plus standalone and Sales Order-linked invoice creation (auto-opening when ?salesOrderId= is present)"
    - "Create-from-SO dialog fetches remaining invoiceable quantities, supports partial allocation, and sends a dialog-scoped stable Idempotency-Key across retries"
    - "/finance/invoices/[id] renders invoice snapshots, computed effectiveStatus (OVERDUE), payments history, Issue (Idempotency-Key), Void (only when no active payments, with reason), Record Payment (Idempotency-Key), and Void Payment (with reason), all strictly RBAC-gated"
  artifacts:
    - "apps/web/src/modules/finance/invoices/invoice-form-dialog.tsx"
    - "apps/web/src/modules/finance/invoices/create-invoice-from-so-dialog.tsx"
    - "apps/web/src/modules/finance/invoices/record-payment-dialog.tsx"
    - "apps/web/src/app/(app)/finance/invoices/page.tsx"
    - "apps/web/src/app/(app)/finance/invoices/[id]/page.tsx"
---

# Plan 5.11: Finance Invoices List, Create Dialogs & Detail Page

## Objective
Build the Customer Invoices UI: standalone/edit draft invoice dialog (with exact `bigint` live preview), create-from-Sales-Order dialog (with remaining allocation & stable `Idempotency-Key`), record payment dialog (with stable `Idempotency-Key`), `/finance/invoices` list page, and `/finance/invoices/[id]` detail page covering full AR lifecycle and payments.

## Context
Load these files for context:
- apps/web/src/lib/finance-api.ts
- apps/web/src/lib/businessflow-api.ts
- apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
- apps/web/src/modules/businessflow/orders/sales-order-form-dialog.tsx
- packages/shared/src/common/money.ts
- packages/ui/src/index.ts

## Tasks

<task type="auto">
  <name>Create standalone InvoiceFormDialog and CreateInvoiceFromSoDialog components</name>
  <files>
    apps/web/src/modules/finance/invoices/invoice-form-dialog.tsx
    apps/web/src/modules/finance/invoices/create-invoice-from-so-dialog.tsx
  </files>
  <action>
    1. `invoice-form-dialog.tsx`:
       - Supports creating a standalone `DRAFT` invoice OR editing an existing `DRAFT` invoice (standalone: full line-item editing; SO-linked draft: dates & notes only with explanatory notice).
       - Loads active customers via `listCustomers({ status: 'ACTIVE', limit: 100 })` (gated on `customers.customer.view` — if missing, surface helpful message or allow fallback display on edit).
       - Dynamic line rows: `description`, optional `skuSnapshot`, `quantity`, `unitPrice`, `discountAmount`, `taxAmount`, Add/Remove row.
       - Live totals preview computed via `calculateOrderHeaderTotals` + `formatMoneyDisplay` from `@workspace/shared` inside `try/catch` (never JS floats!).
       - Validates `dueDate >= issueDate` and shows inline API error alert on failure.
       - Invalidates `['finance-invoices']`, `['finance-invoice', id]`, `['finance-dashboard']`.
    2. `create-invoice-from-so-dialog.tsx`:
       - Accepts `{ open, onOpenChange, initialSalesOrderId?, onCreated? }`.
       - Loads eligible sales orders (`listSalesOrders({ limit: 100 })` filtered to `INVOICE_ELIGIBLE_SO_STATUSES`, or uses `initialSalesOrderId` directly) and fetches `getInvoiceableSalesOrderItems(selectedSalesOrderId)`.
       - Displays each line with SKU, product name, ordered qty, already-invoiced qty, remaining qty, and editable invoice quantity (`0` to skip line, `1..remainingQty` to include; defaults to `remainingQty`).
       - Dialog-scoped stable `Idempotency-Key` (`useState(() => crypto.randomUUID())`), rotated only when dialog opens fresh or succeeds (reused verbatim on retry!).
       - Calls `createInvoiceFromSalesOrder`, invalidates `['finance-invoices']`, `['bf-sales-order', soId]`, `['finance-dashboard']`, invokes `onCreated(invoice)` so caller can navigate to `/finance/invoices/${invoice.id}`.
    AVOID: Using JS `parseFloat` for invoice totals preview or generating a new `Idempotency-Key` inside the click handler on every retry.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>Both invoice creation dialogs compile cleanly with exact `bigint` previews and stable idempotency keys.</done>
</task>

<task type="auto">
  <name>Create RecordPaymentDialog and /finance/invoices list page</name>
  <files>
    apps/web/src/modules/finance/invoices/record-payment-dialog.tsx
    apps/web/src/app/(app)/finance/invoices/page.tsx
  </files>
  <action>
    1. `record-payment-dialog.tsx`:
       - Receives `{ open, onOpenChange, invoice: { id, invoiceNumber, amountDue, totalAmount, amountPaid } }`.
       - Defaults `amount` to `invoice.amountDue`, `paymentDate` to today UTC ISO (`new Date().toISOString().slice(0, 10)`), `paymentMethod` to `'BANK_TRANSFER'`, optional `reference`, `notes`.
       - Validates client-side with `PositiveMoneyStringSchema` + `parseMoneyToMinorUnits(amount) <= parseMoneyToMinorUnits(invoice.amountDue)` (clear inline message before API call).
       - Dialog-scoped stable `Idempotency-Key` reused across retries until success.
       - Invalidates `['finance-invoice', invoice.id]`, `['finance-invoices']`, `['finance-payments']`, `['finance-dashboard']`.
    2. `apps/web/src/app/(app)/finance/invoices/page.tsx`:
       - Check `canView = permissions.includes('finance.invoice.view')`; if false, render restricted-access card without fetching.
       - Wrap `useSearchParams()` inside a `<React.Suspense>` boundary (Next.js App Router requirement for clean static/production build!).
       - Auto-open `CreateInvoiceFromSoDialog` when `?salesOrderId=<uuid>` is present and user has `finance.invoice.create`.
       - Filters: search input, status select (`All`, `DRAFT`, `ISSUED`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, `VOID`), pagination (`page`, `limit`).
       - Header actions gated by `<PermissionGuard required="finance.invoice.create">`: `Create from Sales Order` and `New Invoice`.
       - Table columns: `Invoice #` (link to `/finance/invoices/${id}`), `Customer`, `Sales Order #` (link if linked & user has `sales.order.view`), `Issue Date`, `Due Date`, `Status` (`<StatusBadge status={inv.effectiveStatus} />`), `Total`, `Balance Due`, `Action`.
       - Loading, empty, and error retry states.
    AVOID: Calling `useSearchParams()` without a `<Suspense>` boundary (breaks `next build` in Next 15).
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>`RecordPaymentDialog` and `/finance/invoices` compile cleanly with Suspense-wrapped search params.</done>
</task>

<task type="auto">
  <name>Create /finance/invoices/[id] detail page with issue, void, record & void payment flows</name>
  <files>
    apps/web/src/app/(app)/finance/invoices/[id]/page.tsx
  </files>
  <action>
    Implement full AR invoice detail view mirroring `sales-orders/[id]/page.tsx`:
    1. Guard read with `finance.invoice.view`; handle loading, error with retry, and missing invoice states.
    2. Header with `Invoice #`, `StatusBadge` showing `invoice.effectiveStatus` (shows `OVERDUE` cleanly when overdue), back button to `/finance/invoices`, and RBAC-gated actions:
       - `Edit Draft` (`DRAFT` + `finance.invoice.update`) → opens `InvoiceFormDialog`
       - `Issue Invoice` (`DRAFT` + `finance.invoice.issue`) → `ConfirmationDialog` using dialog-scoped stable `Idempotency-Key`
       - `Record Payment` (`ISSUED` or `PARTIALLY_PAID` + `finance.payment.create`) → opens `RecordPaymentDialog`
       - `Void Invoice` (`DRAFT` or `ISSUED` AND zero `ACTIVE` payments + `finance.invoice.void`) → `@workspace/ui` `Dialog` with optional `reason` `Textarea` and confirm/cancel buttons (do NOT pass custom inputs to `ConfirmationDialog`)
    3. Summary KPI row: Status (`effectiveStatus`), Issue Date, Due Date (highlighted red if `isOverdue`), Total Amount, Amount Paid, Balance Due.
    4. Banner when `isOverdue` (`This invoice is overdue...`) or `status === 'VOID'` (showing `voidReason` if present) or linked Sales Order link (`/businessflow/sales-orders/${salesOrderId}` gated on `sales.order.view`).
    5. Line Item Snapshots table + Subtotal / Discount / Tax / Total / Paid / Balance Due footer (all formatted with `formatMoneyDisplay`).
    6. Payments History table (payment #, date, method, reference, amount, status badge `ACTIVE`/`VOIDED`, void reason, and `Void Payment` button gated on `status === 'ACTIVE' && finance.payment.void` opening a `@workspace/ui` `Dialog` with optional `reason` `Textarea`).
    7. Invalidate `['finance-invoice', id]`, `['finance-invoices']`, `['finance-payments']`, `['finance-dashboard']`, and `['bf-sales-order', invoice.salesOrderId]` on mutations.
  </action>
  <verify>pnpm --filter @workspace/web typecheck && pnpm --filter @workspace/web lint</verify>
  <done>Invoice detail page compiles cleanly with full RBAC gating, idempotency keys, and payment reversal UI.</done>
</task>

## Must-Haves
- [ ] Standalone and Sales Order-linked partial invoicing work end-to-end in UI with exact `bigint` previews
- [ ] Stable `Idempotency-Key` reused across retries in from-SO, Issue, and Record Payment flows
- [ ] Void Invoice is hidden/disabled when active payments exist; Void Payment restores balance cleanly
- [ ] `useSearchParams()` is wrapped in `<Suspense>` for clean Next.js 15 production build

## Success Criteria
- [ ] `@workspace/web` typecheck and lint pass
