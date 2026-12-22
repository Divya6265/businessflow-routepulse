---
phase: 3
plan: 4
wave: 2
depends_on:
  - 3.2
  - 3.3
files_modified:
  - apps/api/src/modules/businessflow/inventory/inventory.service.ts
  - apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.module.ts
  - apps/api/src/modules/businessflow/businessflow.module.ts
autonomous: true

must_haves:
  truths:
    - "BusinessFlow exposes SalesFulfillmentService as the sole internal interface for RoutePulse to validate sales orders, deduct reserved stock on dispatch, and return stock explicitly"
    - "InventoryService deductReservedStockInTx decrements both quantity_on_hand and quantity_reserved under sorted-UUID FOR UPDATE locks and logs a SALE stock movement"
    - "InventoryService returnStockInTx increments quantity_on_hand and logs a SALE_RETURN stock movement"
    - "SalesFulfillmentService consumes routepulse.delivery.* events idempotently using processed_events inside a tenant transaction"
  artifacts:
    - "apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts"
---

# Plan 3.4: BusinessFlow SalesFulfillmentService & Inventory Dispatch/Return Helpers

<objective>
Implement BusinessFlow's explicit cross-module application interface (`SalesFulfillmentService`) and atomic `InventoryService` dispatch/return helpers, plus register the idempotent `processed_events` outbox consumer with `OutboxWorker`.

Purpose: Preserve strict modular-monolith boundaries (`INTEGRATION_FLOWS.md` §5): RoutePulse never mutates `sales_orders` or `inventory` tables directly.
Output: `deductReservedStockInTx`, `returnStockInTx`, `SalesFulfillmentService`, and outbox handler registration.
</objective>

<context>
Load for context:
- docs/01-product/BUSINESS_RULES.md
- docs/06-integrations/INTEGRATION_FLOWS.md
- apps/api/src/modules/businessflow/inventory/inventory.service.ts
- apps/api/src/modules/businessflow/orders/sales-orders.module.ts
- apps/api/src/modules/businessflow/businessflow.module.ts
- apps/api/src/infrastructure/outbox/outbox.worker.ts
</context>

<tasks>

<task type="auto">
  <name>Add deductReservedStockInTx and returnStockInTx to InventoryService</name>
  <files>apps/api/src/modules/businessflow/inventory/inventory.service.ts</files>
  <action>
    Add two transactional methods following the exact sorted-UUID locking pattern of `reserveStockInTx` and `releaseReservedStockInTx`:
    1. `deductReservedStockInTx(tx, input: InventoryTxStockOperation)`:
       - Aggregates line quantities by `productVariantId`, acquires `FOR UPDATE` lock in sorted UUID order on `(company_id, warehouse_id, product_variant_id)`.
       - Validates `quantityReserved >= qty` and `quantityOnHand >= qty` (throws `409 INSUFFICIENT_STOCK` otherwise).
       - Decrements both `quantity_on_hand` and `quantity_reserved` by `qty` (keeps `quantity_available` unchanged).
       - Inserts immutable `stock_movements` row with `movementType: 'SALE'`, `quantity: -qty`, `referenceType: 'DELIVERY'`, `referenceId: input.referenceId`.
    2. `returnStockInTx(tx, input: InventoryTxStockOperation)`:
       - Aggregates line quantities by `productVariantId`, locks/upserts inventory rows in sorted UUID order.
       - Increments `quantity_on_hand` by `qty`.
       - Inserts immutable `stock_movements` row with `movementType: 'SALE_RETURN'`, `quantity: qty`, `referenceType: 'DELIVERY_RETURN'`, `referenceId: input.referenceId`.
    AVOID: Modifying `inventory` without inserting a matching `stock_movements` row or locking rows out of sorted UUID order.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>Both inventory helpers compile and follow sorted-UUID locking + append-only movement rules.</done>
</task>

<task type="auto">
  <name>Create SalesFulfillmentService and register idempotent outbox consumer</name>
  <files>apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts, apps/api/src/modules/businessflow/orders/sales-orders.module.ts, apps/api/src/modules/businessflow/businessflow.module.ts</files>
  <action>
    1. Create `SalesFulfillmentService` (`implements OnModuleInit`) injecting `DatabaseService`, `InventoryService`, `AuditLogsService`, `OutboxWorker`:
       - `getOrderForDelivery(tx, companyId, salesOrderId)`: locks SO row `FOR UPDATE`, validates exists in `companyId`, status in `['CONFIRMED', 'PROCESSING', 'PARTIALLY_DELIVERED']` (throws `409 INVALID_STATUS_TRANSITION` otherwise), loads customer snapshot (`name`, `phone`, `shippingAddress`, `billingAddress`), warehouse ID, and `sales_order_items`.
       - `deductReservedStockOnDispatch(tx, input: { companyId, userId, warehouseId, deliveryId, deliveryNumber, items })`: delegates to `inventoryService.deductReservedStockInTx`.
       - `returnStockFromFailedDelivery(tx, input: { companyId, userId, warehouseId, deliveryId, deliveryNumber, items, notes })`: validates warehouse belongs to `companyId` and is `ACTIVE`, delegates to `inventoryService.returnStockInTx`.
       - `applyDeliveryStatusEvent(jobPayload: DomainEventJobPayload)`: runs in `databaseService.runInTenantTransaction(companyId, async (tx) => ...)`:
         - Attempts `INSERT INTO processed_events (company_id, event_id, consumer_name) VALUES (companyId, outboxEventId, 'businessflow.sales_fulfillment') ON CONFLICT DO NOTHING RETURNING id`. If no row returned, return immediately (idempotent no-op).
         - For `routepulse.delivery.created.v1`: if SO is `CONFIRMED`, transition to `PROCESSING` and audit log.
         - For `routepulse.delivery.delivered.v1`: read `payload.allItemsDelivered` (boolean) and `payload.anyItemDelivered` (boolean) plus `salesOrderId`. Transition SO (`PROCESSING` / `PARTIALLY_DELIVERED` / `CONFIRMED`) to `DELIVERED` when `allItemsDelivered`, or `PARTIALLY_DELIVERED` when `anyItemDelivered`. Audit log the sync.
         - Note: Do NOT revert SO on `routepulse.delivery.failed.v1` or `returned.v1` automatically in MVP; record `processed_events` cleanly.
    2. In `onModuleInit()`, register handler on `OutboxWorker` for `['routepulse.delivery.created.v1', 'routepulse.delivery.delivered.v1', 'routepulse.delivery.failed.v1', 'routepulse.delivery.returned.v1', 'routepulse.delivery.cancelled.v1']`.
    3. Export `SalesFulfillmentService` from `SalesOrdersModule` and `BusinessFlowModule`.
    AVOID: Silently skipping `processed_events` or catching/swallowing errors before the transaction rolls back (must throw so `pg-boss` retries).
  </action>
  <verify>pnpm --filter @workspace/api typecheck; pnpm --filter @workspace/api test src/test/integration/sales-orders.spec.ts</verify>
  <done>SalesFulfillmentService compiles, exports cleanly, and existing `sales-orders.spec.ts` remains green.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/api typecheck` passes
- [ ] `sales-orders.spec.ts` passes with zero regressions
</verification>

<success_criteria>
- BusinessFlow exposes a clean cross-module interface for RoutePulse and processes outbox delivery events idempotently.
</success_criteria>
