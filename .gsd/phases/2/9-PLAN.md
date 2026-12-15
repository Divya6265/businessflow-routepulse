---
phase: 2
plan: 9
wave: 5
depends_on: ["7", "8"]
files_modified:
  - apps/api/src/modules/businessflow/businessflow.module.ts
  - apps/api/src/app.module.ts
  - apps/api/src/test/security/businessflow-isolation.spec.ts
  - apps/api/src/test/security/businessflow-concurrency.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "BusinessFlowModule registers CatalogModule, InventoryModule, PartnersModule, PurchaseOrdersModule, SalesOrdersModule and IdempotencyModule inside AppModule with clean Swagger/OpenAPI doc generation"
    - "Cross-company security suite proves Company B cannot read, create-against, update, or delete any Company A BusinessFlow resource (categories, products, variants, warehouses, inventory, movements, transfers, customers, suppliers, purchase orders, sales orders)"
    - "RBAC security tests prove Driver gets 403 on BusinessFlow, Sales Staff can view warehouses and create draft SOs but gets 403 on confirm/cancel/POs, and Purchase Staff gets 403 on PO cancel while Manager/Admin/Owner succeed"
    - "HTTP concurrency suite proves default-variant race safety, single-winner stock reservation under parallel confirm calls, and parallel Idempotency-Key retries + 409 payload mismatch"
  artifacts:
    - "apps/api/src/modules/businessflow/businessflow.module.ts and app.module.ts wire all BusinessFlow HTTP controllers"
    - "apps/api/src/test/security/businessflow-isolation.spec.ts passes full Supertest multi-tenant & RBAC checks"
    - "apps/api/src/test/security/businessflow-concurrency.spec.ts passes full Supertest HTTP concurrency & idempotency tests"
  key_links:
    - "TenantContextGuard, PermissionsGuard, ZodValidationPipe, ResponseEnvelopeInterceptor, and AllExceptionsFilter wrap every BusinessFlow controller"
    - "cleanupOpenApiDoc succeeds cleanly across all Phase 1 and Phase 2 DTOs"
---

# Plan 2.9: `BusinessFlowModule` App Wiring & Supertest Security + Concurrency Suites (`apps/api`)

