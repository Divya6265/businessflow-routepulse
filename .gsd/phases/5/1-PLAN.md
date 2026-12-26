---
phase: 5
plan: 1
wave: 1
depends_on: []
files_modified:
  - packages/shared/src/common/enums.ts
  - packages/shared/src/common/money.ts
  - packages/shared/src/rbac/permissions.ts
  - packages/shared/src/rbac/system-roles.ts
  - packages/shared/src/finance/invoices.schema.ts
  - packages/shared/src/finance/payments.schema.ts
  - packages/shared/src/finance/expenses.schema.ts
  - packages/shared/src/finance/dashboard.schema.ts
  - packages/shared/src/index.ts
  - packages/shared/src/finance/finance.spec.ts
autonomous: true

must_haves:
  truths:
    - "All 15 finance.* RBAC permission keys are defined in PERMISSION_CATALOG using module.resource.action naming"
    - "Owner and Admin automatically hold all finance.* permissions; Accountant holds all 15 finance.* plus read-only operational/reporting permissions; Manager holds finance.*.view and finance.report.view only"
    - "Positive money validation rejects '0', '0.00', negative values, and >2 decimal places; signed aggregate money helpers format negative net profit without JS float math"
    - "All Finance Zod request/response schemas (invoices, payments, expenses, expense categories, dashboard) compile under Zod v4 and are re-exported from @workspace/shared"
  artifacts:
    - "packages/shared/src/finance/invoices.schema.ts"
    - "packages/shared/src/finance/payments.schema.ts"
    - "packages/shared/src/finance/expenses.schema.ts"
    - "packages/shared/src/finance/dashboard.schema.ts"
    - "packages/shared/src/finance/finance.spec.ts"
---

# Plan 5.1: Shared Finance Enums, RBAC Catalog, Money Helpers & Zod Contracts

## Objective
Define the shared domain contracts for Phase 5 Finance & Accounting in `@workspace/shared`: status/method enums, positive and signed `bigint` minor-unit money helpers, the 15 `finance.*` RBAC permissions, updated `Accountant` and `Manager` system role grants, Zod v4 request/response schemas for invoices, payments, expenses, expense categories, and the P&L/AR dashboard, plus unit tests.

## Context
Load these files for context:
- .gsd/SPEC.md (MVP v2.0 Phase 5 decisions)
- packages/shared/src/common/enums.ts
- packages/shared/src/common/money.ts
- packages/shared/src/rbac/permissions.ts
- packages/shared/src/rbac/system-roles.ts
- packages/shared/src/businessflow/orders.schema.ts
- packages/shared/src/businessflow/dashboard.schema.ts
- packages/shared/src/routepulse/deliveries.schema.ts
- packages/shared/src/index.ts

## Tasks

