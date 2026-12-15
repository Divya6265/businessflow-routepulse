---
phase: 2
plan: 5
wave: 3
depends_on: ["3"]
files_modified:
  - apps/api/src/modules/businessflow/catalog/categories.dto.ts
  - apps/api/src/modules/businessflow/catalog/categories.service.ts
  - apps/api/src/modules/businessflow/catalog/categories.controller.ts
  - apps/api/src/modules/businessflow/catalog/products.dto.ts
  - apps/api/src/modules/businessflow/catalog/products.service.ts
  - apps/api/src/modules/businessflow/catalog/products.controller.ts
  - apps/api/src/modules/businessflow/catalog/catalog.module.ts
  - apps/api/src/test/integration/catalog-default-variant.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Categories CRUD enforces case-insensitive company-unique names, prevents parent cycles, and blocks deleting categories referenced by active products or child categories"
    - "Simple products (hasVariants = false) atomically create and sync 1 internal default product_variants row; multi-variant products enforce exactly 1 active non-deleted default variant"
    - "Deleting or deactivating a default variant requires an active replacementDefaultVariantId in the same transaction under FOR UPDATE locking on the parent products row, returning 409 DEFAULT_VARIANT_REQUIRED otherwise"
    - "ProductsService.list batches variant loading via inArray without N+1 queries so dropdowns and list tables receive variant options efficiently"
  artifacts:
    - "apps/api/src/modules/businessflow/catalog/catalog.module.ts exposes CategoriesController and ProductsController"
    - "apps/api/src/test/integration/catalog-default-variant.spec.ts verifies simple auto-default, atomic replacement, SKU reuse after soft-delete, and concurrent default races"
  key_links:
    - "ProductsService clears is_default = false before setting replacement is_default = true inside a single transaction after locking parent products row FOR UPDATE"
    - "Duplicate SKUs map PostgreSQL 23505 cleanly to 409 CONFLICT without exposing DB details"
---

# Plan 2.5: Catalog (`Categories`, `Products` & Atomic Default Variants + Concurrency Tests) (`apps/api`)

