---
phase: 2
plan: 1
wave: 1
depends_on: []
files_modified:
  - packages/shared/src/common/enums.ts
  - packages/shared/src/common/money.ts
  - packages/shared/src/rbac/permissions.ts
  - packages/shared/src/rbac/system-roles.ts
  - packages/shared/src/businessflow/catalog.schema.ts
  - packages/shared/src/businessflow/inventory.schema.ts
  - packages/shared/src/businessflow/partners.schema.ts
  - packages/shared/src/businessflow/orders.schema.ts
  - packages/shared/src/index.ts
  - packages/shared/src/__tests__/rbac.test.ts
  - packages/shared/src/__tests__/businessflow-contracts.test.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "PERMISSION_CATALOG includes purchases.order.cancel granted to Owner, Admin, and Manager, while Sales Staff includes inventory.warehouse.view"
    - "All monetary fields use NUMERIC(12, 2) string contracts with exact bigint minor-unit helpers (parseMoneyToMinorUnits, formatMinorUnitsToMoney, calculateOrderLineTotals, calculateOrderHeaderTotals) and zero JS float math"
    - "All BusinessFlow Zod contracts (Catalog, Inventory/Transfers, Partners, Purchase/Sales Orders) validate integer stock quantities, signed non-zero stock adjustments, single active default variant rules, and idempotency keys"
  artifacts:
    - "packages/shared/src/common/money.ts implements exact decimal-to-bigint minor-unit arithmetic"
    - "packages/shared/src/businessflow/*.schema.ts defines all Phase 2 request, query, and response DTO schemas"
    - "packages/shared/src/__tests__/rbac.test.ts and businessflow-contracts.test.ts pass under Vitest"
  key_links:
    - "packages/shared/src/index.ts exports all new enums, money helpers, and BusinessFlow schemas for both apps/api (nestjs-zod) and apps/web (react-hook-form)"
    - "PurchaseOrders and SalesOrders totals share exact calculateOrderHeaderTotals math"
---

# Plan 2.1: Shared BusinessFlow Contracts, Exact Decimal Money Math & RBAC Updates (`packages/shared`)

