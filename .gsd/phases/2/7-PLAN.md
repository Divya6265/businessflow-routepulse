---
phase: 2
plan: 7
wave: 4
depends_on: ["4", "5", "6"]
files_modified:
  - apps/api/src/modules/businessflow/orders/purchase-orders.dto.ts
  - apps/api/src/modules/businessflow/orders/purchase-orders.service.ts
  - apps/api/src/modules/businessflow/orders/purchase-orders.controller.ts
  - apps/api/src/modules/businessflow/orders/purchase-orders.module.ts
  - apps/api/src/test/integration/purchase-orders.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "PurchaseOrdersService computes line totals and header subtotal, discountAmount, taxAmount, and totalAmount strictly from line items using exact bigint minor-unit arithmetic (NUMERIC(12, 2))"
    - "Purchase orders preserve product_name_snapshot and sku_snapshot at creation/draft edit, and block edits once status leaves DRAFT"
    - "Partial receiving (POST /purchase-orders/:id/receive) resolves receiving warehouse from request warehouseId falling back to defaultWarehouseId (422 if neither), prevents over-receiving, creates PURCHASE_RECEIPT movements via InventoryService, and honors Idempotency-Key atomically"
    - "POST /purchase-orders/:id/cancel enforces purchases.order.cancel permission and blocks cancellation once partially or fully received"
  artifacts:
    - "apps/api/src/modules/businessflow/orders/purchase-orders.module.ts exposes PurchaseOrdersController and PurchaseOrdersService"
    - "apps/api/src/test/integration/purchase-orders.spec.ts verifies decimal totals, snapshots, multi-warehouse partial receiving, over-receive rejection, cancel transitions, and Idempotency-Key behavior"
  key_links:
    - "PurchaseOrdersService calls InventoryService.receiveStockInTx inside the same transaction as order item receivedQuantity updates and IdempotencyService persistence"
    - "PurchaseOrdersController uses @HttpCode(HttpStatus.OK) on confirm, receive, and cancel so original and replayed responses return consistent status 200 envelopes"
---

# Plan 2.7: Purchase Orders & Partial Receiving with Idempotency (`apps/api`)