## Objective
Implement BusinessFlow Catalog (`CategoriesController`/`Service` at `/api/v1/businessflow/categories` and `ProductsController`/`Service` at `/api/v1/businessflow/products` enforcing `DECISION-004` internal default and atomic `FOR UPDATE` default-variant replacement), verified by real PostgreSQL concurrency tests for default-variant atomicity.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-004`, `DECISION-008`)
- `docs/01-product/BUSINESS_RULES.md` (§4, §5, §16)
- `docs/02-architecture/API.md` (§5.1, §5.2, §8.2, §9)
- `docs/07-quality/TESTING_STRATEGY.md` (§3.1, §4)
- `.gsd/phases/2/RESEARCH.md` (§2.1)

## Tasks

<task type="auto">
  <name>Implement CategoriesController and CategoriesService with hierarchy and reference guards</name>
  <files>
    apps/api/src/modules/businessflow/catalog/categories.dto.ts
    apps/api/src/modules/businessflow/catalog/categories.service.ts
    apps/api/src/modules/businessflow/catalog/categories.controller.ts
  </files>
  <action>
    Implement Categories CRUD (`/api/v1/businessflow/categories`) enforcing tenant scoping, unique naming, cycle prevention, and reference checks (`BUSINESS_RULES.md` §5, `API.md` §5.1).

    Steps:
    1. Create `categories.dto.ts` wrapping `@workspace/shared` `CreateCategorySchema`, `UpdateCategorySchema`, `CategoryQuerySchema` via `createZodDto`.
    2. Implement `CategoriesService` using `DatabaseService.runInTenantTransaction` and `AuditLogsService`:
       - `list`: paginated query with optional `status`, `parentId`, `search`, allowlisted `sortBy` (`name`, `created_at`, `status`).
       - `create`: validate optional `parentId` belongs to `companyId` (`404`/`422` if missing or cross-company), map case-insensitive duplicate name PG `23505` to `409 CONFLICT`, log `category.created`.
       - `getById`: fetch category in `companyId` (`404 RESOURCE_NOT_FOUND` if missing).
       - `update`: reject `parentId === id` or ancestor cycle (`422 VALIDATION_ERROR`), validate `parentId` ownership, map duplicate name to `409 CONFLICT`, log `category.updated`.
       - `delete`: reject deletion if category has child categories or non-deleted products (`409 CONFLICT`), else delete and log `category.deleted`.
    3. Implement `CategoriesController` guarded by `@RequirePermissions('products.category.view|create|update|delete')` and `ParseUuidPipe`.

    AVOID: Allowing cross-company `parentId` links or circular category trees.
    USE: Ancestor walk check inside `runInTenantTransaction` + composite FK defense in depth.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`CategoriesController` and `CategoriesService` compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement ProductsModule with auto-internal defaults and FOR UPDATE default-variant replacement</name>
  <files>
    apps/api/src/modules/businessflow/catalog/products.dto.ts
    apps/api/src/modules/businessflow/catalog/products.service.ts
    apps/api/src/modules/businessflow/catalog/products.controller.ts
    apps/api/src/modules/businessflow/catalog/catalog.module.ts
  </files>
  <action>
    Implement Products & Variants CRUD (`/api/v1/businessflow/products`) enforcing `DECISION-004` and `RESEARCH.md` §2.1.

    Steps:
    1. Create `products.dto.ts` wrapping `@workspace/shared` schemas via `createZodDto`.
    2. Implement `ProductsService`:
       - `list`: paginated query (`deletedAt IS NULL`, filters `status`, `categoryId`, `productType`, `search` matching product name or variant SKU), batch-loading non-deleted variants for returned product IDs via `inArray(productVariants.productId, ids)` (zero N+1 queries!) and exposing `variants`, `activeVariantCount`, and `defaultVariant`.
       - `create`: inside `runInTenantTransaction`:
         * Validate optional `categoryId` belongs to `companyId` and is `'ACTIVE'`.
         * Insert `products`.
         * If `hasVariants === false`: insert 1 internal default `product_variants` row (`name: input.name`, `sku: input.sku`, `barcode: input.barcode ?? null`, `sellingPrice: normalizeMoneyString(input.sellingPrice)`, `costPrice: normalizeMoneyString(input.costPrice)`, `isDefault: true`, `status: input.status`).
         * If `hasVariants === true`: validate exactly 1 `ACTIVE` default variant and insert all variants atomically.
         * Map PG `23505` on SKU to `409 CONFLICT`; write `product.created` audit log.
       - `getById`: returns product + all non-deleted variants (`404` if deleted or cross-company).
       - `update`: lock parent `products` row `FOR UPDATE`; validate `categoryId` if changed; update `products`; if `hasVariants === false`, sync its single default `product_variants` row (`name`, `sku`, `barcode`, `sellingPrice`, `costPrice`, `status`).
       - `delete`: lock parent `products` row `FOR UPDATE`; verify no open non-cancelled/non-completed orders (`DRAFT`, `CONFIRMED`, `PROCESSING`, `PARTIALLY_DELIVERED`, `PARTIALLY_RECEIVED`) reference its variants (`409 CONFLICT` if open orders exist), else soft-delete (`deletedAt = now()`, `status = 'INACTIVE'`, `isDefault = false`) on product and its variants so historical order FKs remain intact and SKUs become reusable; write `product.deleted` audit log.
       - Variant endpoints (`listVariants`, `createVariant`, `updateVariant`, `deleteVariant`, `setDefaultVariant`):
         * Always lock parent `products` row `FOR UPDATE` first.
         * Reject direct variant add/delete/default-switch on `hasVariants === false` products with `409 CONFLICT`.
         * On `setDefaultVariant`: verify target variant belongs to `(companyId, productId)`, `deletedAt IS NULL`, and `status === 'ACTIVE'` (else `409 DEFAULT_VARIANT_REQUIRED` / `422 VALIDATION_ERROR`). Clear existing `isDefault = false` BEFORE setting target `isDefault = true`!
         * On `updateVariant` setting `status = 'INACTIVE'` or `isDefault = false`, OR `deleteVariant` when target is current default: require valid active `replacementDefaultVariantId` (different from `variantId`) in the same request; if missing or no other active variant exists, reject with `409 DEFAULT_VARIANT_REQUIRED`. Clear old default, apply replacement `isDefault = true`, then deactivate/soft-delete target variant atomically.
    3. Create `ProductsController` and `CatalogModule` exporting `CategoriesService` and `ProductsService`.

    AVOID: Setting `isDefault = true` on the replacement before clearing `isDefault = false` on the old default (immediate partial unique index `product_variants_product_default_uq` would fail with `23505`), or querying variants per-product in a loop (N+1).
    USE: Parent-row `FOR UPDATE` locking + ordered clear-then-set inside `runInTenantTransaction` + batched `inArray` loading.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`CatalogModule` (`CategoriesController` & `ProductsController`) compiles cleanly with all default-variant rules enforced.</done>
</task>

<task type="auto">
  <name>Write default-variant atomicity and concurrency integration tests</name>
  <files>
    apps/api/src/test/integration/catalog-default-variant.spec.ts
  </files>
  <action>
    Verify `ProductsService` and `CategoriesService` against real PostgreSQL (`app_runtime`) (`TESTING_STRATEGY.md` §3.1, §4).

    Steps:
    1. Test category cycle prevention, case-insensitive uniqueness (`409`), and blocking delete when products exist.
    2. Test simple product creation (`hasVariants: false`) auto-creates 1 internal default variant, `PATCH /products/:id` synchronizes it, and direct variant creation fails with `409`.
    3. Test multi-variant creation (`hasVariants: true`), duplicate SKU -> `409 CONFLICT`, soft-deleting product/variant frees SKU for reuse, and deleting/deactivating default variant without replacement throws `409 DEFAULT_VARIANT_REQUIRED`.
    4. Test atomic replacement on delete/deactivate of current default succeeds and leaves the replacement active & default.
    5. **Concurrency race:** create a product with 3 active variants (`v1` default, `v2`, `v3`), fire concurrent `Promise.all` requests (`setDefaultVariant(v2)`, `setDefaultVariant(v3)`, and `deleteVariant(v1, { replacementDefaultVariantId: v2 })` / `deactivate`), and assert via direct DB query that **at most and at least 1** active non-deleted default variant (`COUNT(*) === 1`) remains and zero PostgreSQL constraint crashes occur.

    AVOID: Mocking Drizzle transactions in concurrency tests.
    USE: Real `DatabaseService` (`app_runtime`) concurrent promises.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/catalog-default-variant.spec.ts
  </verify>
  <done>`catalog-default-variant.spec.ts` passes all default-variant and concurrent replacement tests.</done>
</task>

## Must-Haves
- [ ] `CategoriesController` and `ProductsController` implement all Catalog endpoints and permissions
- [ ] Simple products auto-maintain 1 internal default variant; multi-variant products serialize default mutations via parent `FOR UPDATE` lock
- [ ] `catalog-default-variant.spec.ts` verifies zero/multiple default states never occur even under concurrent requests

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