<task type="auto">
  <name>Add Finance enums, positive/signed bigint money helpers, and RBAC catalog updates</name>
  <files>
    packages/shared/src/common/enums.ts
    packages/shared/src/common/money.ts
    packages/shared/src/rbac/permissions.ts
    packages/shared/src/rbac/system-roles.ts
  </files>
  <action>
    1. In `packages/shared/src/common/enums.ts`, append Finance enums matching existing style:
       - `InvoiceStatusSchema = z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'])` (+ `InvoiceStatus`)
       - `InvoiceEffectiveStatusSchema = z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID', 'OVERDUE'])` (+ `InvoiceEffectiveStatus`)
       - `PaymentMethodSchema = z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'CHECK', 'OTHER'])` (+ `PaymentMethod`)
       - `PaymentStatusSchema = z.enum(['ACTIVE', 'VOIDED'])` (+ `PaymentStatus`)
       - `ExpenseStatusSchema = z.enum(['DRAFT', 'RECORDED', 'VOIDED'])` (+ `ExpenseStatus`)
       - `ExpenseCategoryStatusSchema = z.enum(['ACTIVE', 'INACTIVE'])` (+ `ExpenseCategoryStatus`)
    2. In `packages/shared/src/common/money.ts`, preserve all existing exports unchanged and add:
       - `PositiveMoneyStringSchema`: extends `MoneyStringSchema` with `.refine((v) => parseMoneyToMinorUnits(v) > 0n, 'Amount must be greater than 0.00')` (+ `PositiveMoneyString`)
       - `SIGNED_AGGREGATE_MONEY_REGEX = /^-?(0|[1-9]\d{0,15})(\.\d{2})$/`
       - `SignedAggregateMoneyStringSchema`: regex validator allowing negative P&L net profit up to `NUMERIC(18,2)`, rejecting `'-0.00'` via `.refine((v) => v !== '-0.00', 'Negative zero is not allowed')` (+ `SignedAggregateMoneyString`)
       - `parseSignedMoneyToMinorUnits(value: string): bigint` and `formatSignedMinorUnitsToMoney(minorUnits: bigint): string` (returns `'0.00'` when `minorUnits === 0n`) and `formatSignedMoneyDisplay(value: string): string` (pure string/bigint math, returns `'-12,345.67'` for negative, zero `Number()`/`parseFloat()`).
    3. In `packages/shared/src/rbac/permissions.ts`, append 15 `PERMISSION_CATALOG` entries under `module: 'finance'`:
       - `finance.invoice.view`, `finance.invoice.create`, `finance.invoice.update`, `finance.invoice.issue`, `finance.invoice.void`
       - `finance.payment.view`, `finance.payment.create`, `finance.payment.void`
       - `finance.expense.view`, `finance.expense.create`, `finance.expense.update`, `finance.expense.record`, `finance.expense.void`
       - `finance.category.manage`
       - `finance.report.view`
    4. In `packages/shared/src/rbac/system-roles.ts`:
       - Leave `owner` (`ALL_KEYS`) and `admin` (`ALL_KEYS.filter(k => k !== 'roles.permission.manage')`) dynamic so both automatically inherit all 15 `finance.*` keys.
       - Update `manager` to include `'finance.invoice.view'`, `'finance.payment.view'`, `'finance.expense.view'`, `'finance.report.view'` (read-only finance access; do NOT grant mutating finance keys).
       - Update `accountant` description to reflect full finance management and grant all 15 `finance.*` keys while preserving its existing read-only keys (`settings.company.view`, `notifications.notification.view`, `customers.customer.view`, `suppliers.supplier.view`, `sales.order.view`, `purchases.order.view`, `reports.businessflow.view`, `routepulse.delivery.view`, `routepulse.report.view`, `audit.log.view`).
    AVOID: Modifying existing permission keys or giving `sales_staff` any `finance.*` permission because `Sales Staff` must not access AR/expense records.
  </action>
  <verify>pnpm --filter @workspace/shared typecheck</verify>
  <done>Enums, money helpers, 15 `finance.*` permissions, and `Accountant`/`Manager` grants compile cleanly with strict typing.</done>
</task>