## Objective
Extend `@workspace/shared` with the updated RBAC catalog (`purchases.order.cancel` + `Sales Staff` warehouse view), Phase 2 BusinessFlow enums, exact `bigint` minor-unit monetary arithmetic (`NUMERIC(12, 2)`), and Zod v4 request/query/response schemas across Catalog, Inventory, Partners, Purchase Orders, and Sales Orders, verified by unit tests and package build.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-004`, `DECISION-007`, `DECISION-008`)
- `docs/01-product/BUSINESS_RULES.md` (§4–§10, §16)
- `docs/02-architecture/API.md` (§5, §8, §9)
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (§3–§5)
- `.gsd/phases/2/RESEARCH.md` (§1.3, §3)
- `packages/shared/src/rbac/permissions.ts`
- `packages/shared/src/rbac/system-roles.ts`

## Tasks

<task type="auto">
  <name>Update RBAC catalog, add BusinessFlow enums, and implement exact bigint decimal money helpers</name>
  <files>
    packages/shared/src/rbac/permissions.ts
    packages/shared/src/rbac/system-roles.ts
    packages/shared/src/common/enums.ts
    packages/shared/src/common/money.ts
  </files>
  <action>
    Update RBAC definitions and implement exact decimal money utilities (`DECISION-008`, `RESEARCH.md` §1.3, §3).

    Steps:
    1. In `packages/shared/src/rbac/permissions.ts`, add `purchases.order.cancel` (`module: 'purchases'`, `resource: 'order'`, `action: 'cancel'`, `description: 'Cancel purchase orders'`) to `PERMISSION_CATALOG` right after `purchases.order.receive`.
    2. In `packages/shared/src/rbac/system-roles.ts`:
       - Add `'purchases.order.cancel'` to `manager` permissions (Owner and Admin derive from `PERMISSION_KEYS` automatically).
       - Add `'inventory.warehouse.view'` to `sales_staff` permissions so Sales Staff can select `warehouseId` on Sales Orders.
       - Keep `purchase_staff` without `purchases.order.cancel`.
    3. In `packages/shared/src/common/enums.ts`, export Zod enums + TS types:
       - `CatalogStatusSchema` (`'ACTIVE' | 'INACTIVE'`)
       - `ProductTypeSchema` (`'STOCKED' | 'SERVICE'`)
       - `StockMovementTypeSchema` (`'PURCHASE_RECEIPT' | 'SALE' | 'SALE_RETURN' | 'PURCHASE_RETURN' | 'ADJUSTMENT' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'RESERVATION' | 'RELEASE'`)
       - `TransferStatusSchema` (`'COMPLETED' | 'CANCELLED'`)
       - `PurchaseOrderStatusSchema` (`'DRAFT' | 'CONFIRMED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED'`)
       - `SalesOrderStatusSchema` (`'DRAFT' | 'CONFIRMED' | 'PROCESSING' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'CANCELLED'`)
    4. Create `packages/shared/src/common/money.ts`:
       - `MoneyStringSchema`: `z.string().trim().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/, 'Must be a valid non-negative decimal amount with up to 2 decimal places')` (keep input/output type `string` so `nestjs-zod` and `react-hook-form` `zodResolver` stay symmetrical; export `normalizeMoneyString(value: string): string` formatting `"12"` / `"12.5"` -> `"12.00"` / `"12.50"` via string padding).
       - `parseMoneyToMinorUnits(value: string): bigint`: split normalized string on `.` and convert whole + 2-digit fractional parts directly to `bigint` cents (`>= 0n`). Reject invalid or negative strings cleanly.
       - `formatMinorUnitsToMoney(minorUnits: bigint): string`: format non-negative `bigint` cents to `"X.YY"` string (throw if `minorUnits < 0n` or `> 999999999999n` exceeding `NUMERIC(12, 2)`).
       - `formatMoneyDisplay(value: string): string`: clean display formatter (e.g. grouping commas + 2 decimals) without binary float math.
       - `calculateOrderLineTotals({ quantity, unitAmount, discountAmount, taxAmount })`: validates integer `quantity >= 1`, computes `lineGrossCents = BigInt(quantity) * parseMoneyToMinorUnits(unitAmount)`, enforces `discountCents <= lineGrossCents` (throwing explicit Error if discount exceeds gross), computes `lineTotalCents = lineGrossCents - discountCents + taxCents`, and returns normalized strings `{ lineGross, discountAmount, taxAmount, totalAmount }` plus bigint minor units.
       - `calculateOrderHeaderTotals(lines)`: sums exact `bigint` minor units across all lines so `subtotal = sum(lineGross)`, `discountAmount = sum(lineDiscount)`, `taxAmount = sum(lineTax)`, and `totalAmount = sum(lineTotal) = subtotal - discountAmount + taxAmount`, returning formatted `NUMERIC(12, 2)` strings.

    AVOID: Using `Number(val) * 100`, `parseFloat`, or asymmetric Zod `.transform()` on `MoneyStringSchema` because IEEE-754 causes rounding drift (`0.1 + 0.2`) and divergent Zod input/output types break `react-hook-form` / OpenAPI.
    USE: Pure string splitting + `bigint` minor-unit arithmetic and explicit normalization helpers.
  </action>
  <verify>
    pnpm --filter @workspace/shared typecheck
  </verify>
  <done>RBAC updates, enums, and exact `bigint` money helpers compile cleanly under strict TypeScript.</done>
</task>

<task type="auto">
  <name>Create BusinessFlow Zod schemas for Catalog, Inventory/Transfers, Partners, and Orders</name>
  <files>
    packages/shared/src/businessflow/catalog.schema.ts
    packages/shared/src/businessflow/inventory.schema.ts
    packages/shared/src/businessflow/partners.schema.ts
    packages/shared/src/businessflow/orders.schema.ts
    packages/shared/src/index.ts
  </files>
  <action>
    Author all Phase 2 Zod contracts in `packages/shared/src/businessflow/` and export them from `packages/shared/src/index.ts` (`API.md` §5, §9, `DECISION-004`, `DECISION-008`).

    Steps:
    1. `catalog.schema.ts`:
       - `CategoryQuerySchema` (extends `PaginationQuerySchema` with optional `status`, `parentId`), `CreateCategorySchema`, `UpdateCategorySchema`, `CategorySummarySchema`.
       - `VariantAttributesSchema` (`z.record(z.string().trim().min(1).max(64), z.string().trim().min(1).max(120)).default({})` or optional record).
       - `CreateProductVariantInputSchema` (`name`, `sku`, `barcode?`, `attributes?`, `sellingPrice: MoneyStringSchema`, `costPrice: MoneyStringSchema`, `isDefault: z.boolean()`, `status: CatalogStatusSchema.default('ACTIVE')`).
       - `CreateProductSchema` (`name`, `description?`, `categoryId?`, `productType: ProductTypeSchema.default('STOCKED')`, `status: CatalogStatusSchema.default('ACTIVE')`, `hasVariants: z.boolean()`, optional `sku`/`barcode`/`sellingPrice`/`costPrice` for simple products, optional `variants` array):
         * Super-refine: when `hasVariants === false`, require `sku`, `sellingPrice`, `costPrice` (and forbid non-empty `variants` or >1 variants); when `hasVariants === true`, require `variants.length >= 1`, unique case-sensitive/trimmed `sku` across variants, and **exactly 1** variant with `isDefault === true && status === 'ACTIVE'` (reject `isDefault && status === 'INACTIVE'`).
       - `UpdateProductSchema`, `CreateVariantSchema`, `UpdateVariantSchema` (includes optional `replacementDefaultVariantId?: string`), `DeleteVariantSchema` (optional `replacementDefaultVariantId?: string`), `SetDefaultVariantSchema` (`{ variantId: uuid }`), `ProductQuerySchema`, `ProductVariantSummarySchema`, `ProductSummarySchema` (includes `variants: z.array(ProductVariantSummarySchema)` and `defaultVariant` so order/inventory variant selectors avoid N+1 detail fetches), `ProductDetailSchema`.
    2. `inventory.schema.ts`:
       - `WarehouseQuerySchema`, `CreateWarehouseSchema` (`name`, `code`, `address?`, `status?`), `UpdateWarehouseSchema`, `WarehouseSummarySchema`.
       - `QuantitySchema` (`z.number().int().min(1).max(1_000_000_000)`) and `AdjustmentQuantitySchema` (`z.number().int().min(-1_000_000_000).max(1_000_000_000).refine((n) => n !== 0, 'Quantity change must be non-zero')`).
       - `InventoryQuerySchema` (`warehouseId?`, `productVariantId?`, `lowStock?: z.coerce.boolean().optional()`, `lowStockThreshold?: z.coerce.number().int().min(0).default(10)`), `InventoryBalanceSummarySchema` (includes `quantityOnHand`, `quantityReserved`, `quantityAvailable`, warehouse/product/variant metadata).
       - `StockMovementQuerySchema` (`warehouseId?`, `productVariantId?`, `movementType?`, `from?`, `to?`), `StockMovementSummarySchema`.
       - `CreateStockAdjustmentSchema` (`warehouseId`, `productVariantId`, `quantityChange: AdjustmentQuantitySchema`, `reason: z.string().trim().min(3).max(200)`, `notes?`).
       - `TransferQuerySchema`, `CreateInventoryTransferSchema` (`sourceWarehouseId`, `destinationWarehouseId`, `notes?`, `items: min 1 of { productVariantId, quantity: QuantitySchema }`, refined `sourceWarehouseId !== destinationWarehouseId` and no duplicate `productVariantId`), `InventoryTransferSummarySchema`, `InventoryTransferDetailSchema`.
    3. `partners.schema.ts`:
       - `CustomerQuerySchema`, `CreateCustomerSchema` (`name`, `email?`, `phone?`, `billingAddress?`, `shippingAddress?`, `status?`), `UpdateCustomerSchema`, `CustomerSummarySchema`.
       - `SupplierQuerySchema`, `CreateSupplierSchema` (`name`, `email?`, `phone?`, `address?`, `status?`), `UpdateSupplierSchema`, `SupplierSummarySchema`.
    4. `orders.schema.ts`:
       - `IdempotencyKeySchema` (`z.string().trim().min(1).max(128)` — and `z.string().uuid()` or alphanumeric/UUID validation matching `API.md` §8; accept valid UUID or non-empty trimmed ASCII key `1..128` chars so both UUIDs and structured keys work cleanly).
       - `PurchaseOrderQuerySchema` (`status?`, `supplierId?`, `from?`, `to?`), `PurchaseOrderLineInputSchema` (`productVariantId`, `quantity: QuantitySchema`, `unitCost: MoneyStringSchema`, `discountAmount: MoneyStringSchema.default('0.00')`, `taxAmount: MoneyStringSchema.default('0.00')`), `CreatePurchaseOrderSchema` (`supplierId`, `defaultWarehouseId?`, `orderNumber?`, `orderDate` ISO date `YYYY-MM-DD`, `expectedDate?`, `notes?`, `items` min 1), `UpdatePurchaseOrderSchema`, `ReceivePurchaseOrderSchema` (`warehouseId?`, `notes?`, `items: min 1 of { purchaseOrderItemId, quantity: QuantitySchema }`), `PurchaseOrderSummarySchema`, `PurchaseOrderDetailSchema`.
       - `SalesOrderQuerySchema` (`status?`, `customerId?`, `warehouseId?`, `from?`, `to?`), `SalesOrderLineInputSchema` (`productVariantId`, `quantity: QuantitySchema`, `unitPrice: MoneyStringSchema`, `discountAmount: MoneyStringSchema.default('0.00')`, `taxAmount: MoneyStringSchema.default('0.00')`), `CreateSalesOrderSchema` (`customerId`, `warehouseId`, `orderNumber?`, `orderDate` ISO date `YYYY-MM-DD`, `notes?`, `items` min 1), `UpdateSalesOrderSchema`, `SalesOrderSummarySchema`, `SalesOrderDetailSchema`.
    5. Export all new modules from `packages/shared/src/index.ts`.

    AVOID: Allowing optional/ambiguous empty strings on required UUID/email fields without explicit handling or omitting `warehouseId` on `CreateSalesOrderSchema`.
    USE: Uniform `z.string().uuid()` / `CatalogStatusSchema` / `MoneyStringSchema` / `QuantitySchema` matching `DATABASE.md` and `DECISION-008`.
  </action>
  <verify>
    pnpm --filter @workspace/shared typecheck
  </verify>
  <done>All BusinessFlow Zod contracts compile and are exported from `@workspace/shared`.</done>
</task>

<task type="auto">
  <name>Add RBAC, decimal money arithmetic, and BusinessFlow contract unit tests and build shared package</name>
  <files>
    packages/shared/src/__tests__/rbac.test.ts
    packages/shared/src/__tests__/businessflow-contracts.test.ts
  </files>
  <action>
    Write thorough unit tests verifying the updated RBAC catalog, exact `bigint` decimal calculations, and Zod validation rules (`TESTING_STRATEGY.md` §1, §14).

    Steps:
    1. Update `packages/shared/src/__tests__/rbac.test.ts` to assert:
       - `purchases.order.cancel` exists in `PERMISSIONS` and is granted to `owner`, `admin`, and `manager`, while absent from `purchase_staff` and `driver`.
       - `inventory.warehouse.view` is granted to `sales_staff`.
    2. Create `packages/shared/src/__tests__/businessflow-contracts.test.ts`:
       - Verify `parseMoneyToMinorUnits('0.10') + parseMoneyToMinorUnits('0.20') === 30n` (`"0.30"`), large values up to `"9999999999.99"`, and `calculateOrderHeaderTotals` invariance (`subtotal - discountAmount + taxAmount === totalAmount`) across multi-line orders, plus rejection when `discountAmount > quantity * unitPrice`.
       - Verify `CreateProductSchema` accepts simple products (`hasVariants: false`), rejects `hasVariants: true` with 0 defaults, 2 defaults, or an `INACTIVE` default variant.
       - Verify `CreateStockAdjustmentSchema` rejects `quantityChange: 0` and fractional quantities (`1.5`).
       - Verify `CreateInventoryTransferSchema` rejects `sourceWarehouseId === destinationWarehouseId`.
       - Verify `CreateSalesOrderSchema` requires `warehouseId` while `CreatePurchaseOrderSchema` permits optional `defaultWarehouseId`.
    3. Build `@workspace/shared` (`pnpm --filter @workspace/shared build`) so `apps/api` and `apps/web` resolve updated `dist/` types immediately.

    AVOID: Skipping `pnpm --filter @workspace/shared build` after changing `packages/shared`, which leaves stale `dist/*.d.ts` files for downstream packages.
    USE: Running test, typecheck, lint, and build for `@workspace/shared`.
  </action>
  <verify>
    pnpm --filter @workspace/shared test
    pnpm --filter @workspace/shared typecheck
    pnpm --filter @workspace/shared lint
    pnpm --filter @workspace/shared build
  </verify>
  <done>All `@workspace/shared` tests, typecheck, lint, and build pass with zero errors.</done>
</task>

## Must-Haves
- [ ] `purchases.order.cancel` added to `PERMISSION_CATALOG`, granted to Owner/Admin/Manager; `inventory.warehouse.view` granted to Sales Staff
- [ ] Exact `bigint` minor-unit money helpers (`NUMERIC(12, 2)`) handle line and header totals with zero floating-point drift
- [ ] All BusinessFlow Zod schemas and `packages/shared` build/tests pass cleanly

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
