---
phase: 2
plan: 8
status: complete
completed_at: 2026-12-19T13:43:00+05:30
---

# Summary: Plan 2.8 — Sales Orders (`apps/api`)

## Results
- 2/2 tasks completed in `@workspace/api`.
- Implemented `SalesOrdersController`, `SalesOrdersService`, `SalesOrdersModule`, and DTOs under `/api/v1/businessflow/sales-orders` with required `warehouse_id`, exact `bigint` decimal totals, item snapshots, atomic multi-line reservation on confirm (`reserveStockInTx`), release on cancel (`releaseReservedStockInTx`), edit locks on `CONFIRMED` orders, and same-transaction `Idempotency-Key` support.
- Verified:
  - `pnpm --filter @workspace/api typecheck` passed (`0` errors)
  - `pnpm --filter @workspace/api lint` passed (`0` errors)
  - `pnpm --filter @workspace/api test -- src/test/integration/sales-orders.spec.ts` passed (`2/2` tests, `3.99s`)

## Files Changed
- `apps/api/src/modules/businessflow/orders/sales-orders.dto.ts`
- `apps/api/src/modules/businessflow/orders/sales-orders.service.ts`
- `apps/api/src/modules/businessflow/orders/sales-orders.controller.ts`
- `apps/api/src/modules/businessflow/orders/sales-orders.module.ts`
- `apps/api/src/test/integration/sales-orders.spec.ts`
