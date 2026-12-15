---
phase: 2
plan: 11
wave: 7
depends_on: ["10"]
files_modified:
  - apps/web/src/modules/businessflow/catalog/category-dialog.tsx
  - apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx
  - apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx
  - apps/web/src/app/(app)/businessflow/categories/page.tsx
  - apps/web/src/app/(app)/businessflow/products/page.tsx
  - apps/web/src/app/(app)/businessflow/products/[id]/page.tsx
  - apps/web/src/modules/businessflow/partners/partner-dialog.tsx
  - apps/web/src/app/(app)/businessflow/customers/page.tsx
  - apps/web/src/app/(app)/businessflow/suppliers/page.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Categories (/businessflow/categories), Customers (/businessflow/customers), and Suppliers (/businessflow/suppliers) implement DataTable, search/status filtering, Zod-validated create/edit dialogs, and ConfirmationDialog deletes gated by PermissionGuard"
    - "Products (/businessflow/products) supports creating simple products (auto-internal default variant) and multi-variant products (explicit single active default variant) via CreateProductSchema"
    - "Product Detail (/businessflow/products/[id]) displays product info, variants table with Default indicator, Set Default action, Add/Edit Variant dialog, and forces selecting an active replacementDefaultVariantId before deleting or deactivating the current default variant"
  artifacts:
    - "apps/web/src/app/(app)/businessflow/categories/page.tsx, products/page.tsx, products/[id]/page.tsx, customers/page.tsx, suppliers/page.tsx"
    - "apps/web/src/modules/businessflow/catalog/*.tsx and partners/partner-dialog.tsx"
  key_links:
    - "All list filters use sentinel value 'ALL' in Radix SelectInput (never empty string '')"
    - "Variant deactivation/deletion dialog enforces replacementDefaultVariantId selection matching backend 409 DEFAULT_VARIANT_REQUIRED rules"
---

# Plan 2.11: Catalog & Partners UI Pages (`Categories`, `Products & Variants`, `Customers`, `Suppliers`) (`apps/web`)

