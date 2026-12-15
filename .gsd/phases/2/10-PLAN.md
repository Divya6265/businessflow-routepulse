---
phase: 2
plan: 10
wave: 6
depends_on: ["1", "2", "9"]
files_modified:
  - apps/web/src/lib/api-client.ts
  - apps/web/src/lib/businessflow-api.ts
  - apps/web/src/modules/core/navigation.ts
  - apps/web/src/app/(app)/dashboard/page.tsx
  - apps/web/src/test/core-shell.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "api-client.ts supports optional idempotencyKey in ApiRequestOptions and emits the Idempotency-Key header automatically"
    - "businessflow-api.ts provides strongly typed client functions for all Phase 2 Catalog, Inventory/Transfers, Partners, Purchase Order, and Sales Order endpoints"
    - "navigation.ts replaces the 3 disabled Phase 2 placeholders with all 8 enabled BusinessFlow routes under expandable Sidebar sections, updates dynamic breadcrumbs, and keeps RoutePulse Phase 3 badges intact"
    - "apps/web/src/test/core-shell.test.tsx passes with updated BusinessFlow RBAC navigation assertions and Idempotency-Key header verification"
  artifacts:
    - "apps/web/src/lib/api-client.ts sets Idempotency-Key header when options.idempotencyKey is supplied"
    - "apps/web/src/lib/businessflow-api.ts centralizes all Phase 2 API calls"
    - "apps/web/src/modules/core/navigation.ts maps all 8 BusinessFlow routes + detail breadcrumbs"
    - "apps/web/src/test/core-shell.test.tsx passes under Vitest"
  key_links:
    - "Sidebar collapsible groups auto-expand when currentPath matches any /businessflow/* route"
    - "Wave 7 BusinessFlow pages consume businessflow-api.ts without modifying api-client.ts or navigation.ts"
---

# Plan 2.10: Web API Idempotency, BusinessFlow Client, Expandable Navigation & `core-shell.test.tsx` (`apps/web`)

