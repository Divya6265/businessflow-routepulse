---
phase: 2
plan: 12
wave: 7
depends_on: ["10"]
files_modified:
  - apps/web/src/modules/businessflow/inventory/warehouse-dialog.tsx
  - apps/web/src/modules/businessflow/inventory/stock-adjustment-dialog.tsx
  - apps/web/src/modules/businessflow/inventory/create-transfer-dialog.tsx
  - apps/web/src/app/(app)/businessflow/inventory/page.tsx
  - apps/web/src/app/(app)/businessflow/transfers/page.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "/businessflow/inventory presents Warehouses management, Stock Balances (on-hand, reserved, available, low/out-of-stock indicators), Stock Adjustment workflow with mandatory reason, and immutable Stock Movements ledger"
    - "/businessflow/transfers presents Stock Transfers history, transfer line-item details, and a multi-line Create Transfer dialog preventing identical source/destination warehouses and validating integer quantities"
    - "All inventory/warehouse/transfer actions respect RBAC PermissionGuard (inventory.warehouse.*, inventory.stock.view, inventory.stock.adjust, inventory.stock.transfer) and surface 409 INSUFFICIENT_STOCK clearly"
  artifacts:
    - "apps/web/src/app/(app)/businessflow/inventory/page.tsx and transfers/page.tsx"
    - "apps/web/src/modules/businessflow/inventory/warehouse-dialog.tsx, stock-adjustment-dialog.tsx, create-transfer-dialog.tsx"
  key_links:
    - "Inventory page uses businessflow-api.ts listInventory, listStockMovements, createStockAdjustment, and warehouse CRUD endpoints"
    - "Transfers page uses businessflow-api.ts listTransfers, getTransfer, and createTransfer endpoints and invalidates inventory queries after transfer"
---

# Plan 2.12: Warehouses, Inventory Balances, Movements & Transfers UI (`apps/web`)

