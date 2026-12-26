---
phase: 5
plan: 12
wave: 6
depends_on:
  - 9
files_modified:
  - apps/web/src/modules/finance/expenses/expense-category-dialog.tsx
  - apps/web/src/modules/finance/expenses/expense-form-dialog.tsx
  - apps/web/src/app/(app)/finance/expenses/page.tsx
autonomous: true

must_haves:
  truths:
    - "/finance/expenses provides accessible Expenses and Categories tabs matching existing Fleet/Inventory tab conventions"
    - "Users with finance.expense.create/update can create/edit DRAFT expenses, upload optional receipt attachments via presign -> PUT -> attach, and download receipts via presigned URL"
    - "Users with finance.expense.record/void can record (DRAFT -> RECORDED) and void (with reason) expenses; category create/edit/delete actions are strictly gated on finance.category.manage"
  artifacts:
    - "apps/web/src/modules/finance/expenses/expense-category-dialog.tsx"
    - "apps/web/src/modules/finance/expenses/expense-form-dialog.tsx"
    - "apps/web/src/app/(app)/finance/expenses/page.tsx"
---

# Plan 5.12: Finance Expenses & Categories Page (/finance/expenses)

## Objective
Build the `/finance/expenses` page with accessible `Expenses` and `Categories` tabs, create/edit dialogs, seamless S3/MinIO receipt upload (`presign → PUT → attach`) and download links, record/void lifecycle confirmation dialogs, and strict RBAC gating.

## Context
Load these files for context:
- apps/web/src/lib/finance-api.ts
- packages/shared/src/finance/expenses.schema.ts
- packages/shared/src/common/money.ts
- packages/ui/src/index.ts

## Tasks

<task type="auto">
  <name>Create ExpenseCategoryDialog and ExpenseFormDialog (with receipt upload)</name>
  <files>
    apps/web/src/modules/finance/expenses/expense-category-dialog.tsx
    apps/web/src/modules/finance/expenses/expense-form-dialog.tsx
  </files>
  <action>
    1. `expense-category-dialog.tsx`:
       - Create or edit category (`name`, `description`, `status` select `'ACTIVE' | 'INACTIVE'` on edit).
       - Handles `409` duplicate name error inline inside dialog alert.
       - Invalidates `['finance-expense-categories']`.
    2. `expense-form-dialog.tsx`:
       - Create or edit `DRAFT` expense (`categoryId` select loaded from `listExpenseCategories({ status: 'ACTIVE', limit: 100 })`, `vendorName`, `description`, `amount` validated with `PositiveMoneyStringSchema`, `expenseDate`, `reference`, `notes`).
       - Optional receipt `<input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" />`: validates `file.size <= MAX_RECEIPT_FILE_BYTES` and allowed MIME type client-side before upload.
       - On submit:
         - Calls `createExpense(...)` (or `updateExpense(...)` on edit).
         - If a receipt file was chosen, runs `presignExpenseReceipt(expense.id, { fileName: file.name, mimeType: file.type, fileSize: file.size })` → `uploadFileToPresignedUrl(uploadUrl, file)` → `attachExpenseReceipt(expense.id, { fileId: presign.file.id })`.
         - Note: if expense creation succeeds but receipt upload fails, show clear warning toast and invalidate list so the user can retry uploading the receipt from the row action without creating a duplicate expense!
       - Invalidates `['finance-expenses']`, `['finance-dashboard']`.
    AVOID: Silently swallowing upload failures or using non-existent `@workspace/ui` `Tabs` component.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>Both expense & category dialogs compile cleanly with strict typing and graceful upload failure handling.</done>
</task>

<task type="auto">
  <name>Create /finance/expenses page with Expenses & Categories tabs and lifecycle actions</name>
  <files>
    apps/web/src/app/(app)/finance/expenses/page.tsx
  </files>
  <action>
    1. Guard read with `canViewExpenses = permissions.includes('finance.expense.view')`; if false, render restricted-access card without fetching.
    2. Accessible tab switcher (`role="tablist"`, `role="tab"`, `aria-selected`) switching between `Expenses` and `Categories`.
    3. **Expenses Tab:**
       - Filters: search, status (`All`, `DRAFT`, `RECORDED`, `VOIDED`), category select, date range (`from`, `to`), pagination.
       - `New Expense` button gated on `finance.expense.create`.
       - Table columns: `Expense #`, `Date`, `Vendor`, `Category`, `Description`, `Amount` (`formatMoneyDisplay`), `Status` (`<StatusBadge status={exp.status} />`), `Receipt` (`View / Download` button fetching `getExpense(id)` and opening `receipt.downloadUrl` in new tab, OR `Attach Receipt` file trigger gated on `status !== 'VOIDED' && finance.expense.update`), `Actions`:
         - `Edit` (`DRAFT` + `finance.expense.update`)
         - `Record` (`DRAFT` + `finance.expense.record`) → `ConfirmationDialog`
         - `Void` (`DRAFT` or `RECORDED` + `finance.expense.void`) → `@workspace/ui` `Dialog` with optional `reason` `Textarea` and confirm/cancel buttons
       - Loading, empty, and error retry states.
    4. **Categories Tab:**
       - `New Category` button gated on `finance.category.manage`.
       - Table columns: `Name`, `Description`, `Status` (`<StatusBadge>`), `Actions` (`Edit`, `Delete` soft-delete confirm dialog gated on `finance.category.manage`).
       - Read-only `Manager` sees categories table without create/edit/delete buttons.
    5. Invalidate `['finance-expenses']`, `['finance-expense-categories']`, and `['finance-dashboard']` on mutations.
  </action>
  <verify>pnpm --filter @workspace/web typecheck && pnpm --filter @workspace/web lint</verify>
  <done>`/finance/expenses` compiles cleanly with Expenses & Categories tabs, receipt upload/download, and RBAC gating.</done>
</task>

## Must-Haves
- [ ] Accessible `Expenses` and `Categories` tabs render with clean loading, empty, and error states
- [ ] Receipt upload flow (`presign -> PUT -> attach`) and download work cleanly without duplicate expense creation on upload error
- [ ] Record, Void, and Category management actions obey strict RBAC permissions

## Success Criteria
- [ ] `@workspace/web` typecheck and lint pass
