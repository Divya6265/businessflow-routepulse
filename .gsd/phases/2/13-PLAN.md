---
phase: 2
plan: 13
wave: 7
depends_on: ["10"]
files_modified:
  - apps/web/src/modules/businessflow/orders/purchase-order-form-dialog.tsx
  - apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx
  - apps/web/src/modules/businessflow/orders/sales-order-form-dialog.tsx
  - apps/web/src/app/(app)/businessflow/purchase-orders/page.tsx
  - apps/web/src/app/(app)/businessflow/purchase-orders/[id]/page.tsx
  - apps/web/src/app/(app)/businessflow/sales-orders/page.tsx
  - apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Purchase Orders (/businessflow/purchase-orders, /businessflow/purchase-orders/[id]) and Sales Orders (/businessflow/sales-orders, /businessflow/sales-orders/[id]) compute live line and header totals via shared bigint minor-unit helpers (calculateOrderHeaderTotals) and display immutable snapshots after confirmation"
    - "Purchase Order partial receiving (ReceivePoDialog) defaults to defaultWarehouseId (or allows explicit warehouse selection), limits quantities to remaining unreceived amounts, and reuses one stable crypto.randomUUID() Idempotency-Key across retries until completion or payload change"
    - "Sales Order confirmation reuses one stable crypto.randomUUID() Idempotency-Key across retries, surfaces 409 INSUFFICIENT_STOCK clearly, and Cancel Order releases reservations with ConfirmationDialog"
    - "All order actions (create, edit draft, confirm, receive, cancel) respect RBAC PermissionGuard (including purchases.order.cancel and sales.order.approve/cancel)"
  artifacts:
    - "apps/web/src/app/(app)/businessflow/purchase-orders/page.tsx and [id]/page.tsx"
    - "apps/web/src/app/(app)/businessflow/sales-orders/page.tsx and [id]/page.tsx"
    - "apps/web/src/modules/businessflow/orders/purchase-order-form-dialog.tsx, receive-po-dialog.tsx, sales-order-form-dialog.tsx"
  key_links:
    - "Order dialogs call @workspace/shared calculateOrderHeaderTotals & formatMoneyDisplay instead of JS float arithmetic"
    - "Sales Order detail page displays the Fulfillment & Deliveries section matching DESIGN.md §10A.3 (ready for Phase 3 RoutePulse)"
---

# Plan 2.13: Purchase Orders & Sales Orders UI Pages with Exact Totals & Idempotent Actions (`apps/web`)

