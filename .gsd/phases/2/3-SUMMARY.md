---
phase: 2
plan: 3
status: complete
completed_at: 2026-12-19T00:22:00+05:30
---

# Summary: Plan 2.3 — BusinessFlow 15-Table Drizzle Schema, RLS/Grants Migration & RLS Tests (`apps/api`)

## Results
- 3/3 tasks completed in `@workspace/api`.
- Defined all 15 Phase 2 Drizzle tables across `businessflow-catalog.schema.ts`, `businessflow-inventory.schema.ts`, `businessflow-partners.schema.ts`, `businessflow-orders.schema.ts`, and `idempotency.schema.ts`, re-exported from `schema/index.ts`.
- Generated `0002_businessflow_schema.sql` (28 total tables, composite `(company_id, id)` FKs, partial unique indexes for soft-deleted SKUs and active default variants, and `CHECK` constraints) and authored `0003_businessflow_rls_grants.sql` (`ENABLE` + `FORCE ROW LEVEL SECURITY` on all 15 tables plus `REVOKE UPDATE, DELETE` on `stock_movements` and `idempotency_keys` from `app_runtime`).
- Updated `resetTestDb()` in `src/test/helpers/test-db.ts` to truncate all 15 Phase 2 tables and added `src/test/integration/businessflow-rls.spec.ts`.

## Files Changed
- `apps/api/src/infrastructure/database/schema/{businessflow-catalog,businessflow-inventory,businessflow-partners,businessflow-orders,idempotency}.schema.ts`
- `apps/api/src/infrastructure/database/schema/index.ts`
- `apps/api/drizzle/{0002_businessflow_schema,0003_businessflow_rls_grants}.sql`
- `apps/api/drizzle/meta/{_journal.json,0002_snapshot.json}`
- `apps/api/src/test/helpers/test-db.ts`
- `apps/api/src/test/integration/businessflow-rls.spec.ts`

## Verification
- `pnpm --filter @workspace/api typecheck` → Exit code `0`.
- `pnpm --filter @workspace/api lint` → Exit code `0`.
- `pnpm --filter @workspace/api db:migrate`, `db:migrate:test`, `db:seed` → Applied cleanly on user terminal.
- `businessflow-rls.spec.ts` → `5/6` passed on first run; fixed alphabetical `CHECK` constraint assertion for `inventory_on_hand_nonneg_chk` / `inventory_available_nonneg_chk` / `inventory_reserved_nonneg_chk` (re-run requested alongside full API suite).