## Objective
Create `BusinessFlowModule`, register `IdempotencyModule` and `BusinessFlowModule` in `AppModule`, verify clean NestJS bootstrap + OpenAPI schema generation (`cleanupOpenApiDoc`), and run comprehensive Supertest HTTP cross-company isolation, RBAC enforcement, default-variant concurrency, stock over-reservation prevention, and `Idempotency-Key` race/mismatch test suites.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-003`, `DECISION-004`, `DECISION-008`)
- `docs/02-architecture/API.md` (§5, §8)
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (§5, §12, §13)
- `docs/07-quality/TESTING_STRATEGY.md` (§2.1–2.3, §3.1–3.3, §8)
- `apps/api/src/app.module.ts`
- `apps/api/src/main.ts`

## Tasks

<task type="auto">
  <name>Create BusinessFlowModule, wire AppModule, and verify OpenAPI bootstrap</name>
  <files>
    apps/api/src/modules/businessflow/businessflow.module.ts
    apps/api/src/app.module.ts
  </files>
  <action>
    Register all BusinessFlow modules and `IdempotencyModule` cleanly into `AppModule` (`DECISION-001`).

    Steps:
    1. Create `apps/api/src/modules/businessflow/businessflow.module.ts` importing and re-exporting `CatalogModule`, `InventoryModule`, `PartnersModule`, `PurchaseOrdersModule`, and `SalesOrdersModule`.
    2. Update `apps/api/src/app.module.ts` to import `IdempotencyModule` and `BusinessFlowModule`.
    3. Verify `pnpm --filter @workspace/api build` and verify in tests that `SwaggerModule.createDocument` + `cleanupOpenApiDoc` builds cleanly without Zod serialization errors.

    AVOID: Introducing circular imports between `CatalogModule`, `InventoryModule`, `PurchaseOrdersModule`, and `SalesOrdersModule`.
    USE: Explicit acyclic dependency graph (`InventoryModule` + `CatalogModule` + `PartnersModule` -> `PurchaseOrdersModule` & `SalesOrdersModule` -> `BusinessFlowModule` -> `AppModule`).
  </action>
  <verify>
    pnpm --filter @workspace/api build
  </verify>
  <done>`BusinessFlowModule` and `AppModule` compile and build cleanly.</done>
</task>

<task type="auto">
  <name>Write Supertest Cross-Company Security, Spoofing & RBAC matrix tests for all BusinessFlow endpoints</name>
  <files>
    apps/api/src/test/security/businessflow-isolation.spec.ts
  </files>
  <action>
    Boot the full NestJS HTTP application via Supertest (`AllExceptionsFilter`, `JwtAuthGuard`, `TenantContextGuard`, `PermissionsGuard`, `ZodValidationPipe`, `ResponseEnvelopeInterceptor`) and verify all mandatory security cases (`TESTING_STRATEGY.md` §2.1–2.3).

    Steps:
    1. Seed Company A (`Owner A`, `Manager A`, `Sales Staff A`, `Purchase Staff A`, `Driver A`) and Company B (`Owner B`).
    2. Populate Company A records across every entity: Category, Product (multi-variant), Warehouse, Stock Adjustment, Transfer, Customer, Supplier, Purchase Order, Sales Order.
    3. **Cross-Company Access Isolation (`Owner B` vs Company A records):**
       - Verify `Owner B` targeting Company A IDs (`GET`, `PATCH`, `DELETE`, `POST .../confirm`, `POST .../receive`, `POST .../cancel`) returns `404 RESOURCE_NOT_FOUND` (under Company B context) or `403 TENANT_ACCESS_DENIED` (when sending `X-Company-Id: companyA`), never leaking Company A records.
       - Verify cross-company FK attempts (e.g., Company B creating Product with Company A `categoryId`, Transfer with Company A `warehouseId`, PO with Company A `supplierId`/`variantId`, SO with Company A `customerId`/`warehouseId`/`variantId`) are rejected (`404`/`422`/`403`) with zero DB rows created.
       - Verify header/body spoofing (`companyId` injected in JSON body or query param alongside Company B token) cannot access or write into Company A.
    4. **RBAC Permission Boundaries:**
       - `Driver A` receives `403 PERMISSION_DENIED` on Categories, Products, Warehouses, Inventory, Customers, Suppliers, Purchase Orders, and Sales Orders.
       - `Sales Staff A` can `GET /businessflow/warehouses` (`inventory.warehouse.view`), `GET /businessflow/products`, `POST /businessflow/customers`, and `POST/PATCH /businessflow/sales-orders`, but receives `403 PERMISSION_DENIED` on `POST /sales-orders/:id/confirm` (`sales.order.approve`), `POST /sales-orders/:id/cancel` (`sales.order.cancel`), and `POST /purchase-orders`.
       - `Purchase Staff A` can `POST /purchase-orders` & `POST /purchase-orders/:id/receive`, receives `403 PERMISSION_DENIED` on `POST /purchase-orders/:id/cancel`, while `Manager A` succeeds on `POST /purchase-orders/:id/cancel`.

    AVOID: Testing only `GET` routes, using mocked guards, or duplicating Nest bootstrap setup.
    USE: Existing `createTestApp()` and `resetTestDb()` helpers (`apps/api/src/test/helpers/`) with real Supertest requests against PostgreSQL (`app_runtime`).
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/businessflow-isolation.spec.ts
  </verify>
  <done>`businessflow-isolation.spec.ts` passes all cross-company isolation, spoofing, and RBAC boundary assertions.</done>
</task>

<task type="auto">
  <name>Write Supertest HTTP Concurrency & Idempotency race tests</name>
  <files>
    apps/api/src/test/security/businessflow-concurrency.spec.ts
  </files>
  <action>
    Verify critical Phase 2 concurrency and idempotency guarantees over real HTTP endpoints (`TESTING_STRATEGY.md` §3.1–3.3).

    Steps:
    1. **HTTP Default-Variant Race:** create multi-variant product (`v1` default, `v2`, `v3`), fire simultaneous `Promise.all` HTTP requests (`PATCH .../default-variant` to `v2`, `PATCH .../default-variant` to `v3`, `DELETE .../variants/v1` with replacement `v2`), verify valid HTTP responses (`200` or `404`/`409`) and `GET /products/:id` ends with **exactly 1 active default variant**.
    2. **HTTP Over-Reservation Race:** stock `WH-1` with `10` units of variant `v1`, create two `DRAFT` Sales Orders (`SO1` requesting `7` units, `SO2` requesting `7` units), fire `Promise.all([POST /sales-orders/SO1/confirm, POST /sales-orders/SO2/confirm])`:
       - Assert strictly one returns `200` (`CONFIRMED`) and the other returns `409 INSUFFICIENT_STOCK`.
       - Assert `GET /businessflow/inventory` shows `quantityOnHand = 10`, `quantityReserved = 7`, `quantityAvailable = 3`.
    3. **HTTP Concurrent `Idempotency-Key` & Payload Mismatch:**
       - Fire 3 concurrent `POST /purchase-orders/:id/receive` requests with identical `Idempotency-Key: <uuid>` and body (`qty: 4`) -> all 3 return `200`, PO shows `receivedQuantity = 4` (not `12`), inventory increases by `4` once.
       - Send another `POST /purchase-orders/:id/receive` with the **same** `Idempotency-Key` and a different body (`qty: 5`) -> returns `409 DUPLICATE_IDEMPOTENCY_KEY`.
       - Fire 3 concurrent `POST /sales-orders/:id/confirm` requests with identical `Idempotency-Key: <uuid>` -> all 3 return `200`, stock reserved once.
    4. Also verify OpenAPI document builds cleanly (`SwaggerModule.createDocument` + `cleanupOpenApiDoc`).

    AVOID: Sequential assertions when verifying HTTP race conditions or duplicating Nest app bootstrap.
    USE: Concurrent `Promise.all` Supertest calls via existing `createTestApp()` and `resetTestDb()` helpers.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/businessflow-concurrency.spec.ts
  </verify>
  <done>`businessflow-concurrency.spec.ts` passes all default-variant race, stock over-reservation, and idempotency concurrency/mismatch tests.</done>
</task>

## Must-Haves
- [ ] `BusinessFlowModule` and `IdempotencyModule` wired cleanly into `AppModule` with valid OpenAPI generation
- [ ] `businessflow-isolation.spec.ts` verifies cross-company isolation, body/header spoofing rejection, and role permission enforcement across all BusinessFlow endpoints
- [ ] `businessflow-concurrency.spec.ts` verifies HTTP default-variant atomicity, single-winner stock reservation, and concurrent `Idempotency-Key` replay + `409` mismatch

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
