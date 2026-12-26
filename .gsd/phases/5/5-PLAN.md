---
phase: 5
plan: 5
wave: 2
depends_on:
  - 1
  - 2
  - 3
files_modified:
  - apps/api/src/modules/finance/expenses/expenses.dto.ts
  - apps/api/src/modules/finance/expenses/expenses.service.ts
  - apps/api/src/modules/finance/expenses/expenses.controller.ts
  - apps/api/src/modules/finance/expenses/expenses.module.ts
  - apps/api/src/test/integration/finance-expenses.spec.ts
autonomous: true

must_haves:
  truths:
    - "Tenant-scoped expense_categories support CRUD with case-insensitive duplicate rejection (409) and soft deletion preserving historical expenses"
    - "Expenses follow DRAFT -> RECORDED -> VOIDED lifecycle with row locking, exact amount > 0 validation, and audit logging"
    - "Optional expense receipt uploads use FilesService.createPresignedExpenseReceiptUpload and reject cross-tenant or wrong-scope file attachments"
  artifacts:
    - "apps/api/src/modules/finance/expenses/expenses.service.ts"
    - "apps/api/src/modules/finance/expenses/expenses.controller.ts"
    - "apps/api/src/modules/finance/expenses/expenses.module.ts"
    - "apps/api/src/test/integration/finance-expenses.spec.ts"
---

# Plan 5.5: Backend Expenses & Expense Categories Module

## Objective
Implement the Expenses and Expense Categories sub-module inside `apps/api/src/modules/finance/expenses/`, including tenant-scoped category CRUD, expense lifecycle (`DRAFT → RECORDED → VOIDED`), optional receipt presign/attach via the generalized `FilesService`, audit logs, and `app_runtime` integration tests.

## Context
Load these files for context:
- packages/shared/src/finance/expenses.schema.ts
- apps/api/src/infrastructure/database/schema/finance.schema.ts
- apps/api/src/modules/files/files.service.ts
- apps/api/src/modules/audit-logs/audit-logs.service.ts

## Tasks

<task type="auto">
  <name>Implement ExpensesModule (DTOs, Service, Controller)</name>
  <files>
    apps/api/src/modules/finance/expenses/expenses.dto.ts
    apps/api/src/modules/finance/expenses/expenses.service.ts
    apps/api/src/modules/finance/expenses/expenses.controller.ts
    apps/api/src/modules/finance/expenses/expenses.module.ts
  </files>
  <action>
    1. `expenses.dto.ts`: Create `nestjs-zod` DTOs via `createZodDto(...)` for `ExpenseCategoryQueryDto`, `CreateExpenseCategoryDto`, `UpdateExpenseCategoryDto`, `ExpenseQueryDto`, `CreateExpenseDto`, `UpdateExpenseDto`, `VoidExpenseDto`, `PresignExpenseReceiptDto`, `AttachExpenseReceiptDto`.
    2. `expenses.service.ts`:
       - Expense Categories:
         - `listCategories(companyId, query)`: excludes `deletedAt IS NOT NULL`, filters `status`, `search`, paginated.
         - `createCategory(companyId, userId, input, ipAddress)`: maps `23505` to `409 CONFLICT` (`Expense category name already exists.`), audits `expense_category.created`.
         - `updateCategory(companyId, userId, id, input, ipAddress)`: rejects missing/deleted (`404`), maps duplicate name `23505` to `409`, audits `expense_category.updated`.
         - `deleteCategory(companyId, userId, id, ipAddress)`: soft-deletes (`deletedAt = new Date()`, `status = 'INACTIVE'`), preserving historical `expenses` FK references, audits `expense_category.deleted`.
       - Expenses:
         - `list(companyId, query)`: filters `status`, `categoryId`, `from`, `to`, `search` (on `expenseNumber`, `vendorName`, `description`), joins category name, includes boolean `hasReceipt` (or `receiptFileId`), paginated.
         - `getById(companyId, id)`: loads expense + category name; if `receiptFileId` set, calls `FilesService.getAuthorizedFile` + `FilesService.attachDownloadUrls` to return `receipt: { id, originalName, mimeType, fileSize, downloadUrl }`.
         - `create(companyId, userId, input, ipAddress)`: validates `categoryId` exists in `companyId`, `status = 'ACTIVE'`, `deletedAt IS NULL` (`404` otherwise); normalizes `amount` via `normalizeMoneyString`; generates `EXP-YYYYMMDD-XXXXXX` if omitted; inserts `DRAFT` expense; audits `expense.created`.
         - `update(companyId, userId, id, input, ipAddress)`: locks expense `FOR UPDATE`, requires `status === 'DRAFT'` (`409 INVALID_STATUS_TRANSITION`), re-validates category if changed, audits `expense.updated`.
         - `record(companyId, userId, id, ipAddress)`: locks expense `FOR UPDATE`, requires `status === 'DRAFT'` (`409`), sets `status = 'RECORDED'`, `recordedAt = new Date()`, audits `expense.recorded`.
         - `voidExpense(companyId, userId, id, input, ipAddress)`: locks expense `FOR UPDATE`, requires `status` in `['DRAFT', 'RECORDED']` (`409`), sets `status = 'VOIDED'`, `voidedAt = new Date()`, `voidReason`, audits `expense.voided`.
         - `presignReceipt(companyId, userId, id, input)`: validates expense exists in tenant and `status !== 'VOIDED'` (`409`), delegates to `this.filesService.createPresignedExpenseReceiptUpload(tx, { companyId, userId, expenseId: id, ...input })`.
         - `attachReceipt(companyId, userId, id, input, ipAddress)`: locks expense `FOR UPDATE`, validates `status !== 'VOIDED'` (`409`), fetches `file = await this.filesService.getAuthorizedFile(tx, companyId, input.fileId)`, checks `file.storageKey.startsWith(\`companies/\${companyId}/expenses/\${id}/receipt/\`)` (throws `403 PERMISSION_DENIED` or `422 VALIDATION_ERROR` on scope mismatch!), sets `receiptFileId = file.id`, audits `expense.receipt_attached`, returns updated detail with presigned download URL.
    3. `expenses.controller.ts` (`@Controller('finance')` with tags `Finance — Expenses`):
       - `GET /finance/expense-categories` (`finance.expense.view`)
       - `POST /finance/expense-categories` (`finance.category.manage`)
       - `PATCH /finance/expense-categories/:id` (`finance.category.manage`)
       - `DELETE /finance/expense-categories/:id` (`finance.category.manage`)
       - `GET /finance/expenses` (`finance.expense.view`)
       - `POST /finance/expenses` (`finance.expense.create`)
       - `GET /finance/expenses/:id` (`finance.expense.view`)
       - `PATCH /finance/expenses/:id` (`finance.expense.update`)
       - `POST /finance/expenses/:id/record` (`finance.expense.record`, `@HttpCode(200)`)
       - `POST /finance/expenses/:id/void` (`finance.expense.void`, `@HttpCode(200)`)
       - `POST /finance/expenses/:id/receipt/presign` (`finance.expense.update`)
       - `POST /finance/expenses/:id/receipt` (`finance.expense.update`, `@HttpCode(200)`)
    4. `expenses.module.ts`: imports `AuditLogsModule`, `FilesModule`; exports `ExpensesService`.
    AVOID: Hard-deleting expense categories (would break historical expenses), allowing edits after `RECORDED`, or accepting files outside `companies/${companyId}/expenses/${expenseId}/receipt/`.
  </action>
  <verify>pnpm --filter @workspace/api typecheck && pnpm --filter @workspace/api lint</verify>
  <done>ExpensesModule compiles cleanly with strict typing and lint pass.</done>
