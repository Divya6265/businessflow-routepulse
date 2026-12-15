---
phase: 2
plan: 4
wave: 3
depends_on: ["3"]
files_modified:
  - apps/api/src/common/idempotency/idempotency.service.ts
  - apps/api/src/common/idempotency/idempotency.module.ts
  - apps/api/src/modules/businessflow/inventory/warehouses.dto.ts
  - apps/api/src/modules/businessflow/inventory/warehouses.service.ts
  - apps/api/src/modules/businessflow/inventory/warehouses.controller.ts
  - apps/api/src/modules/businessflow/inventory/inventory.dto.ts
  - apps/api/src/modules/businessflow/inventory/inventory.service.ts
  - apps/api/src/modules/businessflow/inventory/inventory.controller.ts
  - apps/api/src/modules/businessflow/inventory/inventory.module.ts
  - apps/api/src/test/integration/inventory-concurrency.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "IdempotencyService serializes concurrent duplicate keys via pg_advisory_xact_lock(hashtextextended(...)), replays matching payload responses inside the same transaction, and rejects mismatched payloads with 409 DUPLICATE_IDEMPOTENCY_KEY"
    - "Warehouses CRUD enforces unique company codes, tenant isolation, permission checks, and audit logging"
    - "InventoryService prevents negative stock, records every physical or reservation change as an append-only signed stock_movements row, and acquires multi-row FOR UPDATE locks in deterministic sorted UUID order"
    - "Concurrent bidirectional transfers (W1->W2 and W2->W1) succeed with zero deadlocks and preserve total stock conservation"
  artifacts:
    - "apps/api/src/common/idempotency/idempotency.module.ts exports IdempotencyService for BusinessFlow and Phase 3 RoutePulse"
    - "apps/api/src/modules/businessflow/inventory/inventory.module.ts exports WarehousesService and InventoryService (including receiveStockInTx, reserveStockInTx, releaseReservedStockInTx)"
    - "apps/api/src/test/integration/inventory-concurrency.spec.ts passes against real PostgreSQL"
  key_links:
    - "InventoryService sorts (warehouseId, productVariantId) in ASCII byte order before SELECT ... FOR UPDATE"
    - "Stock movements use signed integer quantities (+qty receive/transfer-in/reserve, -qty transfer-out/release, signed non-zero adjustment)"
---

# Plan 2.4: `IdempotencyModule`, `Warehouses`, `Inventory` & Concurrency Tests (`apps/api`)