## Objective
Build `/businessflow/inventory` (Warehouses CRUD, Stock Balances with low/out-of-stock indicators, auditable Stock Adjustment modal, and Movement Ledger) and `/businessflow/transfers` (Stock Transfers history, detail view, and multi-line Create Transfer modal) in `apps/web`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-008`)
- `docs/03-design/DESIGN.md` (§6, §8, §10, §13, §14)
- `.gsd/phases/2/RESEARCH.md` (§3, §4.2)
- `apps/web/src/lib/businessflow-api.ts`

## Tasks

<task type="auto">
  <name>Implement Warehouses & Inventory page (/businessflow/inventory) with Balances, Adjustments, and Movements</name>
  <files>
    apps/web/src/modules/businessflow/inventory/warehouse-dialog.tsx
    apps/web/src/modules/businessflow/inventory/stock-adjustment-dialog.tsx
    apps/web/src/app/(app)/businessflow/inventory/page.tsx
  </files>
  <action>
    Implement Warehouses, Stock Balances, Adjustments, and Movements on `/businessflow/inventory` (`DESIGN.md` §8).

    Steps:
    1. Create `warehouse-dialog.tsx`: `CreateWarehouseSchema` / `UpdateWarehouseSchema` dialog (`name`, `code`, `address` via `Textarea`, `status`).
    2. Create `stock-adjustment-dialog.tsx`: `CreateStockAdjustmentSchema` dialog allowing user to select active `warehouseId`, active product variant (fetched from `listProducts({ status: 'ACTIVE', limit: 100 })`), signed non-zero integer `quantityChange`, mandatory `reason` (`min 3 chars`), and optional `notes`; displays current on-hand / reserved / available stock for the selected pair when available and resulting projected stock, surfacing `409 INSUFFICIENT_STOCK` errors inline.
    3. Create `/businessflow/inventory/page.tsx` with clean accessible tab switcher (`Stock Balances`, `Stock Movements`, `Warehouses`):
       - **Stock Balances tab** (`inventory.stock.view`): `FilterPanel` (`SearchInput`, Warehouse `SelectInput` with `'ALL'` sentinel, Low Stock toggle/select), `DataTable` showing Product / Variant / SKU, Warehouse, `On Hand`, `Reserved`, `Available`, and stock health `Badge` (`Out of Stock` danger when `available <= 0`, `Low Stock` warning when `available <= 10`, `In Stock` success), plus `+ Adjust Stock` action (`inventory.stock.adjust`).
       - **Stock Movements tab** (`inventory.stock.view`): `FilterPanel` (Warehouse `'ALL'`, Movement Type `'ALL'`, `DatePicker` from/to), `DataTable` showing timestamp, movement type badge, signed quantity (`+N` / `-N`), warehouse, product/SKU, reference (`PURCHASE_ORDER`, `SALES_ORDER`, `TRANSFER`, `ADJUSTMENT`), actor, and notes.
       - **Warehouses tab** (`inventory.warehouse.view`): `DataTable` of warehouses (`name`, `code`, `address`, `StatusBadge`), `+ New Warehouse` (`inventory.warehouse.create`), Edit (`inventory.warehouse.update`), Delete `ConfirmationDialog` (`inventory.warehouse.delete`, surfacing `409 CONFLICT` if warehouse has stock/orders).

    AVOID: Allowing direct inline editing of stock quantities without an auditable adjustment reason (`DESIGN.md` §8).
    USE: Dedicated `StockAdjustmentDialog` posting to `/businessflow/inventory/adjustments` and invalidating both `inventory` and `stock-movements` queries.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>`/businessflow/inventory` and its dialogs compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement Stock Transfers page (/businessflow/transfers) with Create Transfer modal and detail view</name>
  <files>
    apps/web/src/modules/businessflow/inventory/create-transfer-dialog.tsx
    apps/web/src/app/(app)/businessflow/transfers/page.tsx
  </files>
  <action>
    Implement Stock Transfers listing, detail inspection, and creation (`DESIGN.md` §6, §8, `BUSINESS_RULES.md` §6).

    Steps:
    1. Create `create-transfer-dialog.tsx` (`CreateInventoryTransferSchema`):
       - Selects active `sourceWarehouseId` and `destinationWarehouseId` (filtering/disabling matching warehouse so source != destination is enforced visually as well as in Zod).
       - Dynamic line items (`useFieldArray`) selecting active variants (showing source warehouse available stock hint if loaded) and integer `quantity >= 1`.
       - Optional `notes` (`Textarea`), submitting `createTransfer`, invalidating transfers, inventory balances, and movements queries, and displaying `409 INSUFFICIENT_STOCK` cleanly.
    2. Create `/businessflow/transfers/page.tsx`:
       - `PageHeader` with `+ New Transfer` button (`PermissionGuard` `inventory.stock.transfer`).
       - `FilterPanel` (Search + `Pagination`) and `DataTable` displaying Source Warehouse, Destination Warehouse, Item count / total units, `StatusBadge`, Created By, Created At, and "View" button opening a clean Transfer Detail modal (`getTransfer(id)`) listing each transferred SKU, product/variant name, and quantity.

    AVOID: Allowing duplicate variant rows or identical source & destination warehouses in the transfer form.
    USE: `CreateInventoryTransferSchema` validation + `PermissionGuard` + `LoadingState`/`EmptyState`/`ErrorState`.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
    pnpm --filter @workspace/web lint
  </verify>
  <done>`/businessflow/transfers` and `CreateTransferDialog` pass typecheck and lint cleanly.</done>
</task>

## Must-Haves
- [ ] `/businessflow/inventory` displays Stock Balances (with low/out-of-stock indicators), Stock Movements ledger, Warehouses management, and auditable Stock Adjustments
- [ ] `/businessflow/transfers` lists transfers, inspects line items, and creates multi-line transfers between distinct warehouses
- [ ] Both pages pass strict typecheck and lint with zero warnings/errors

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
