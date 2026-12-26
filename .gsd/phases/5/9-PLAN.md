---
phase: 5
plan: 9
wave: 5
depends_on:
  - 1
  - 3
  - 8
files_modified:
  - apps/web/src/lib/finance-api.ts
  - apps/web/src/modules/core/navigation.ts
  - apps/web/src/test/core-shell.test.tsx
  - apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
autonomous: true

must_haves:
  truths:
    - "Typed finance-api.ts exposes all invoice, payment, expense, category, receipt presign/attach, and dashboard helpers with Idempotency-Key support"
    - "Expandable Finance sidebar section lists Overview & P&L (/finance), Invoices (/finance/invoices), and Expenses (/finance/expenses) with strict RBAC permission gating"
    - "Sales Order detail page displays linked Finance invoices (gated on finance.invoice.view) and a Create Invoice action linking to /finance/invoices?salesOrderId=... for eligible orders"
  artifacts:
    - "apps/web/src/lib/finance-api.ts"
    - "apps/web/src/modules/core/navigation.ts"
    - "apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx"
---

# Plan 5.9: Web Finance API Client, Navigation, Shell Tests & Sales Order Integration

## Objective
Create the typed `finance-api.ts` client for `@workspace/web`, add the collapsible RBAC-gated `Finance` section to `navigation.ts` with breadcrumbs, update `core-shell.test.tsx`, and wire linked invoices + a "Create Invoice" shortcut onto the BusinessFlow Sales Order detail page.

## Context
Load these files for context:
- apps/web/src/lib/api-client.ts
- apps/web/src/lib/routepulse-api.ts
- apps/web/src/lib/dashboard-api.ts
- apps/web/src/modules/core/navigation.ts
- apps/web/src/test/core-shell.test.tsx
- apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx

## Tasks

<task type="auto">
  <name>Create typed finance-api.ts client</name>
  <files>
    apps/web/src/lib/finance-api.ts
  </files>
  <action>
    Mirror `apps/web/src/lib/routepulse-api.ts` using `apiRequest`, `apiRequestPaginated`, `uploadFileToPresignedUrl` (re-export from `./routepulse-api` rather than duplicating!), and `@workspace/shared` types:
    - Invoices: `listInvoices`, `getInvoice`, `createInvoice`, `createInvoiceFromSalesOrder(input, idempotencyKey)`, `updateInvoice`, `issueInvoice(id, idempotencyKey)`, `voidInvoice(id, input?)`, `getInvoiceableSalesOrderItems(salesOrderId)`
    - Payments: `listPayments`, `getPayment`, `recordPayment(input, idempotencyKey)`, `voidPayment(id, input?)`
    - Expense Categories: `listExpenseCategories`, `createExpenseCategory`, `updateExpenseCategory`, `deleteExpenseCategory`
    - Expenses: `listExpenses`, `getExpense`, `createExpense`, `updateExpense`, `recordExpense`, `voidExpense`, `presignExpenseReceipt`, `attachExpenseReceipt`
    - Dashboard: `getFinanceDashboard(query?)`
    - Re-export `uploadFileToPresignedUrl` from `./routepulse-api` (or keep a shared import path) so callers use a single PUT upload helper.
    AVOID: Dropping `idempotencyKey` from `createInvoiceFromSalesOrder`, `issueInvoice`, or `recordPayment`, or converting decimal strings to JS `number`.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>`finance-api.ts` compiles cleanly with strict typing.</done>
</task>