## Objective
Build the Purchase Orders (`/businessflow/purchase-orders`, `/businessflow/purchase-orders/[id]`) and Sales Orders (`/businessflow/sales-orders`, `/businessflow/sales-orders/[id]`) pages and dialogs in `apps/web`, featuring exact `bigint` decimal total previews, immutable snapshot tables, partial receiving with stable `Idempotency-Key` lifecycle, and stock-reserving Sales Order confirmation/cancellation.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-008`)
- `docs/03-design/DESIGN.md` (§6, §9, §10, §10A.3, §13, §14)
- `.gsd/phases/2/RESEARCH.md` (§3, §4.2, §4.3)
- `packages/shared/src/common/money.ts`
- `apps/web/src/lib/businessflow-api.ts`

## Tasks

<task type="auto">
  <name>Implement Purchase Orders list (/businessflow/purchase-orders) and Draft Create/Edit modal</name>
  <files>
    apps/web/src/modules/businessflow/orders/purchase-order-form-dialog.tsx
    apps/web/src/app/(app)/businessflow/purchase-orders/page.tsx
  </files>
  <action>
    Implement Purchase Orders listing and Draft PO creation/editing (`DESIGN.md` §6, `DECISION-008`).

    Steps:
    1. Create `purchase-order-form-dialog.tsx` (`CreatePurchaseOrderSchema` / `UpdatePurchaseOrderSchema`):
       - Selects active Supplier (`listSuppliers({ status: 'ACTIVE', limit: 100 })`), optional `defaultWarehouseId` (`SelectInput` with `'NONE'` sentinel), `DatePicker` for `orderDate` (default today) and optional `expectedDate`, optional `orderNumber`, and `Textarea` `notes`.
       - Dynamic line items (`useFieldArray`) selecting active variants (`listProducts({ status: 'ACTIVE', limit: 100 })`), pre-filling `unitCost` from `variant.costPrice`, integer `quantity >= 1`, `discountAmount` (`'0.00'`), `taxAmount` (`'0.00'`).
       - Compute live per-line total and header `subtotal`, `discountAmount`, `taxAmount`, `totalAmount` cleanly inside a `try/catch` calling `calculateOrderHeaderTotals` from `@workspace/shared` (never raw JS floats!).
    2. Create `/businessflow/purchase-orders/page.tsx`:
       - `PageHeader` with `+ New Purchase Order` (`PermissionGuard` `purchases.order.create`).
       - `FilterPanel` (`SearchInput`, Status `SelectInput` with `'ALL'` sentinel, Supplier `SelectInput` with `'ALL'`, `DatePicker` range).
       - `DataTable`: Order #, Supplier, Default Warehouse, Order Date, Expected Date, `StatusBadge`, Total (`formatMoneyDisplay`), and click-through / "View" action to `/businessflow/purchase-orders/[id]`.

    AVOID: Computing preview totals with `parseFloat` or `+`/`*` on JavaScript numbers.
    USE: `calculateOrderHeaderTotals` + `formatMoneyDisplay` from `@workspace/shared`.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>Purchase Orders list page and Create/Edit dialog compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement Purchase Order Detail (/businessflow/purchase-orders/[id]) and ReceivePoDialog with stable Idempotency-Key</name>
  <files>
    apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx
    apps/web/src/app/(app)/businessflow/purchase-orders/[id]/page.tsx
  </files>
  <action>
    Implement PO detail view and partial goods receipt modal (`BUSINESS_RULES.md` §10, `RESEARCH.md` §4.3).

    Steps:
    1. Create `receive-po-dialog.tsx` (`ReceivePurchaseOrderSchema`):
       - Pre-fills `warehouseId` with `po.defaultWarehouseId ?? ''` (requiring explicit active warehouse selection before submit).
       - Lists only items with `remaining = item.quantity - item.receivedQuantity > 0`, allowing specifying receive quantity `0..remaining` (submitting only lines with `qty > 0`, validating at least 1 line > 0).
       - **Stable `Idempotency-Key` lifecycle (`RESEARCH.md` §4.3):** generate `const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())` when opening the dialog; rotate `setIdempotencyKey(crypto.randomUUID())` **only** when the form payload/selection changes or after a successful `receivePurchaseOrder` completion — **never** inside a failed retry attempt so retrying after a transient failure sends the exact same `Idempotency-Key`.
    2. Create `/businessflow/purchase-orders/[id]/page.tsx`:
       - Displays PO header, supplier, default warehouse, dates, `StatusBadge`, immutable snapshot line items (`productNameSnapshot`, `skuSnapshot`, `ordered`, `received`, `remaining`, `unitCost`, `discount`, `tax`, `lineTotal`), and Totals summary (`subtotal`, `discountAmount`, `taxAmount`, `totalAmount`).
       - Status & permission gated actions:
         * `Edit Draft` (`DRAFT` + `purchases.order.update`) -> opens `PurchaseOrderFormDialog`.
         * `Confirm Order` (`DRAFT` + `purchases.order.approve`) -> `ConfirmationDialog`.
         * `Receive Goods` (`CONFIRMED | PARTIALLY_RECEIVED` + `purchases.order.receive`) -> opens `ReceivePoDialog`, invalidating PO & inventory queries on success.
         * `Cancel Order` (`DRAFT | CONFIRMED` + `purchases.order.cancel`) -> `ConfirmationDialog`.

    AVOID: Generating a fresh `crypto.randomUUID()` inside `onSubmit` (which would send a different `Idempotency-Key` on retry after a timeout/network drop).
    USE: Dialog-state-held `Idempotency-Key` rotated only on payload change or completion.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>PO Detail page and `ReceivePoDialog` compile cleanly with stable `Idempotency-Key` behavior.</done>
</task>

<task type="auto">
  <name>Implement Sales Orders list, Draft Create/Edit modal, and Detail page (/businessflow/sales-orders/[id])</name>
  <files>
    apps/web/src/modules/businessflow/orders/sales-order-form-dialog.tsx
    apps/web/src/app/(app)/businessflow/sales-orders/page.tsx
    apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
  </files>
  <action>
    Implement Sales Orders list, Draft form, and Detail view with idempotent Confirm (`INSUFFICIENT_STOCK` feedback) and Cancel reservation release (`DESIGN.md` §9, §10A.3, `DECISION-008`).

    Steps:
    1. Create `sales-order-form-dialog.tsx` (`CreateSalesOrderSchema` / `UpdateSalesOrderSchema`):
       - Selects active Customer (`listCustomers({ status: 'ACTIVE', limit: 100 })`), **required** active Warehouse (`listWarehouses({ status: 'ACTIVE', limit: 100 })`), `DatePicker` `orderDate`, optional `orderNumber`, and `Textarea` `notes`.
       - Dynamic line items selecting active variants (pre-filling `unitPrice` from `variant.sellingPrice`), integer `quantity >= 1`, `discountAmount`, `taxAmount`, computing exact preview totals via `calculateOrderHeaderTotals`.
    2. Create `/businessflow/sales-orders/page.tsx`:
       - `PageHeader` with `+ New Sales Order` (`sales.order.create`).
       - `FilterPanel` (`SearchInput`, Status `'ALL'`, Customer `'ALL'`, Warehouse `'ALL'`, `DatePicker` range).
       - `DataTable` showing Order #, Customer, Warehouse, Order Date, `StatusBadge`, Total (`formatMoneyDisplay`), and click-through to `/businessflow/sales-orders/[id]`.
    3. Create `/businessflow/sales-orders/[id]/page.tsx` following `DESIGN.md` §10A.3:
       - Header with Order #, `StatusBadge`, Warehouse & Customer info, and permission/status-gated actions:
         * `Edit Draft` (`DRAFT` + `sales.order.update`) -> `SalesOrderFormDialog` (showing an info banner once confirmed that confirmed orders are immutable and require Cancel & Recreate).
         * `Confirm Order` (`DRAFT` + `sales.order.approve`): `ConfirmationDialog` holding a stable `confirmIdempotencyKey` state (`crypto.randomUUID()` generated when dialog opens, reused across retries on error, reset when dialog closes after success). Calls `confirmSalesOrder(id, confirmIdempotencyKey)`, invalidates `sales-orders` and `inventory`, and renders `409 INSUFFICIENT_STOCK` cleanly inside an alert if stock is short.
         * `Cancel Order` (`DRAFT | CONFIRMED` + `sales.order.cancel`): `ConfirmationDialog` explaining that stock reservations in the order's warehouse will be released if currently `CONFIRMED`.
       - Two-column desktop layout (`DESIGN.md` §10A.3): Left card with immutable line item snapshots + exact Totals breakdown; Right card (`Fulfillment & Deliveries`) fetching `listSalesOrderDeliveries(id)` and showing associated deliveries (or an informative empty state explaining that confirmed orders are eligible for RoutePulse delivery creation in Phase 3).

    AVOID: Allowing edits to `CONFIRMED` Sales Orders in UI or regenerating `confirmIdempotencyKey` inside the click handler on every retry.
    USE: `DRAFT`-only edit gating + dialog-scoped `confirmIdempotencyKey` + `calculateOrderHeaderTotals`.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
    pnpm --filter @workspace/web lint
  </verify>
  <done>Sales Orders list, form, and detail pages pass typecheck and lint cleanly.</done>
</task>

## Must-Haves
- [ ] Purchase Orders and Sales Orders forms/details calculate totals strictly with `@workspace/shared` `bigint` helpers
- [ ] `ReceivePoDialog` and Sales Order `Confirm` hold stable `Idempotency-Key` values across retries
- [ ] Sales Orders enforce required `warehouseId`, block edits after `CONFIRMED`, surface `INSUFFICIENT_STOCK`, and release reservations on `CANCELLED`

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
