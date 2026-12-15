---
phase: 2
plan: 8
wave: 4
depends_on: ["4", "5", "6"]
files_modified:
  - apps/api/src/modules/businessflow/orders/sales-orders.dto.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.service.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.controller.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.module.ts
  - apps/api/src/test/integration/sales-orders.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "SalesOrdersService enforces required same-company warehouse_id, computes exact bigint minor-unit line and header totals (NUMERIC(12, 2)), and preserves historical product/SKU/price snapshots"
    - "POST /sales-orders/:id/confirm atomically reserves stock in sorted UUID order via InventoryService.reserveStockInTx (writing +qty RESERVATION stock_movements), rejects insufficient stock with 409 INSUFFICIENT_STOCK, and honors Idempotency-Key"
    - "Confirmed sales orders cannot be edited directly; cancelling a CONFIRMED order releases reserved stock via InventoryService.releaseReservedStockInTx (writing -qty RELEASE stock_movements)"
    - "GET /sales-orders/:id/deliveries validates tenant ownership and returns [] cleanly until Phase 3 RoutePulse deliveries are added"
  artifacts:
    - "apps/api/src/modules/businessflow/orders/sales-orders.module.ts exposes SalesOrdersController and SalesOrdersService"
    - "apps/api/src/test/integration/sales-orders.spec.ts verifies decimal math, snapshots, reservation on confirm, insufficient stock rollback, cancel release, and idempotency"
  key_links:
    - "SalesOrdersService aggregates multi-line variant quantities before calling InventoryService.reserveStockInTx / releaseReservedStockInTx"
    - "SalesOrdersController exposes GET /:id/deliveries ready for Phase 3 RoutePulse integration"
---

# Plan 2.8: Sales Orders & Transactional Stock Reservation (`apps/api`)