<task type="auto">
  <name>Add collapsible Finance navigation group and update core-shell.test.tsx</name>
  <files>
    apps/web/src/modules/core/navigation.ts
    apps/web/src/test/core-shell.test.tsx
  </files>
  <action>
    1. In `apps/web/src/modules/core/navigation.ts`:
       - Import Lucide icons `DollarSign` (or `TrendingUp`), `FileText`, `Receipt`.
       - Append collapsible `finance` group (`collapsible: true`, `defaultOpen: true`, `label: 'Finance'`):
         - `{ id: 'fin-overview', label: 'Overview & P&L', href: '/finance', requiredPermissions: 'finance.report.view' }`
         - `{ id: 'fin-invoices', label: 'Invoices', href: '/finance/invoices', requiredPermissions: 'finance.invoice.view' }`
         - `{ id: 'fin-expenses', label: 'Expenses', href: '/finance/expenses', requiredPermissions: 'finance.expense.view' }`
       - Add `FINANCE_ROUTE_TITLES` (`/finance`: `'Overview & P&L'`, `/finance/invoices`: `'Invoices'`, `/finance/expenses`: `'Expenses'`).
       - In `getBreadcrumbsForPath(pathname)`, handle exact `FINANCE_ROUTE_TITLES` and dynamic `/finance/invoices/` detail breadcrumbs (`Finance` → `Invoices` → `Invoice Details`).
    2. In `apps/web/src/test/core-shell.test.tsx`:
       - Assert `Driver` and `Sales Staff` do NOT see `Overview & P&L`, `Invoices`, or `Expenses`.
       - Assert `Accountant` and `Manager` (with `finance.report.view`, `finance.invoice.view`, `finance.expense.view`) see all three Finance links and can toggle the collapsible `Finance` section (`aria-expanded`).
       - Assert `getBreadcrumbsForPath` returns expected Finance breadcrumbs for `/finance`, `/finance/invoices`, `/finance/invoices/inv-123`, and `/finance/expenses`.
  </action>
  <verify>pnpm --filter @workspace/web test src/test/core-shell.test.tsx</verify>
  <done>`core-shell.test.tsx` passes with Finance navigation RBAC and breadcrumb assertions.</done>
</task>

<task type="auto">
  <name>Wire linked invoices card and Create Invoice action on Sales Order detail page</name>
  <files>
    apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
  </files>
  <action>
    Mirror the existing `Fulfillment & Deliveries` card on `sales-orders/[id]/page.tsx`:
    1. Define `INVOICE_ELIGIBLE_STATUSES = new Set(['CONFIRMED', 'PROCESSING', 'PARTIALLY_DELIVERED', 'DELIVERED'])`.
    2. Add `const canViewInvoices = permissions.includes('finance.invoice.view');`.
    3. Query `listInvoices({ salesOrderId: soId, limit: 50 })` gated on `enabled: Boolean(activeCompanyId && soId && canViewInvoices)`.
    4. Render an `Invoices & Billing` card below `Fulfillment & Deliveries`:
       - Header button `Create Invoice` linking to `/finance/invoices?salesOrderId=${order.id}` when `INVOICE_ELIGIBLE_STATUSES.has(order.status)` and gated by `<PermissionGuard required="finance.invoice.create">`.
       - When `!canViewInvoices`, show clean read-restricted copy matching the Deliveries card style.
       - Table columns: `Invoice #` (link to `/finance/invoices/${inv.id}`), `Issue Date`, `Due Date`, `Status` (`<StatusBadge status={inv.effectiveStatus} />`), `Total`, `Balance Due`, and `View` button.
       - Handle loading, error with retry, and empty state cleanly.
    AVOID: Calling `/finance/invoices` when `!canViewInvoices` (would trigger unnecessary 403 errors for `Sales Staff`).
  </action>
  <verify>pnpm --filter @workspace/web typecheck && pnpm --filter @workspace/web lint</verify>
  <done>Sales Order detail page compiles cleanly with linked invoices card and RBAC-gated Create Invoice action.</done>
</task>

## Must-Haves
- [ ] `finance-api.ts` supports all Finance endpoints including `Idempotency-Key`
- [ ] Expandable `Finance` nav group gates links cleanly on `finance.*` permissions
- [ ] Sales Order detail page displays linked invoices and "Create Invoice" shortcut for eligible orders without firing unauthorized calls

## Success Criteria
- [ ] `core-shell.test.tsx` passes
- [ ] `@workspace/web` typecheck and lint pass