<task type="auto">
  <name>Create Finance Zod v4 schemas and re-export from package entry</name>
  <files>
    packages/shared/src/finance/invoices.schema.ts
    packages/shared/src/finance/payments.schema.ts
    packages/shared/src/finance/expenses.schema.ts
    packages/shared/src/finance/dashboard.schema.ts
    packages/shared/src/index.ts
  </files>
  <action>
    1. Create `packages/shared/src/finance/invoices.schema.ts`:
       - `InvoiceDateSchema` (`YYYY-MM-DD`, matching `OrderDateSchema`), `INVOICE_ELIGIBLE_SO_STATUSES = ['CONFIRMED', 'PROCESSING', 'PARTIALLY_DELIVERED', 'DELIVERED'] as const`
       - `InvoiceLineInputSchema`: `{ productVariantId?: uuid nullable optional, description (1..240), skuSnapshot?: string max 80 nullable optional, quantity (int >= 1), unitPrice: MoneyStringSchema, discountAmount: MoneyStringSchema default '0.00', taxAmount: MoneyStringSchema default '0.00' }` with `superRefine` enforcing `discount <= qty * unitPrice`
       - `CreateInvoiceSchema`: `{ customerId, invoiceNumber? (max 60), issueDate, dueDate, notes?, items: min 1 }` with `superRefine` enforcing `dueDate >= issueDate`
       - `CreateInvoiceFromSalesOrderLineSchema`: `{ salesOrderItemId: uuid, quantity: int >= 1, discountAmount?: MoneyStringSchema, taxAmount?: MoneyStringSchema }`
       - `CreateInvoiceFromSalesOrderSchema`: `{ salesOrderId: uuid, invoiceNumber?, issueDate, dueDate, notes?, items?: min 1 (reject duplicate salesOrderItemId via superRefine; if omitted, API invoices all remaining uninvoiced quantities) }` with `dueDate >= issueDate`
       - `UpdateInvoiceSchema`: partial `{ customerId?, issueDate?, dueDate?, notes?, items? }` requiring at least one field
       - `VoidInvoiceSchema`: `{ reason?: string trim max 500 nullable optional }`
       - `InvoiceQuerySchema`: `PaginationQuerySchema.extend({ status: InvoiceEffectiveStatusSchema.optional(), customerId?: uuid, salesOrderId?: uuid, from?: InvoiceDateSchema, to?: InvoiceDateSchema, sortBy: z.enum(['created_at', 'issue_date', 'due_date', 'invoice_number']).default('created_at') })`
       - Response schemas: `InvoiceItemSummarySchema`, `InvoicePaymentSummarySchema` (id, paymentNumber, amount, paymentDate, paymentMethod, reference, status, voidedAt, voidReason, createdAt), `InvoiceSummarySchema` (includes `status`, `effectiveStatus`, `isOverdue`, `amountPaid`, `amountDue`, `customerNameSnapshot`, `salesOrderId`, `salesOrderNumber` nullable), `InvoiceDetailSchema` (extends summary with `items`, `payments`, `customerEmailSnapshot`, `billingAddressSnapshot`, `voidReason`, `voidedAt`, `issuedAt`, `paidAt`), `InvoiceableSalesOrderItemSchema`, `InvoiceableSalesOrderSchema`
    2. Create `packages/shared/src/finance/payments.schema.ts`:
       - `CreatePaymentSchema`: `{ invoiceId: uuid, amount: PositiveMoneyStringSchema, paymentDate: InvoiceDateSchema, paymentMethod: PaymentMethodSchema, reference?: string max 120 nullable optional, notes?: string max 1000 nullable optional }`
       - `VoidPaymentSchema`: `{ reason?: string trim max 500 nullable optional }`
       - `PaymentQuerySchema`: `PaginationQuerySchema.extend({ invoiceId?: uuid, status?: PaymentStatusSchema, paymentMethod?: PaymentMethodSchema, from?: InvoiceDateSchema, to?: InvoiceDateSchema, sortBy: z.enum(['created_at', 'payment_date', 'payment_number']).default('created_at') })`
       - `PaymentSummarySchema`: `{ id, companyId, invoiceId, invoiceNumber, customerId, customerName, paymentNumber, amount, paymentDate, paymentMethod, reference, notes, status, voidedAt, voidReason, recordedBy, createdAt, updatedAt }`
    3. Create `packages/shared/src/finance/expenses.schema.ts`:
       - Reuse/export `ALLOWED_RECEIPT_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'] as const` and `MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024` (identical allowlist/cap to `ALLOWED_POD_MIME_TYPES` and `MAX_POD_FILE_BYTES`)
       - Expense Category schemas: `CreateExpenseCategorySchema`, `UpdateExpenseCategorySchema` (min 1 field), `ExpenseCategoryQuerySchema`, `ExpenseCategorySummarySchema`
       - Expense schemas: `CreateExpenseSchema` (`categoryId`, `expenseNumber?`, `vendorName`, `description`, `amount: PositiveMoneyStringSchema`, `expenseDate`, `reference?`, `notes?` — omit `receiptFileId` because receipt presign/attach follows entity creation), `UpdateExpenseSchema` (min 1 field), `VoidExpenseSchema`, `ExpenseQuerySchema` (status, categoryId, from, to, search, sortBy), `PresignExpenseReceiptSchema` (`fileName`, `mimeType`, `fileSize`), `AttachExpenseReceiptSchema` (`fileId: uuid`), `ExpenseReceiptFileSchema` (`id`, `originalName`, `mimeType`, `fileSize`, `downloadUrl`), `ExpenseSummarySchema`, `ExpenseDetailSchema` (with `receipt: ExpenseReceiptFileSchema.nullable()`)
    4. Create `packages/shared/src/finance/dashboard.schema.ts`:
       - `FinanceDashboardQuerySchema`: `{ from?: InvoiceDateSchema, to?: InvoiceDateSchema, recentLimit: z.coerce.number().int().min(1).max(10).default(5) }` with `superRefine` enforcing `from <= to` when both provided
       - `ArAgingBucketSchema`: `{ count: NonNegativeIntSchema, amount: AggregateMoneyStringSchema }`
       - `FinanceDashboardSummarySchema`: `{ periodFrom: string nullable, periodTo: string nullable, profitBasisLabels: { accrual: string, cash: string }, totalInvoiced, totalCollected, arOutstanding, overdueCount, overdueAmount, totalRecordedExpenses, netProfitAccrual: SignedAggregateMoneyStringSchema, netProfitCash: SignedAggregateMoneyStringSchema, invoicesByStatus: { DRAFT, ISSUED, PARTIALLY_PAID, PAID, VOID, OVERDUE }, arAging: { current, days1To30, days31To60, days61To90, days90Plus }, topOverdueInvoices: array, recentPayments: array, recentExpenses: array }`
       - Define a local `const NonNegativeIntSchema = z.number().int().min(0);` (not exported from `businessflow/dashboard.schema.ts`) and import `AggregateMoneyStringSchema` from `../businessflow/dashboard.schema`.
    5. Re-export all four finance schema modules from `packages/shared/src/index.ts`.
    AVOID: Using `Number` arithmetic for monetary validation or leaving `dueDate < issueDate` unchecked.
  </action>
  <verify>pnpm --filter @workspace/shared build</verify>
  <done>`@workspace/shared` compiles cleanly and emits JS + `.d.ts` exports for all Finance contracts.</done>