## Objective
Implement `SalesOrdersModule` (`/api/v1/businessflow/sales-orders` — Draft CRUD with required `warehouseId`, exact `bigint` minor-unit totals and snapshots, `confirm` reserving stock atomically with `IdempotencyService`, `cancel` releasing stock reservations, and `GET /:id/deliveries` tenant-scoped endpoint), verified by PostgreSQL integration tests.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-008`)
- `docs/01-product/BUSINESS_RULES.md` (§9, §15, §16)
- `docs/02-architecture/API.md` (§5.8, §8.2, §9)
- `docs/07-quality/TESTING_STRATEGY.md` (§3.2, §3.3, §4)
- `.gsd/phases/2/RESEARCH.md` (§2.2, §2.3, §3)
- `packages/shared/src/common/money.ts`
- `apps/api/src/modules/businessflow/inventory/inventory.service.ts`

## Tasks

<task type="auto">
  <name>Implement SalesOrdersService with required warehouseId, exact bigint totals, confirm reservation, and cancel release</name>
  <files>
    apps/api/src/modules/businessflow/orders/sales-orders.dto.ts
    apps/api/src/modules/businessflow/orders/sales-orders.service.ts
  </files>
  <action>
    Implement Sales Orders lifecycle, stock reservation, release, and exact decimal pricing (`BUSINESS_RULES.md` §9, `DECISION-008`, `RESEARCH.md` §2.2, §2.3, §3).

    Steps:
    1. Create `sales-orders.dto.ts` wrapping `@workspace/shared` schemas (`CreateSalesOrderSchema`, `UpdateSalesOrderSchema`, `SalesOrderQuerySchema`) with `createZodDto`.
    2. Implement `SalesOrdersService`:
       - `create` & `update`:
         * Validate active non-deleted `customerId`, active `warehouseId`, and active non-deleted `productVariantId`s (with active non-deleted parent product) in `companyId`.
         * On `update`, lock SO row `FOR UPDATE` and reject if `status !== 'DRAFT'` (`409 INVALID_STATUS_TRANSITION`, "Confirmed sales orders cannot be edited; cancel and recreate instead").
         * Compute line & header totals strictly via `calculateOrderLineTotals` and `calculateOrderHeaderTotals` (`bigint` cents).
         * Snapshot `productNameSnapshot` and `skuSnapshot`; generate unique `orderNumber` (`SO-${YYYYMMDD}-${random}` if omitted); record `sales_order.created` / `updated` audit log.
       - `list` & `getById`: paginated list with customer/warehouse names, status/customer/warehouse/date filtering, allowlisted `sortBy`; `getById` returns header + line items (`404` if missing/other company).
       - `confirm(companyId, userId, orderId, idempotencyKey?, ipAddress?)`:
         * Inside `runInTenantTransaction`, wrap in `IdempotencyService.execute({ tx, companyId, endpoint: \`POST:/businessflow/sales-orders/\${orderId}/confirm\`, idempotencyKey, requestPayload: { orderId }, execute: async () => { ... } })`.
         * Lock SO row `FOR UPDATE`; verify `status === 'DRAFT'` (`409 INVALID_STATUS_TRANSITION`).
         * Fetch SO line items, aggregate quantities per `productVariantId`, and call `InventoryService.reserveStockInTx(tx, { companyId, userId, warehouseId: order.warehouseId, items, referenceType: 'SALES_ORDER', referenceId: order.id, notes: \`Reserved for \${order.orderNumber}\` })`.
         * Update `sales_orders.status = 'CONFIRMED'`, record `sales_order.confirmed` audit log, return updated `SalesOrderDetail`.
       - `cancel(companyId, userId, orderId, ipAddress?)`:
         * Lock SO row `FOR UPDATE`.
         * Allow `'DRAFT'` -> `'CANCELLED'` (no inventory movement) and `'CONFIRMED'` -> `'CANCELLED'` (calls `InventoryService.releaseReservedStockInTx` releasing all order items at `order.warehouseId` and recording `-qty` `RELEASE` movements).
         * Reject `'PROCESSING' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'CANCELLED'` with `409 INVALID_STATUS_TRANSITION`.
         * Record `sales_order.cancelled` audit log.
       - `listDeliveries(companyId, orderId)`: verify `sales_orders` row exists in `companyId` (`404` if missing), return `[]` in Phase 2 (ready for Phase 3 RoutePulse `deliveries` lookup).

    AVOID: Reserving stock one line at a time without consolidating/sorting or leaving partial reservations when a later line fails with `INSUFFICIENT_STOCK`.
    USE: Single transaction + `InventoryService.reserveStockInTx` (deterministic sorted UUID `FOR UPDATE`) + `IdempotencyService.execute`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`SalesOrdersService` and DTOs compile cleanly under strict TS.</done>
</task>

<task type="auto">
  <name>Implement SalesOrdersController and SalesOrdersModule</name>
  <files>
    apps/api/src/modules/businessflow/orders/sales-orders.controller.ts
    apps/api/src/modules/businessflow/orders/sales-orders.module.ts
  </files>
  <action>
    Expose all 7 Sales Order endpoints (`API.md` §5.8) with RBAC guards and Swagger metadata.

    Steps:
    1. Create `SalesOrdersController` (`@Controller('businessflow/sales-orders')`, `@ApiTags('Sales Orders')`, `@ApiBearerAuth()`):
       - `GET /` (`@RequirePermissions('sales.order.view')`)
       - `POST /` (`@RequirePermissions('sales.order.create')`)
       - `GET /:id` (`@RequirePermissions('sales.order.view')`, `ParseUuidPipe`)
       - `PATCH /:id` (`@RequirePermissions('sales.order.update')`, `ParseUuidPipe`)
       - `POST /:id/confirm` (`@HttpCode(HttpStatus.OK)`, `@RequirePermissions('sales.order.approve')`, reads `@Headers('idempotency-key')`)
       - `POST /:id/cancel` (`@HttpCode(HttpStatus.OK)`, `@RequirePermissions('sales.order.cancel')`)
       - `GET /:id/deliveries` (`@RequirePermissions('sales.order.view')`, `ParseUuidPipe`)
    2. Create `SalesOrdersModule` importing `InventoryModule` and `IdempotencyModule`, exporting `SalesOrdersService`.

    AVOID: Exposing `confirm` or `cancel` without `sales.order.approve` / `sales.order.cancel` permission guards.
    USE: `@HttpCode(HttpStatus.OK)` on `confirm`/`cancel` + `ParseUuidPipe`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`SalesOrdersController` and `SalesOrdersModule` compile cleanly.</done>
</task>

<task type="auto">
  <name>Write Sales Orders lifecycle, snapshot, reservation, and release integration tests</name>
  <files>
    apps/api/src/test/integration/sales-orders.spec.ts
  </files>
  <action>
    Test `SalesOrdersService` via Nest `Test.createTestingModule({ imports: [DatabaseModule, AuditLogsModule, IdempotencyModule, SalesOrdersModule] })` against real PostgreSQL (`app_runtime`) (`TESTING_STRATEGY.md` §3.2, §3.3, §4).

    Steps:
    1. Verify exact `bigint` pricing (`subtotal`, `discountAmount`, `taxAmount`, `totalAmount`) and verify mutating product/variant name & `sellingPrice` after order creation leaves historical SO snapshots untouched.
    2. Verify `confirm` reserves stock (`quantityReserved` increases, `+qty` `RESERVATION` movement written), `PATCH` on `CONFIRMED` order fails with `409 INVALID_STATUS_TRANSITION`, and multi-line order failing on line 2 (`409 INSUFFICIENT_STOCK`) rolls back line 1 completely (`quantityReserved === 0`).
    3. Verify `cancel` on `CONFIRMED` order releases reservation (`quantityReserved === 0`, `-qty` `RELEASE` movement written), and `cancel` on `DRAFT` succeeds without stock movement.
    4. Verify `confirm` with `Idempotency-Key` replays cleanly on retry without double-reserving stock.

    AVOID: Testing only happy-path single-line orders.
    USE: Multi-line partial-failure rollback test + snapshot immutability test + cancel release test.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/sales-orders.spec.ts
  </verify>
  <done>`sales-orders.spec.ts` passes all lifecycle, reservation, rollback, snapshot, and idempotency tests.</done>
</task>

## Must-Haves
- [ ] `SalesOrdersModule` enforces required `warehouseId`, exact `bigint` totals, immutable snapshots, and `DRAFT`-only edits
- [ ] `confirm` reserves stock atomically with `Idempotency-Key` support; `cancel` releases reserved stock cleanly
- [ ] `sales-orders.spec.ts` passes all reservation, rollback, and snapshot assertions

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
