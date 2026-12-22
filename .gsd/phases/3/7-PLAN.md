---
phase: 3
plan: 7
wave: 4
depends_on:
  - 3.6
files_modified:
  - apps/api/src/test/integration/routepulse-deliveries.spec.ts
  - apps/api/src/test/security/routepulse-isolation.spec.ts
autonomous: true

must_haves:
  truths:
    - "Integration tests verify multi-delivery allocation, over-allocation rejection, Idempotency-Key replay/409, stock deduction (SALE), failed delivery (no auto-return), explicit return (SALE_RETURN), and outbox sync to Sales Order status"
    - "Security tests verify Company A cannot read/update/assign/complete/cancel/attach Company B records"
    - "Security tests verify Driver role cannot access unassigned deliveries or perform manager actions (create/assign/cancel/return)"
    - "Concurrency test fires simultaneous start calls for two deliveries sharing a driver or vehicle and asserts exactly one succeeds (200) and one returns 409 CONFLICTING_ASSIGNMENT"
  artifacts:
    - "apps/api/src/test/integration/routepulse-deliveries.spec.ts"
    - "apps/api/src/test/security/routepulse-isolation.spec.ts"
---

# Plan 3.7: RoutePulse Integration, Outbox Sync, Concurrency & Security Tests

<objective>
Write comprehensive Supertest integration and security test suites covering the full RoutePulse lifecycle, multi-delivery allocation, `Idempotency-Key`, `pg-boss` outbox sync to BusinessFlow Sales Orders, cross-company isolation, driver resource-level RBAC, and concurrent `IN_TRANSIT` assignment conflicts.

Purpose: Empirically prove tenant isolation, RBAC enforcement, stock integrity, and concurrency safety before moving to frontend development.
Output: Passing `routepulse-deliveries.spec.ts` and `routepulse-isolation.spec.ts`.
</objective>

<context>
Load for context:
- apps/api/src/test/security/businessflow-isolation.spec.ts
- apps/api/src/test/security/businessflow-concurrency.spec.ts
- apps/api/src/modules/routepulse/deliveries/deliveries.service.ts
- apps/api/src/modules/businessflow/orders/sales-fulfillment.service.ts
</context>

<tasks>

<task type="auto">
  <name>Create RoutePulse lifecycle, allocation, and outbox sync integration tests</name>
  <files>apps/api/src/test/integration/routepulse-deliveries.spec.ts</files>
  <action>
    Write Supertest tests against live PostgreSQL (`app_runtime`) verifying:
    1. Creating two partial deliveries from a single CONFIRMED sales order succeeds; allocating > remaining quantity is rejected (`409` or `422`).
    2. Repeating `POST /api/v1/routepulse/deliveries` with same `Idempotency-Key` and identical payload replays original response without creating duplicate rows; different payload with same key returns `409 DUPLICATE_IDEMPOTENCY_KEY`.
    3. Full lifecycle: `assign` → `start` (verifies `onHand` & `reserved` decremented and `SALE` movement inserted) → `complete` (requires `deliveredAt` + `receivedBy`, writes `proof_of_delivery`).
    4. Triggering `OutboxWorker.dispatchPendingEvents()` and waiting/running `SalesFulfillmentService.applyDeliveryStatusEvent` transitions SO: `CONFIRMED → PROCESSING → PARTIALLY_DELIVERED → DELIVERED`; re-running the same event ID is an idempotent no-op via `processed_events`.
    5. Failed delivery flow: `start` → `fail` (requires `failureReason`, asserts `onHand` did NOT auto-increase) → `return` (asserts `onHand` increased and `SALE_RETURN` movement recorded).
    6. Reschedule flow: `start` → `fail` → `assign` (new driver) → `start` (asserts stock is NOT double-deducted because `dispatchedAt` was already set) → `complete`.
    7. Presign attachment endpoint returns `uploadUrl` + tenant-scoped `storageKey` (`companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}`) and rejects disallowed MIME types.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/routepulse-deliveries.spec.ts</verify>
  <done>All RoutePulse delivery lifecycle, allocation, idempotency, and outbox sync tests pass.</done>
</task>

<task type="auto">
  <name>Create cross-company isolation, driver RBAC, and concurrency security tests</name>
  <files>apps/api/src/test/security/routepulse-isolation.spec.ts</files>
  <action>
    Write Supertest security tests with Company A (Owner + Driver user) and Company B (Owner):
    1. Company A cannot GET/PATCH/DELETE Company B's drivers or vehicles (`404`).
    2. Company A cannot GET/assign/start/complete/fail/return/cancel/presign Company B's deliveries (`404`).
    3. Company A cannot create a delivery referencing Company B's sales order, or assign Company B's driver/vehicle to Company A's delivery (`404`).
    4. Driver user in Company A can view/start/complete ONLY their assigned delivery; accessing another driver's delivery returns `404`/`403`; calling manager endpoints (`POST /deliveries`, `POST /assign`, `POST /drivers`) returns `403`.
    5. Concurrent `IN_TRANSIT` assignment race: create two `ASSIGNED` deliveries using the same driver (or vehicle), fire `Promise.all([start(d1), start(d2)])`, verify exactly one returns `200` and the other returns `409 CONFLICTING_ASSIGNMENT`.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/security/routepulse-isolation.spec.ts</verify>
  <done>All cross-company isolation, RBAC, and concurrency tests pass.</done>
</task>

</tasks>

<verification>
- [ ] `routepulse-deliveries.spec.ts` passes
- [ ] `routepulse-isolation.spec.ts` passes
</verification>

<success_criteria>
- Backend RoutePulse integration, security, concurrency, and outbox sync are empirically verified against `app_runtime`.
</success_criteria>