## Objective
Add `idempotencyKey` header support to `apps/web/src/lib/api-client.ts`, build the typed `businessflow-api.ts` module for all Phase 2 endpoints, expand `CORE_NAV_GROUPS` and `getBreadcrumbsForPath` in `navigation.ts` to cover all 8 BusinessFlow operational pages + detail routes under expandable sections, update the Core Dashboard BusinessFlow card, and update `apps/web/src/test/core-shell.test.tsx` cleanly.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-008`)
- `docs/03-design/DESIGN.md` (§4.2, §5, §10A)
- `.gsd/phases/2/RESEARCH.md` (§4.1, §4.3, §5)
- `apps/web/src/lib/api-client.ts`
- `apps/web/src/modules/core/navigation.ts`
- `apps/web/src/app/(app)/dashboard/page.tsx`
- `apps/web/src/test/core-shell.test.tsx`

## Tasks

<task type="auto">
  <name>Add idempotencyKey support to api-client.ts and build typed businessflow-api.ts client</name>
  <files>
    apps/web/src/lib/api-client.ts
    apps/web/src/lib/businessflow-api.ts
  </files>
  <action>
    Extend the frontend HTTP client for idempotent mutations and centralize all Phase 2 BusinessFlow API calls (`RESEARCH.md` §4.3).

    Steps:
    1. In `apps/web/src/lib/api-client.ts`:
       - Add `idempotencyKey?: string;` to `ApiRequestOptions`.
       - Destructure `idempotencyKey` out before passing `...fetchOptions` into `fetch(...)`, and when defined set `headers['Idempotency-Key'] = idempotencyKey`.
    2. Create `apps/web/src/lib/businessflow-api.ts` wrapping `apiRequest` and `apiRequestPaginated` with `@workspace/shared` types:
       - Categories: `listCategories`, `getCategory`, `createCategory`, `updateCategory`, `deleteCategory`
       - Products & Variants: `listProducts`, `getProduct`, `createProduct`, `updateProduct`, `deleteProduct`, `listVariants`, `createVariant`, `updateVariant`, `deleteVariant`, `setDefaultVariant`
       - Warehouses & Inventory & Transfers: `listWarehouses`, `createWarehouse`, `updateWarehouse`, `deleteWarehouse`, `listInventory`, `listStockMovements`, `createStockAdjustment`, `listTransfers`, `getTransfer`, `createTransfer`
       - Customers & Suppliers: `listCustomers`, `createCustomer`, `updateCustomer`, `deleteCustomer`, `listSuppliers`, `createSupplier`, `updateSupplier`, `deleteSupplier`
       - Purchase Orders: `listPurchaseOrders`, `getPurchaseOrder`, `createPurchaseOrder`, `updatePurchaseOrder`, `confirmPurchaseOrder`, `receivePurchaseOrder(id, payload, idempotencyKey)` (forwards `idempotencyKey`), `cancelPurchaseOrder`
       - Sales Orders: `listSalesOrders`, `getSalesOrder`, `createSalesOrder`, `updateSalesOrder`, `confirmSalesOrder(id, idempotencyKey)` (forwards `idempotencyKey`), `cancelSalesOrder`, `listSalesOrderDeliveries`

    AVOID: Calling `crypto.randomUUID()` inside `businessflow-api.ts` (retries would not reuse the same `Idempotency-Key`).
    USE: Accepting `idempotencyKey?: string` as an explicit caller parameter stored in component state/ref per user intent (`RESEARCH.md` §4.3).
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>`api-client.ts` and `businessflow-api.ts` compile cleanly under strict TS.</done>
</task>

<task type="auto">
  <name>Expand navigation.ts to 8 BusinessFlow routes with expandable sections, detail breadcrumbs, and Dashboard links</name>
  <files>
    apps/web/src/modules/core/navigation.ts
    apps/web/src/app/(app)/dashboard/page.tsx
  </files>
  <action>
    Replace the Phase 2 disabled placeholders with the 8 live BusinessFlow routes (`DESIGN.md` §4.2, `DECISION-008`, `RESEARCH.md` §4.1).

    Steps:
    1. In `apps/web/src/modules/core/navigation.ts`:
       - Replace the disabled `businessflow` group with expandable BusinessFlow group(s) (`collapsible: true`, `defaultOpen: true`) containing all 8 operational pages with exact RBAC `requiredPermissions`:
         1. Categories (`/businessflow/categories`) — `products.category.view`
         2. Products & Variants (`/businessflow/products`) — `products.product.view`
         3. Warehouses & Inventory (`/businessflow/inventory`) — `['inventory.warehouse.view', 'inventory.stock.view']`
         4. Stock Transfers (`/businessflow/transfers`) — `inventory.stock.view`
         5. Customers (`/businessflow/customers`) — `customers.customer.view`
         6. Suppliers (`/businessflow/suppliers`) — `suppliers.supplier.view`
         7. Purchase Orders (`/businessflow/purchase-orders`) — `purchases.order.view`
         8. Sales Orders (`/businessflow/sales-orders`) — `sales.order.view`
       - Keep the `routepulse` group with `'Phase 3'` badges and `disabled: true`.
       - Update `getBreadcrumbsForPath(pathname)`:
         * Return Core Platform breadcrumbs for Core routes.
         * Map all 8 BusinessFlow routes (`[{ label: 'BusinessFlow', href: '/businessflow/products' }, { label: '<Page Title>' }]`).
         * Handle dynamic detail paths cleanly: `/businessflow/products/<id>` -> `BusinessFlow > Products & Variants > Product Details`, `/businessflow/purchase-orders/<id>` -> `BusinessFlow > Purchase Orders > Purchase Order Details`, `/businessflow/sales-orders/<id>` -> `BusinessFlow > Sales Orders > Sales Order Details`.
    2. In `apps/web/src/app/(app)/dashboard/page.tsx`:
       - Update the `BusinessFlow Operations` card from `Badge variant="neutral">Phase 2</Badge>` ("Scheduled in Phase 2...") to `Badge variant="success">Active</Badge>` with `PermissionGuard` quick links to `/businessflow/products`, `/businessflow/inventory`, `/businessflow/purchase-orders`, and `/businessflow/sales-orders`, while keeping the `RoutePulse Delivery Ops` `Phase 3` card intact.

    AVOID: Leaving stale `/products`, `/inventory`, `/orders` disabled links or removing RoutePulse `Phase 3` placeholders.
    USE: Exact `/businessflow/*` paths and permission keys matching `DECISION-008` and `RESEARCH.md` §4.1.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>`navigation.ts` and `dashboard/page.tsx` compile cleanly with all 8 BusinessFlow routes and dynamic breadcrumbs.</done>
</task>

<task type="auto">
  <name>Update core-shell.test.tsx for BusinessFlow navigation and verify Idempotency-Key header emission</name>
  <files>
    apps/web/src/test/core-shell.test.tsx
  </files>
  <action>
    Synchronize `apps/web/src/test/core-shell.test.tsx` with the enabled BusinessFlow navigation (`RESEARCH.md` §4.1, §5) and add `Idempotency-Key` client verification.

    Steps:
    1. Update the Sidebar RBAC test in `apps/web/src/test/core-shell.test.tsx`:
       - Remove the stale `expect(screen.getAllByText('Phase 2').length).toBeGreaterThan(0)` assertion.
       - Keep `expect(screen.getAllByText('Phase 3').length).toBeGreaterThan(0)`.
       - Verify `Driver` permissions hide BusinessFlow operational links (`Products & Variants`, `Sales Orders`, `Purchase Orders`, `Warehouses & Inventory`) and `Owner` / `Sales Staff` permissions reveal their permitted BusinessFlow links (`Sales Staff` sees `Products & Variants`, `Warehouses & Inventory`, `Customers`, `Sales Orders`, but NOT `Suppliers` or `Purchase Orders`).
       - Verify collapsible BusinessFlow sidebar section toggles `aria-expanded` cleanly and `getBreadcrumbsForPath('/businessflow/sales-orders/123')` returns `BusinessFlow > Sales Orders > Sales Order Details`.
    2. Add a test verifying `apiRequest('/businessflow/sales-orders/123/confirm', { method: 'POST', idempotencyKey: 'idem-key-1' })` sends `'Idempotency-Key': 'idem-key-1'` in fetch headers.

    AVOID: Weakening existing Phase 1 `TeamPage`, `AuditLogsPage`, or `SettingsProfilePage` assertions.
    USE: Clean RBAC assertions for `Driver`, `Sales Staff`, and `Owner` alongside collapsible navigation checks.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
    pnpm --filter @workspace/web lint
    pnpm --filter @workspace/web test
  </verify>
  <done>`apps/web/src/test/core-shell.test.tsx` and all `apps/web` tests, lint, and typecheck pass cleanly.</done>
</task>

## Must-Haves
- [ ] `api-client.ts` passes `Idempotency-Key` header when `idempotencyKey` option is provided
- [ ] `navigation.ts` exposes all 8 BusinessFlow routes with expandable section support, RBAC permission filters, and detail breadcrumbs
- [ ] `core-shell.test.tsx` passes with updated BusinessFlow RBAC & collapsible group tests

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