## Objective
Implement `PurchaseOrdersModule` (`/api/v1/businessflow/purchase-orders` — Draft CRUD with exact `bigint` minor-unit totals and historical snapshots, `confirm`, `cancel` with `purchases.order.cancel`, and transactional partial `receive` using `warehouseId ?? defaultWarehouseId`, `InventoryService.receiveStockInTx`, and `IdempotencyService`), verified by integration tests against PostgreSQL.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-008`)
- `docs/01-product/BUSINESS_RULES.md` (§10, §15, §16)
- `docs/02-architecture/API.md` (§5.7, §8.2, §9)
- `docs/07-quality/TESTING_STRATEGY.md` (§3.3, §4)
- `.gsd/phases/2/RESEARCH.md` (§2.2, §2.3, §3)
- `packages/shared/src/common/money.ts`
- `apps/api/src/modules/businessflow/inventory/inventory.service.ts`

## Tasks

<task type="auto">
  <name>Implement PurchaseOrdersService with exact bigint totals, snapshots, partial receiving, and IdempotencyService</name>
  <files>
    apps/api/src/modules/businessflow/orders/purchase-orders.dto.ts
    apps/api/src/modules/businessflow/orders/purchase-orders.service.ts
  </files>
  <action>
    Implement Purchase Orders business rules and transactional receiving (`BUSINESS_RULES.md` §10, `DECISION-008`, `RESEARCH.md` §2.3, §3).

    Steps:
    1. Create `purchase-orders.dto.ts` wrapping `@workspace/shared` schemas (`CreatePurchaseOrderSchema`, `UpdatePurchaseOrderSchema`, `ReceivePurchaseOrderSchema`, `PurchaseOrderQuerySchema`) with `createZodDto`.
    2. Implement `PurchaseOrdersService`:
       - `create` & `update`:
         * Validate active non-deleted `supplierId` in `companyId`, optional active `defaultWarehouseId` in `companyId`, and active non-deleted `productVariantId`s (joining `products` to verify `product.status === 'ACTIVE' && product.deletedAt === null`).
         * On `update`, lock PO row `FOR UPDATE` and reject if `status !== 'DRAFT'` (`409 INVALID_STATUS_TRANSITION`).
         * Compute every line item (`calculateOrderLineTotals`) and header (`calculateOrderHeaderTotals`: `subtotal`, `discountAmount`, `taxAmount`, `totalAmount`) strictly via `@workspace/shared` `bigint` helpers; map discount > gross errors cleanly to `422 VALIDATION_ERROR`.
         * Snapshot `productNameSnapshot` (`${product.name} — ${variant.name}` or `product.name` for simple products) and `skuSnapshot` (`variant.sku`).
         * Generate unique `orderNumber` (`PO-${YYYYMMDD}-${random}` if omitted; map PG `23505` to `409 CONFLICT`), write `purchase_order.created` / `updated` audit log.
       - `list` & `getById`: paginated list with supplier/warehouse names, status/supplier/date filtering, allowlisted `sortBy`; `getById` returns PO header + ordered line items (`404 RESOURCE_NOT_FOUND` if missing or cross-company).
       - `confirm`: lock PO `FOR UPDATE`, verify `status === 'DRAFT'`, transition to `'CONFIRMED'`, write `purchase_order.confirmed` audit log.
       - `cancel`: lock PO `FOR UPDATE`, allow only `'DRAFT' | 'CONFIRMED'` (`409 INVALID_STATUS_TRANSITION` if `PARTIALLY_RECEIVED`, `RECEIVED`, or `CANCELLED`), transition to `'CANCELLED'`, write `purchase_order.cancelled` audit log.
       - `receive(companyId, userId, orderId, input, idempotencyKey?, ipAddress?)`:
         * Inside `runInTenantTransaction`, wrap in `IdempotencyService.execute({ tx, companyId, endpoint: \`POST:/businessflow/purchase-orders/\${orderId}/receive\`, idempotencyKey, requestPayload: { orderId, ...input }, execute: async () => { ... } })`.
         * Lock PO row `FOR UPDATE`; verify status in `['CONFIRMED', 'PARTIALLY_RECEIVED']` (`409 INVALID_STATUS_TRANSITION`).
         * Resolve `targetWarehouseId = input.warehouseId ?? po.defaultWarehouseId`; if missing throw `422 VALIDATION_ERROR` (`Receiving warehouse is required`). Validate warehouse is active & company-owned.
         * Lock PO items `FOR UPDATE`; validate every receipt line references an item on this PO, no duplicate `purchaseOrderItemId` in request, and `item.receivedQuantity + qty <= item.quantity` (`409 CONFLICT` if exceeding ordered quantity).
         * Update `purchase_order_items.receivedQuantity += qty`.
         * Call `InventoryService.receiveStockInTx(tx, { companyId, userId, warehouseId: targetWarehouseId, items: ..., referenceType: 'PURCHASE_ORDER', referenceId: po.id, notes: input.notes ?? \`Receipt for \${po.orderNumber}\` })`.
         * Recompute PO status (`RECEIVED` if all items have `receivedQuantity === quantity`, else `PARTIALLY_RECEIVED`), update `purchaseOrders`, write `purchase_order.received` audit log, and return updated `PurchaseOrderDetail`.

    AVOID: Updating `receivedQuantity` or inventory balances outside the idempotent transaction, or using `Number` floats for money totals.
    USE: `IdempotencyService.execute` + `InventoryService.receiveStockInTx` + `calculateOrderHeaderTotals`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`PurchaseOrdersService` and DTOs compile cleanly under strict TS.</done>
</task>

<task type="auto">
  <name>Implement PurchaseOrdersController and PurchaseOrdersModule</name>
  <files>
    apps/api/src/modules/businessflow/orders/purchase-orders.controller.ts
    apps/api/src/modules/businessflow/orders/purchase-orders.module.ts
  </files>
  <action>
    Expose all 7 Purchase Order REST endpoints (`API.md` §5.7) with RBAC permission guards and OpenAPI annotations.

    Steps:
    1. Create `PurchaseOrdersController` (`@Controller('businessflow/purchase-orders')`, `@ApiTags('Purchase Orders')`, `@ApiBearerAuth()`):
       - `GET /` (`@RequirePermissions('purchases.order.view')`)
       - `POST /` (`@RequirePermissions('purchases.order.create')`)
       - `GET /:id` (`@RequirePermissions('purchases.order.view')`, `ParseUuidPipe`)
       - `PATCH /:id` (`@RequirePermissions('purchases.order.update')`, `ParseUuidPipe`)
       - `POST /:id/confirm` (`@HttpCode(HttpStatus.OK)`, `@RequirePermissions('purchases.order.approve')`)
       - `POST /:id/receive` (`@HttpCode(HttpStatus.OK)`, `@RequirePermissions('purchases.order.receive')`, reads `@Headers('idempotency-key')`)
       - `POST /:id/cancel` (`@HttpCode(HttpStatus.OK)`, `@RequirePermissions('purchases.order.cancel')`)
    2. Create `PurchaseOrdersModule` importing `InventoryModule` and `IdempotencyModule`, exporting `PurchaseOrdersService`.

    AVOID: Returning `201` on `POST .../receive` initial call and `200` on replay, or forgetting `purchases.order.cancel`.
    USE: `@HttpCode(HttpStatus.OK)` on transition/action endpoints and explicit `@RequirePermissions` decorators.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`PurchaseOrdersController` and `PurchaseOrdersModule` compile cleanly.</done>
</task>

<task type="auto">
  <name>Write Purchase Orders integration tests covering exact totals, snapshots, partial receipts, and Idempotency-Key</name>
  <files>
    apps/api/src/test/integration/purchase-orders.spec.ts
  </files>
  <action>
    Test `PurchaseOrdersService` via Nest `Test.createTestingModule({ imports: [DatabaseModule, AuditLogsModule, IdempotencyModule, PurchaseOrdersModule] })` against real PostgreSQL (`app_runtime`) (`TESTING_STRATEGY.md` §3.3, §4).

    Steps:
    1. Verify exact `bigint` line and header total calculation (`"19.99" * 3 - "5.00" + "2.48" = "57.45"` -> zero float drift) and snapshot preservation after renaming product / changing `costPrice`.
    2. Verify `DRAFT -> CONFIRMED`, blocking `PATCH` after `CONFIRMED`, and `cancel` allowed on `DRAFT`/`CONFIRMED` while blocked once `PARTIALLY_RECEIVED`.
    3. Verify missing `warehouseId` and missing `defaultWarehouseId` on `receive` returns `422 VALIDATION_ERROR`.
    4. Verify multi-warehouse partial receiving (`CONFIRMED` -> receive 4 into `WH1` -> `PARTIALLY_RECEIVED`, then receive remaining 6 into `WH2` -> `RECEIVED`) creates accurate `PURCHASE_RECEIPT` movements in each warehouse, and over-receiving rejects cleanly with zero partial mutation.
    5. Verify `Idempotency-Key`: replaying identical `receive` returns identical detail without duplicating stock/movements; reusing key with different quantity throws `409 DUPLICATE_IDEMPOTENCY_KEY`.

    AVOID: Skipping assertion on `stock_movements` count or warehouse-specific balances after partial receipts.
    USE: Real PostgreSQL queries verifying both `purchase_orders`, `inventory`, `stock_movements`, and `idempotency_keys`.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/purchase-orders.spec.ts
  </verify>
  <done>`purchase-orders.spec.ts` passes all totals, snapshot, partial receipt, over-receive, and idempotency tests.</done>
</task>

## Must-Haves
- [ ] `PurchaseOrdersModule` computes exact `bigint` minor-unit totals and preserves item snapshots
- [ ] Partial receiving resolves `warehouseId ?? defaultWarehouseId`, prevents over-receiving, records `PURCHASE_RECEIPT` movements, and enforces `Idempotency-Key`
- [ ] `purchase-orders.spec.ts` passes all functional, decimal, and idempotency assertions

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