</task>

<task type="auto">
  <name>Write unit tests for Finance RBAC, money helpers, and Zod schemas</name>
  <files>
    packages/shared/src/finance/finance.spec.ts
  </files>
  <action>
    Write comprehensive Vitest unit tests covering:
    1. RBAC matrix assertions:
       - All 15 `finance.*` keys exist in `PERMISSION_KEYS` with no duplicates.
       - `owner` has all 15 `finance.*` keys; `admin` has all 15 `finance.*` keys.
       - `accountant` has all 15 `finance.*` keys + read-only `sales.order.view`, `purchases.order.view`, `customers.customer.view`, `suppliers.supplier.view`, `reports.businessflow.view`, and does NOT have `sales.order.create`, `purchases.order.create`, `roles.permission.manage`.
       - `manager` has `finance.invoice.view`, `finance.payment.view`, `finance.expense.view`, `finance.report.view`, and does NOT have any mutating `finance.*` keys (`create`/`update`/`issue`/`void`/`record`/`manage`).
       - `sales_staff` and `driver` have zero `finance.*` keys.
    2. Money helpers:
       - `PositiveMoneyStringSchema` accepts `'0.01'`, `'1234.56'`; rejects `'0'`, `'0.00'`, `'-5.00'`, `'10.999'`, `'abc'`.
       - `parseSignedMoneyToMinorUnits`, `formatSignedMinorUnitsToMoney`, `formatSignedMoneyDisplay` handle positive, zero, and negative values (e.g. `'-12345.67'` → `'-12,345.67'`, `0n` → `'0.00'`) with zero floating-point drift; `SignedAggregateMoneyStringSchema` rejects `'-0.00'`.
    3. Zod schemas (positive and negative cases):
       - `CreateInvoiceSchema` rejects `dueDate < issueDate`, empty `items`, and `discountAmount > qty * unitPrice`.
       - `CreateInvoiceFromSalesOrderSchema` rejects duplicate `salesOrderItemId` entries and allows omitted `items`.
       - `CreatePaymentSchema` rejects zero/negative `amount` and unknown `paymentMethod`.
       - `CreateExpenseSchema` rejects zero/negative `amount` and accepts valid payload without `receiptFileId`.
       - `FinanceDashboardQuerySchema` rejects `from > to` and `recentLimit > 10`.
       - `FinanceDashboardSummarySchema` accepts negative `netProfitAccrual` / `netProfitCash`.
  </action>
  <verify>pnpm --filter @workspace/shared test src/finance/finance.spec.ts && pnpm --filter @workspace/shared typecheck && pnpm --filter @workspace/shared lint</verify>
  <done>All unit tests, typecheck, and lint pass in `@workspace/shared`.</done>
</task>

## Must-Haves
- [ ] All 15 `finance.*` permissions and updated `Accountant` / `Manager` role definitions exist in `@workspace/shared`
- [ ] `PositiveMoneyStringSchema` and signed aggregate money helpers work with exact `bigint` arithmetic
- [ ] Finance Zod contracts build cleanly and pass unit tests including negative cases

## Success Criteria
- [ ] `pnpm --filter @workspace/shared build` succeeds
- [ ] `pnpm --filter @workspace/shared test src/finance/finance.spec.ts` passes
- [ ] `pnpm --filter @workspace/shared lint` passes
