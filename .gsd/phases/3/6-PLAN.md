---
phase: 3
plan: 6
wave: 3
depends_on:
  - 3.3
  - 3.4
  - 3.5
files_modified:
  - apps/api/src/modules/routepulse/deliveries/deliveries.dto.ts
  - apps/api/src/modules/routepulse/deliveries/deliveries.service.ts
  - apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts
  - apps/api/src/modules/routepulse/deliveries/deliveries.module.ts
  - apps/api/src/modules/routepulse/routepulse.module.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.service.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.controller.ts
  - apps/api/src/app.module.ts
autonomous: true

must_haves:
  truths:
    - "Deliveries support multi-delivery allocation per sales order without exceeding ordered quantities per sales_order_item_id"
    - "POST /api/v1/routepulse/deliveries enforces Idempotency-Key safely in the same transaction"
    - "Lifecycle transitions (PENDING -> ASSIGNED -> IN_TRANSIT -> DELIVERED/FAILED, FAILED -> ASSIGNED/RETURNED, PENDING/ASSIGNED -> CANCELLED) are enforced atomically"
    - "Starting a delivery checks overlapping IN_TRANSIT driver/vehicle conflicts (409 CONFLICTING_ASSIGNMENT) and deducts reserved stock via SalesFulfillmentService"
    - "Completing a delivery requires deliveredAt + receivedBy, saves proof_of_delivery, and emits routepulse.delivery.delivered.v1 via transactional outbox"
    - "Failing a delivery requires failureReason and does NOT auto-increase inventory; returning to warehouse requires explicit POST /:id/return"
    - "GET /api/v1/businessflow/sales-orders/:id/deliveries returns real linked deliveries"
  artifacts:
    - "apps/api/src/modules/routepulse/deliveries/deliveries.service.ts"
    - "apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts"
    - "apps/api/src/modules/routepulse/routepulse.module.ts"
---

# Plan 3.6: RoutePulse Deliveries Module, POD Uploads & App Wiring

<objective>
Implement the complete RoutePulse Deliveries API (creation with multi-delivery allocation & `Idempotency-Key`, conflict-checked assignments, start/dispatch stock deduction, complete with POD, fail, explicit return to warehouse, cancel, presigned MinIO attachment endpoints), wire `RoutePulseModule` into `AppModule`, and return real linked deliveries from `GET /sales-orders/:id/deliveries`.

Purpose: Deliver the core RoutePulse operational workflow and complete the Sales-to-Delivery backend integration.
Output: `DeliveriesModule`, `RoutePulseModule`, updated `AppModule`, and live `/sales-orders/:id/deliveries`.
</objective>

<context>
Load for context:
- docs/01-product/BUSINESS_RULES.md
- docs/02-architecture/API.md
- docs/06-integrations/INTEGRATION_FLOWS.md
- apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts
- apps/api/src/modules/files/files.service.ts
- apps/api/src/infrastructure/outbox/outbox.service.ts
- apps/api/src/common/idempotency/idempotency.service.ts
- apps/api/src/app.module.ts
</context>

<tasks>