</task>

<task type="auto">
  <name>Write Expenses & Categories integration tests against app_runtime</name>
  <files>
    apps/api/src/test/integration/finance-expenses.spec.ts
  </files>
  <action>
    Test `ExpensesService` against live PostgreSQL (`createTestRuntimeDatabaseService({ max: 3 })` + `resetTestDb()`) with a stubbed `StorageService` (returning deterministic fake presigned upload/download URLs):
    - Category CRUD: create, case-insensitive duplicate rejected (`409`), update, soft-delete hides from list while historical expense keeps its category name readable.
    - Expense create rejects inactive/deleted/cross-tenant category (`404`).
    - Lifecycle: `DRAFT` edit succeeds; `record` transitions to `RECORDED`; editing a `RECORDED` expense fails (`409`); `voidExpense` works on `DRAFT` and `RECORDED`; voiding twice fails (`409`).
    - Receipt presign & attach: generates key prefixed `companies/${companyId}/expenses/${expenseId}/receipt/`, attaches successfully, `getById` returns `receipt.downloadUrl`; rejects attaching a delivery-proof scoped file or another expense's file (`422`/`403`) or Company B's file (`404`); rejects presign/attach on `VOIDED` expense (`409`).
    - Audit log entries exist for category and expense mutations including `expense.receipt_attached`.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/finance-expenses.spec.ts</verify>
  <done>All Expense & Category service, lifecycle, receipt scope check, and audit tests pass.</done>
</task>

## Must-Haves
- [ ] Expense categories enforce case-insensitive tenant uniqueness and safe soft deletion
- [ ] Expenses enforce `DRAFT -> RECORDED -> VOIDED` lifecycle and disallow mutating `RECORDED`/`VOIDED` amounts
- [ ] Receipt uploads validate company ownership and `companies/${companyId}/expenses/${expenseId}/receipt/` scope

## Success Criteria
- [ ] `finance-expenses.spec.ts` passes cleanly against live PostgreSQL (`app_runtime`)
- [ ] `@workspace/api` typecheck and lint pass