## Objective
Build the BusinessFlow Catalog and Partners operational pages in `apps/web`: `/businessflow/categories`, `/businessflow/products`, `/businessflow/products/[id]`, `/businessflow/customers`, and `/businessflow/suppliers` using `@workspace/ui`, `@workspace/shared` schemas, React Hook Form, and TanStack Query, including full simple vs multi-variant creation and atomic default-variant replacement UI.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-004`, `DECISION-008`)
- `docs/03-design/DESIGN.md` (§6, §7, §10, §10A.2, §13, §14)
- `.gsd/phases/2/RESEARCH.md` (§3, §4.2)
- `apps/web/src/lib/businessflow-api.ts`
- `apps/web/src/app/(app)/team/page.tsx`

## Tasks

<task type="auto">
  <name>Implement Categories (/businessflow/categories), Customers (/businessflow/customers), and Suppliers (/businessflow/suppliers)</name>
  <files>
    apps/web/src/modules/businessflow/catalog/category-dialog.tsx
    apps/web/src/app/(app)/businessflow/categories/page.tsx
    apps/web/src/modules/businessflow/partners/partner-dialog.tsx
    apps/web/src/app/(app)/businessflow/customers/page.tsx
    apps/web/src/app/(app)/businessflow/suppliers/page.tsx
  </files>
  <action>
    Implement the Categories, Customers, and Suppliers CRUD list pages and modal dialogs (`DESIGN.md` §6.1, §6.2, §6.4).

    Steps:
    1. Create `category-dialog.tsx` (`CreateCategorySchema` / `UpdateCategorySchema` with `zodResolver`): fields for `name`, `description` (`Textarea`), optional `parentId` (`SelectInput` excluding self and descendants when editing, using `'NONE'` sentinel mapped to `null`), and `status`.
    2. Create `/businessflow/categories/page.tsx`: `PageHeader` with `PermissionGuard` (`products.category.create`), `FilterPanel` (`SearchInput` + `SelectInput` status filter using `'ALL'` sentinel), sortable `DataTable`, `Pagination`, edit action (`products.category.update`), delete `ConfirmationDialog` (`products.category.delete`), loading/empty/error states, and toast feedback.
    3. Create `partner-dialog.tsx` supporting `'customer' | 'supplier'` modes (`CreateCustomerSchema` / `CreateSupplierSchema`): `name`, `email`, `phone`, `billingAddress`/`shippingAddress` (for customers) or `address` (for suppliers), and `status`.
    4. Create `/businessflow/customers/page.tsx` and `/businessflow/suppliers/page.tsx` gated by `customers.customer.*` and `suppliers.supplier.*` permissions with soft-delete `ConfirmationDialog` explaining that historical orders remain preserved.

    AVOID: Passing `""` as a Radix `<SelectInput>` option value (throws runtime error in `@radix-ui/react-select`).
    USE: Non-empty sentinels (`'ALL'`, `'NONE'`) translated cleanly in handlers.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>Categories, Customers, and Suppliers pages and dialogs compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement Products list (/businessflow/products) and Product Create/Edit dialog (simple vs multi-variant)</name>
  <files>
    apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx
    apps/web/src/app/(app)/businessflow/products/page.tsx
  </files>
  <action>
    Implement the Products list view and product creation/editing modal supporting `hasVariants` (`DESIGN.md` §7.1, §10A.2, `DECISION-004`).

    Steps:
    1. Create `product-form-dialog.tsx`:
       - Supports Create (`CreateProductSchema`) and Edit Product (`UpdateProductSchema`).
       - Toggle/checkbox `hasVariants` (on Create):
         * When `false` (Simple Product): renders `sku`, optional `barcode`, `sellingPrice` (`text` + `inputMode="decimal"`), `costPrice` (`text` + `inputMode="decimal"`), explaining that an internal default variant is automatically maintained.
         * When `true` (Multi-Variant Product): renders dynamic variant rows (`useFieldArray`) with `name`, `sku`, `barcode`, `sellingPrice`, `costPrice`, `status`, and an explicit "Default variant" radio/selector ensuring exactly 1 `ACTIVE` variant is marked `isDefault: true`.
       - Includes `name`, `categoryId` (`SelectInput` with `'NONE'` sentinel), `productType` (`STOCKED`/`SERVICE`), `description` (`Textarea`), `status` (`ACTIVE`/`INACTIVE`), inline validation errors, and clean duplicate-submission guard (`isSubmitting`).
    2. Create `/businessflow/products/page.tsx`:
       - `PageHeader` with `+ New Product` (`products.product.create`).
       - `FilterPanel`: `SearchInput` (name/SKU), Category `SelectInput` (`'ALL'`), Status `SelectInput` (`'ALL'`), reset button.
       - `DataTable`: Product name & default SKU, Category, Variant count badge (`Simple` vs `N variants`), Default Selling Price (`formatMoneyDisplay`), `StatusBadge`, and row link / "View details" button routing to `/businessflow/products/[id]` plus soft-delete `ConfirmationDialog` (`products.product.delete`).

    AVOID: Performing `parseFloat` or `Number(...)` currency math on price inputs.
    USE: String decimal inputs validated by `MoneyStringSchema` and `formatMoneyDisplay`.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>Products list page and Create/Edit modal compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement Product & Variant Detail page (/businessflow/products/[id]) with atomic default replacement</name>
  <files>
    apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx
    apps/web/src/app/(app)/businessflow/products/[id]/page.tsx
  </files>
  <action>
    Implement the Product detail page and variant management modals enforcing `DESIGN.md` §7.2–7.3.

    Steps:
    1. Create `variant-dialogs.tsx`:
       - `VariantFormDialog`: create or edit a variant (`name`, `sku`, `barcode`, `attributes` key/value pairs, `sellingPrice`, `costPrice`, `status`). When editing the **current active default variant** and switching `status` to `'INACTIVE'`, reveal a **required** `replacementDefaultVariantId` `SelectInput` listing all other `ACTIVE` variants (showing a clear warning banner explaining why a replacement is required, or disabling submit when no other active variant exists).
       - `DeleteVariantDialog`: confirmation dialog checking whether `variant.isDefault === true`; if true, requires selecting an active `replacementDefaultVariantId` before confirming deletion (displaying an explicit explanation if zero other active variants exist).
    2. Create `/businessflow/products/[id]/page.tsx`:
       - Loads `getProduct(id)` (`LoadingState`, `ErrorState` with retry, back link to `/businessflow/products`).
       - Displays product metadata card, Edit Product button (`products.product.update`), and Soft Delete Product `ConfirmationDialog` (`products.product.delete` -> routes back to `/businessflow/products`).
       - Renders Variants table showing Name, SKU, Attributes, Selling Price, Cost Price, `StatusBadge`, explicit `Default` badge (`Badge variant="primary"`), and row actions (`products.product.update`):
         * "Set as Default" button (`PATCH /products/:id/default-variant`) on active non-default variants for multi-variant products.
         * "Edit" and "Delete" buttons opening `VariantFormDialog` / `DeleteVariantDialog` (disabled/hidden for internal simple-product default deletion).
       - Displays inline error alerts or danger toasts for backend conflicts (`409 DEFAULT_VARIANT_REQUIRED`, duplicate SKU `409 CONFLICT`).

    AVOID: Allowing the UI to submit deactivation/deletion of the active default variant without selecting a replacement when other active variants exist.
    USE: Explicit replacement selector in `VariantFormDialog` & `DeleteVariantDialog` + backend error surfacing.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
    pnpm --filter @workspace/web lint
  </verify>
  <done>Product detail page and variant replacement dialogs pass typecheck and lint cleanly.</done>
</task>

## Must-Haves
- [ ] Categories, Customers, and Suppliers CRUD pages work end-to-end with RBAC gating and confirmation dialogs
- [ ] Products creation supports simple auto-default and multi-variant explicit default selection
- [ ] Product detail page enforces atomic replacement selection before deleting or deactivating a default variant

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