<task type="auto">
  <name>Implement Deliveries DTOs and DeliveriesService with full lifecycle & outbox events</name>
  <files>apps/api/src/modules/routepulse/deliveries/deliveries.dto.ts, apps/api/src/modules/routepulse/deliveries/deliveries.service.ts</files>
  <action>
    1. Create `deliveries.dto.ts` wrapping `@workspace/shared` schemas with `createZodDto`.
    2. Create `DeliveriesService` injecting `DatabaseService`, `IdempotencyService`, `OutboxService`, `AuditLogsService`, `SalesFulfillmentService`, `FilesService`:
       - **Resource-level helper**: if the caller lacks `routepulse.delivery.assign` (e.g. a `Driver` role), restrict `list` and `getById`/`start`/`complete`/`fail` to deliveries where the user is linked as the active assignment's `driver.userId`. Throw `403 PERMISSION_DENIED` or `404 RESOURCE_NOT_FOUND` for unassigned deliveries.
       - **`create(companyId, userId, input, idempotencyKey, ip)`**:
         - Runs inside `runInTenantTransaction` + `idempotencyService.execute` (`endpoint: 'POST:/routepulse/deliveries'`).
         - Calls `salesFulfillmentService.getOrderForDelivery(tx, companyId, input.salesOrderId)`.
         - Computes already-allocated quantities per `sales_order_item_id` across non-cancelled/non-returned deliveries (`status NOT IN ('CANCELLED', 'RETURNED')`). Rejects if any requested item exceeds remaining allocatable quantity (`409` or `422` `VALIDATION_ERROR`).
         - Generates `deliveryNumber` (e.g. `DLV-${timestamp/seq}` unique per company).
         - Inserts `deliveries` (`PENDING`), `delivery_items` (with product/SKU snapshots), emits `routepulse.delivery.created.v1` outbox event, audit logs `delivery.created`.
       - **`update`**: allowed only in `PENDING` or `ASSIGNED`.
       - **`assign(companyId, userId, id, { driverId, vehicleId }, ip)`**:
         - Locks delivery `FOR UPDATE`; allows from `PENDING` or `FAILED` (reassign/reschedule).
         - Validates driver & vehicle exist in `companyId`, `status = 'ACTIVE'`, `deletedAt IS NULL`.
         - Validates neither driver nor vehicle currently has an `IN_TRANSIT` assignment (`409 CONFLICTING_ASSIGNMENT`).
         - Marks any previous `ASSIGNED` assignment row `CANCELLED`, inserts new `delivery_assignments` row (`ASSIGNED`), updates delivery `status = 'ASSIGNED'` (clears `failureReason` when rescheduling from `FAILED`), emits `routepulse.delivery.assigned.v1`, audit logs `delivery.assigned`.
       - **`start(companyId, userId, id, actorPermissions, ip)`**:
         - Locks delivery `FOR UPDATE`; requires `status === 'ASSIGNED'`.
         - Checks active `delivery_assignments` row exists; sets assignment `status = 'IN_TRANSIT'`, `startedAt = now()`. Catch PG `23505` from partial unique indexes `delivery_assignments_active_driver_uq` / `delivery_assignments_active_vehicle_uq` and map to `409 CONFLICTING_ASSIGNMENT`.
         - Marks driver `availabilityStatus = 'ON_DELIVERY'`.
         - Calls `salesFulfillmentService.deductReservedStockOnDispatch(tx, ...)` (only once per delivery — check `delivery.dispatchedAt IS NULL` so rescheduled `FAILED → ASSIGNED → IN_TRANSIT` deliveries do NOT double-deduct stock!).
         - Sets delivery `status = 'IN_TRANSIT'`, `dispatchedAt = COALESCE(dispatched_at, now())`, emits `routepulse.delivery.in_transit.v1`, audit logs `delivery.started`.
       - **`complete(companyId, userId, id, input, actorPermissions, ip)`**:
         - Locks delivery `FOR UPDATE`; requires `status === 'IN_TRANSIT'`.
         - If `recipientSignatureFileId` provided, verifies file belongs to `companyId` via `filesService.getAuthorizedFile`.
         - Inserts `proof_of_delivery`, marks assignment `COMPLETED` (`completedAt = now()`), resets driver `availabilityStatus = 'AVAILABLE'`.
         - Computes whether all items on the originating sales order are now delivered (sum of `delivery_items.quantity` across `DELIVERED` deliveries for `sales_order_id`, compared against SO ordered quantities).
         - Updates delivery `status = 'DELIVERED'`, `deliveredAt = new Date(input.deliveredAt)`.
         - Emits `routepulse.delivery.delivered.v1` outbox event with `{ deliveryId, salesOrderId, deliveredAt, allItemsDelivered, anyItemDelivered: true }`.
       - **`fail(companyId, userId, id, input, actorPermissions, ip)`**:
         - Locks delivery `FOR UPDATE`; requires `status === 'IN_TRANSIT'`.
         - Requires `failureReason`. Marks assignment `COMPLETED`, resets driver `availabilityStatus = 'AVAILABLE'`.
         - Updates delivery `status = 'FAILED'`, `failureReason = input.failureReason`. Does NOT call inventory return!
         - Emits `routepulse.delivery.failed.v1`.
       - **`returnToWarehouse(companyId, userId, id, input, ip)`**:
         - Locks delivery `FOR UPDATE`; requires `status === 'FAILED'`.
         - Resolves `warehouseId` (from `input.warehouseId` or originating SO's `warehouseId`).
         - Calls `salesFulfillmentService.returnStockFromFailedDelivery(tx, ...)`.
         - Updates delivery `status = 'RETURNED'`, `returnedAt = now()`.
         - Emits `routepulse.delivery.returned.v1`.
       - **`cancel(companyId, userId, id, ip)`**:
         - Locks delivery `FOR UPDATE`; allows only `PENDING` or `ASSIGNED`.
         - Marks active assignment `CANCELLED`, updates delivery `status = 'CANCELLED'`, emits `routepulse.delivery.cancelled.v1`.
       - **`presignAttachment`** & **`attachEvidence`**: uses `FilesService` to create tenant-scoped presigned PUT URLs and link `delivery_attachments`.
       - **`listBySalesOrder(companyId, salesOrderId)`**: returns linked deliveries for `GET /businessflow/sales-orders/:id/deliveries` along with `remainingByOrderItemId`.
    AVOID: Double-deducting inventory when a `FAILED` delivery is reassigned and restarted; check `dispatchedAt` guard carefully.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>DeliveriesService compiles cleanly with full lifecycle, idempotency, conflict checks, and outbox event emission.</done>
</task>

<task type="auto">
  <name>Create DeliveriesController, RoutePulseModule, and wire into AppModule & SalesOrders</name>
  <files>apps/api/src/modules/routepulse/deliveries/deliveries.controller.ts, apps/api/src/modules/routepulse/deliveries/deliveries.module.ts, apps/api/src/modules/routepulse/routepulse.module.ts, apps/api/src/app.module.ts, apps/api/src/modules/businessflow/orders/sales-orders.service.ts, apps/api/src/modules/businessflow/orders/sales-orders.controller.ts</files>
  <action>
    1. Create `DeliveriesController` at `@Controller('routepulse/deliveries')`:
       - `GET /` (`routepulse.delivery.view`)
       - `POST /` (`routepulse.delivery.create`, `@ApiHeader({ name: 'Idempotency-Key' })`)
       - `GET /:id` (`routepulse.delivery.view`)
       - `PATCH /:id` (`routepulse.delivery.create`)
       - `POST /:id/assign` (`routepulse.delivery.assign`, HttpCode 200)
       - `POST /:id/start` (`routepulse.delivery.update_status`, HttpCode 200)
       - `POST /:id/complete` (`routepulse.delivery.update_status`, HttpCode 200)
       - `POST /:id/fail` (`routepulse.delivery.update_status`, HttpCode 200)
       - `POST /:id/return` (`routepulse.delivery.assign`, HttpCode 200)
       - `POST /:id/cancel` (`routepulse.delivery.cancel`, HttpCode 200)
       - `POST /:id/attachments/presign` (`routepulse.delivery.update_status`)
       - `POST /:id/proof-of-delivery` (`routepulse.delivery.update_status`, HttpCode 200)
    2. Create `DeliveriesModule` and `RoutePulseModule` (importing `FleetModule`, `DeliveriesModule`, `FilesModule`, `BusinessFlowModule`).
    3. Import `RoutePulseModule`, `StorageModule`, and `FilesModule` in `AppModule`.
    4. Wire `SalesOrdersService.listDeliveries(companyId, orderId)` to query deliveries linked to `orderId` (scoped to `companyId`) via SQL read or injected `DeliveriesService` without creating circular imports (cleanest: keep `DeliveriesModule` importing `BusinessFlowModule`, and query `sales_order` deliveries via a lightweight read query on `deliveries` + `delivery_items` inside `SalesOrdersService.listDeliveries` or pass via a read token — actually note `INTEGRATION_FLOWS.md` prefers module interface, so even simpler: register a `GET /api/v1/routepulse/deliveries?salesOrderId=...` and return linked summaries via a small `DeliveryLookupRegistry` or direct query; let's use a decoupled `registerSalesOrderDeliveryReader` callback or `@Optional()` token registered by `DeliveriesService.onModuleInit()`, zero circular deps and preserves strict module boundary!).
    AVOID: Creating circular NestJS module imports between `BusinessFlowModule` and `RoutePulseModule`.
  </action>
  <verify>pnpm --filter @workspace/api typecheck; pnpm --filter @workspace/api build</verify>
  <done>API typechecks and builds cleanly with `RoutePulseModule` wired into `AppModule`.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/api typecheck` passes
- [ ] `pnpm --filter @workspace/api build` passes
</verification>

<success_criteria>
- All RoutePulse REST endpoints are live, guarded by JWT + TenantContext + RBAC, and decoupled from BusinessFlow via explicit interfaces and transactional outbox.
</success_criteria>