## Objective
Implement the shared transactional `IdempotencyModule` (`pg_advisory_xact_lock` + canonical SHA-256 request hashing), `WarehousesController`/`Service` (`/api/v1/businessflow/warehouses`), and `InventoryController`/`Service` (`/api/v1/businessflow/inventory` — stock balances, append-only signed `stock_movements`, adjustments, deadlock-free sorted-UUID transfers, and exported transactional helpers for Purchase & Sales Orders), verified by real PostgreSQL concurrency and idempotency integration tests.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-003`, `DECISION-008`)
- `docs/01-product/BUSINESS_RULES.md` (§6, §14, §15, §16)
- `docs/02-architecture/API.md` (§5.3, §5.4, §8, §9)
- `docs/07-quality/TESTING_STRATEGY.md` (§3.3, §4, §7)
- `.gsd/phases/2/RESEARCH.md` (§2.2, §2.3)

## Tasks

<task type="auto">
  <name>Implement shared IdempotencyModule using pg_advisory_xact_lock and canonical SHA-256 hashing</name>
  <files>
    apps/api/src/common/idempotency/idempotency.service.ts
    apps/api/src/common/idempotency/idempotency.module.ts
  </files>
  <action>
    Create the reusable transactional idempotency service for BusinessFlow confirm/receive and future RoutePulse endpoints (`DECISION-008`, `RESEARCH.md` §2.3).

    Steps:
    1. Create `canonicalStringify(value: unknown): string` recursively sorting object keys deterministically, and `hashPayload(payload: unknown): string` returning SHA-256 hex digest.
    2. Implement `IdempotencyService.execute<T>({ tx, companyId, endpoint, idempotencyKey, requestPayload, statusCode = 200, execute })`:
       - If `!idempotencyKey`, run `execute()` directly and return `{ replayed: false, data }`.
       - Validate normalized `idempotencyKey` (non-empty `1..128` trimmed ASCII) via `IdempotencyKeySchema`; throw `422 VALIDATION_ERROR` if invalid.
       - Acquire transaction-scoped advisory lock: `await tx.execute(sql\`SELECT pg_advisory_xact_lock(hashtextextended(${`${companyId}:${endpoint}:${idempotencyKey}`}, 0))\`)`.
       - Compute `requestHash = hashPayload(requestPayload)` and query `idempotencyKeys` by `(companyId, endpoint, idempotencyKey)`.
       - If existing row found:
         * If `existing.requestHash !== requestHash`, throw `new AppError('DUPLICATE_IDEMPOTENCY_KEY', 409, 'Idempotency-Key was already used with a different request payload.')`.
         * Else return `{ replayed: true, data: existing.responseBody as T }`.
       - If miss: invoke `const result = await execute()`, insert `{ companyId, endpoint, idempotencyKey, requestHash, responseStatus: statusCode, responseBody: result }` into `idempotencyKeys` within `tx`, and return `{ replayed: false, data: result }`.
    3. Export `IdempotencyService` from `@Global() IdempotencyModule` (or importable module — marking `@Global()` like `AuditLogsModule` makes it cleanly injectable across BusinessFlow and RoutePulse modules).

    AVOID: Executing `execute()` before acquiring the advisory lock or persisting `idempotency_keys` outside the mutating transaction (which races under concurrent duplicate `POST` calls).
    USE: Transaction-scoped `pg_advisory_xact_lock` + single transactional `INSERT` on commit.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`IdempotencyService` and `IdempotencyModule` compile cleanly under strict TS.</done>
</task>

<task type="auto">
  <name>Implement Warehouses and Inventory services/controllers with signed movements and sorted-UUID locking</name>
  <files>
    apps/api/src/modules/businessflow/inventory/warehouses.dto.ts
    apps/api/src/modules/businessflow/inventory/warehouses.service.ts
    apps/api/src/modules/businessflow/inventory/warehouses.controller.ts
    apps/api/src/modules/businessflow/inventory/inventory.dto.ts
    apps/api/src/modules/businessflow/inventory/inventory.service.ts
    apps/api/src/modules/businessflow/inventory/inventory.controller.ts
    apps/api/src/modules/businessflow/inventory/inventory.module.ts
  </files>
  <action>
    Implement Warehouses CRUD, Inventory balances, append-only signed Stock Movements, Adjustments, and Deadlock-Free Transfers (`API.md` §5.3–5.4, `BUSINESS_RULES.md` §6, `RESEARCH.md` §2.2).

    Steps:
    1. Create `warehouses.dto.ts`, `warehouses.service.ts`, and `warehouses.controller.ts` (`/api/v1/businessflow/warehouses`):
       - `GET /` (`inventory.warehouse.view`): paginated/searchable/filterable list (`status`, allowlisted `sortBy`: `name`, `code`, `created_at`).
       - `POST /` (`inventory.warehouse.create`): checks unique `(companyId, code)` (mapping PG `23505` to `409 CONFLICT`), logs `warehouse.created`.
       - `GET /:id` (`inventory.warehouse.view`), `PATCH /:id` (`inventory.warehouse.update`, logs `warehouse.updated`), `DELETE /:id` (`inventory.warehouse.delete`): rejects deletion if referenced by `inventory`, `stock_movements`, `inventory_transfers`, `purchase_orders`, or `sales_orders` (`409 CONFLICT` advising deactivation instead), else deletes and logs `warehouse.deleted`.
    2. Create `inventory.dto.ts`, `inventory.service.ts`, and `inventory.controller.ts` (`/api/v1/businessflow/inventory`):
       - Export `sortInventoryKeys(keys)` deduplicating `{ warehouseId, productVariantId }` pairs and sorting in deterministic ASCII UUID order (`a.warehouseId < b.warehouseId`, then `a.productVariantId < b.productVariantId`).
       - Export transactional helpers inside `InventoryService` for reuse by Orders:
         * `receiveStockInTx(tx, { companyId, userId, warehouseId, items, referenceType, referenceId, notes })`: consolidates items by `productVariantId`, seeds zero `inventory` rows via `onConflictDoNothing`, locks sorted keys `FOR UPDATE`, increments `quantityOnHand += qty`, inserts `PURCHASE_RECEIPT` movement (`quantity: +qty`).
         * `reserveStockInTx(tx, { companyId, userId, warehouseId, items, referenceType, referenceId, notes })`: consolidates items by `productVariantId`, locks sorted keys `FOR UPDATE`, verifies every row exists and `quantityOnHand - quantityReserved >= qty` (else throws `409 INSUFFICIENT_STOCK`), increments `quantityReserved += qty`, inserts `RESERVATION` movement (`quantity: +qty`).
         * `releaseReservedStockInTx(tx, { companyId, userId, warehouseId, items, referenceType, referenceId, notes })`: consolidates items by `productVariantId`, locks sorted keys `FOR UPDATE`, verifies `quantityReserved >= qty`, decrements `quantityReserved -= qty`, inserts `RELEASE` movement (`quantity: -qty`).
       - `GET /inventory` (`inventory.stock.view`): paginated balances joined with `warehouses`, `product_variants`, and `products` (computed `quantityAvailable = quantityOnHand - quantityReserved`, optional `warehouseId`, `productVariantId`, `lowStock` filter where `onHand - reserved <= threshold`, `search`, allowlisted `sortBy`).
       - `GET /inventory/:id` (`inventory.stock.view`): single balance record within company (`404` if missing).
       - `GET /inventory/movements` (`inventory.stock.view`): paginated ledger joined with warehouse, variant, product, and actor email/name, filterable by `warehouseId`, `productVariantId`, `movementType`, `from`, `to`.
       - `POST /inventory/adjustments` (`inventory.stock.adjust`): validates active company-owned warehouse and active non-deleted variant; inside `runInTenantTransaction`, if `quantityChange > 0` upserts zero `inventory` row first; locks row `FOR UPDATE`; verifies `(row?.quantityOnHand ?? 0) + quantityChange >= (row?.quantityReserved ?? 0)` (else `409 INSUFFICIENT_STOCK`); updates `quantityOnHand`; inserts `stock_movements` (`movementType: 'ADJUSTMENT'`, `quantity: quantityChange`, `notes` combining reason + notes); logs `inventory.adjusted` via `AuditLogsService`.
       - `POST /inventory/transfers` (`inventory.stock.transfer`): validates active company-owned `sourceWarehouseId !== destinationWarehouseId`, active non-deleted variants; seeds zero rows for `(destinationWarehouseId, variantId)` in sorted order; locks ALL source + destination `(warehouseId, variantId)` pairs in **one deterministic sorted UUID order** `FOR UPDATE`; verifies source `quantityAvailable >= qty` (`409 INSUFFICIENT_STOCK`); updates source (`onHand - qty`) and destination (`onHand + qty`); creates `inventory_transfers` (`COMPLETED`) + `inventory_transfer_items`; inserts paired `TRANSFER_OUT` (`quantity: -qty`) and `TRANSFER_IN` (`quantity: +qty`) movements; logs `inventory.transferred`.
       - `GET /inventory/transfers` and `GET /inventory/transfers/:id` (`inventory.stock.view`).
    3. Wire `InventoryModule` exporting `WarehousesService` and `InventoryService`.

    AVOID: Modifying `inventory.quantityOnHand` without writing a `stock_movements` row, or locking source before destination without deterministic UUID sorting.
    USE: `DatabaseService.runInTenantTransaction` + sorted `FOR UPDATE` locking + explicit `AppError('INSUFFICIENT_STOCK', 409, ...)`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`WarehousesModule` and `InventoryModule` compile cleanly with all routes and transactional helpers.</done>
</task>

<task type="auto">
  <name>Write integration tests for Inventory, deadlock-free Transfers, and concurrent IdempotencyService</name>
  <files>
    apps/api/src/test/integration/inventory-concurrency.spec.ts
  </files>
  <action>
    Test `InventoryService`, `WarehousesService`, and `IdempotencyService` directly against real PostgreSQL (`app_runtime`) (`TESTING_STRATEGY.md` §3.2, §3.3, §4).

    Steps:
    1. Seed Company A, active user, product + variant, and two warehouses (`W1`, `W2`).
    2. Test positive and negative stock adjustments, verifying `quantityAvailable` calculation, `409 INSUFFICIENT_STOCK` when attempting to drop below `quantityReserved` or `0`, and immutable signed `stock_movements` records (`+20`, `-5`).
    3. Test **concurrent bidirectional transfers**: seed `W1 = 50` and `W2 = 50`, launch 6 interleaved `Promise.all` transfers (`W1 -> W2` and `W2 -> W1` simultaneously), assert zero PostgreSQL deadlock errors (`40P01`), all succeed (or cleanly fail with `409 INSUFFICIENT_STOCK` if bounded), and total stock across `W1 + W2 === 100`.
    4. Test **`IdempotencyService` concurrency & mismatch**: execute 5 concurrent calls with the same `(companyId, endpoint, idempotencyKey)` and identical payload -> callback executes **strictly once**, all 5 resolve identically; calling with same key and different payload throws `409 DUPLICATE_IDEMPOTENCY_KEY`; calling inside a rolled-back transaction persists zero `idempotency_keys` rows.

    AVOID: Running tests sequentially when proving deadlock avoidance or idempotency locking.
    USE: Concurrent `Promise.all` transactions over `DatabaseService` (`max: 10` pool).
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/inventory-concurrency.spec.ts
  </verify>
  <done>`inventory-concurrency.spec.ts` passes all adjustment, bidirectional transfer deadlock-avoidance, and concurrent idempotency assertions.</done>
</task>

## Must-Haves
- [ ] `IdempotencyService` safely serializes concurrent duplicates via `pg_advisory_xact_lock` and returns `409 DUPLICATE_IDEMPOTENCY_KEY` on payload mismatch
- [ ] `WarehousesController` and `InventoryController` implement `/api/v1/businessflow/warehouses` and `/api/v1/businessflow/inventory/*` with RBAC and tenant scoping
- [ ] Bidirectional transfers and concurrent inventory helpers acquire `FOR UPDATE` locks in sorted UUID order with zero deadlocks or negative stock

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
