---
phase: 2
plan: 4
status: complete
completed_at: 2026-12-19T00:34:00+05:30
---

# Summary: Plan 2.4 — `IdempotencyModule`, `Warehouses`, `Inventory` & Concurrency Tests (`apps/api`)

## Results
- 3/3 tasks completed in `@workspace/api`.
- Implemented `@Global() IdempotencyModule` + `IdempotencyService` using `pg_advisory_xact_lock`, canonical SHA-256 request hashing, same-transaction `idempotency_keys` persistence, exact replay, and `409 DUPLICATE_IDEMPOTENCY_KEY` on payload mismatch.
- Implemented `WarehousesController`/`Service` (`/api/v1/businessflow/warehouses`) and `InventoryController`/`Service` (`/api/v1/businessflow/inventory/*`) with signed append-only `stock_movements`, deterministic sorted-UUID `FOR UPDATE` locking, and exported transactional helpers (`receiveStockInTx`, `reserveStockInTx`, `releaseReservedStockInTx`).
- Added `src/common/database/pg-error.ts` and `src/test/integration/inventory-concurrency.spec.ts` (fixed `AppError.statusCode` assertions).

## Files Changed
- `apps/api/src/common/database/pg-error.ts`
- `apps/api/src/common/idempotency/{idempotency.service,idempotency.module}.ts`
- `apps/api/src/modules/businessflow/inventory/{warehouses,inventory}.{dto,service,controller}.ts`
- `apps/api/src/modules/businessflow/inventory/inventory.module.ts`
- `apps/api/src/test/integration/inventory-concurrency.spec.ts`
