---
phase: 3
plan: 2
completed_at: 2026-12-22T22:20:30+05:30
duration_minutes: 5
---

# Summary: Plan 3.2 — Phase 3 Drizzle Schema, Inline RLS Migrations & DB Isolation Tests

## Results
- 3/3 tasks completed
- All verifications passed (typecheck, eslint on modified TS files, dev & test migrations `0004` & `0005`, and 5/5 `routepulse-rls.spec.ts` integration tests against `app_runtime`)
- Git commits skipped due to sandbox `.git/index.lock` permission denial (`fatal: Unable to create 'C:/Users/dell/Desktop/Learning/saas project/.git/index.lock': Permission denied`). Files and suggested commit messages are listed below.

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Define `files`, `processed_events`, and RoutePulse Drizzle schemas | Deferred (sandbox `.git/index.lock` denied) | ✅ |
| 2 | Write inline SQL migrations `0004` & `0005`, register in `_journal.json`, and update `resetTestDb()` | Deferred (sandbox `.git/index.lock` denied) | ✅ |
| 3 | Create `app_runtime` RLS, composite FK, partial unique index, and append-only integration tests | Deferred (sandbox `.git/index.lock` denied) | ✅ |

## Suggested Commits (for orchestrator / host outside sandbox)
1. `feat(phase-3): define files, processed_events, and RoutePulse Drizzle schemas`
   - `apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts`
   - `apps/api/src/infrastructure/database/schema/files.schema.ts`
   - `apps/api/src/infrastructure/database/schema/routepulse.schema.ts`
   - `apps/api/src/infrastructure/database/schema/index.ts`
2. `feat(phase-3): add migrations 0004 and 0005 for RoutePulse RLS and update resetTestDb`
   - `apps/api/drizzle/0004_routepulse_files_schema.sql`
   - `apps/api/drizzle/0005_routepulse_rls_grants.sql`
   - `apps/api/drizzle/meta/_journal.json`
   - `apps/api/src/test/helpers/test-db.ts`
3. `test(phase-3): add app_runtime RLS, composite FK, and constraint tests for RoutePulse`
   - `apps/api/src/test/integration/routepulse-rls.spec.ts`

## Deviations Applied
- [Rule 1 - Bug] Initial `edit_file` on `businessflow-orders.schema.ts` matched both `purchaseOrderItems` and `salesOrderItems`; immediately reverted the unintended line on `purchaseOrderItems` so only `salesOrderItems` carries `sales_order_items_company_id_id_uq`.
- [Sandbox Constraint] `git add` failed once with `Permission denied` on `.git/index.lock`; did not retry per instructions.
- [Sandbox Constraint] Initial `db:migrate` / `db:migrate:test` timed out against `127.0.0.1:5433` inside the sandbox; re-ran with `BypassSandbox: true` to verify against live PostgreSQL.

## Files Changed
- `apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts` - Added `UNIQUE (company_id, id)` (`sales_order_items_company_id_id_uq`) on `sales_order_items`.
- `apps/api/src/infrastructure/database/schema/files.schema.ts` - Defined `files` (with `UNIQUE (company_id, id)`, unique `storage_key`, `file_size > 0` check) and `processed_events` (with `UNIQUE (company_id, event_id, consumer_name)`).
- `apps/api/src/infrastructure/database/schema/routepulse.schema.ts` - Defined `drivers`, `vehicles`, `deliveries`, `delivery_items`, `delivery_assignments`, `proof_of_delivery`, and `delivery_attachments` with composite `(company_id, ...)` FKs, `quantity > 0` check, and partial unique indexes (`drivers_company_license_uq`, `vehicles_company_registration_uq`, `delivery_assignments_active_driver_uq`, `delivery_assignments_active_vehicle_uq`).
- `apps/api/src/infrastructure/database/schema/index.ts` - Exported `files.schema` and `routepulse.schema`.
- `apps/api/drizzle/0004_routepulse_files_schema.sql` - Added DDL for `sales_order_items_company_id_id_uq`, all 9 tables, checks, composite FKs, and indexes/partial unique indexes.
- `apps/api/drizzle/0005_routepulse_rls_grants.sql` - Enabled and forced RLS with tenant isolation policies on all 9 tables; granted DML on mutable tables and `SELECT, INSERT` (with `REVOKE UPDATE, DELETE`) on `processed_events` to `app_runtime`.
- `apps/api/drizzle/meta/_journal.json` - Registered migration entries `idx: 4` (`0004_routepulse_files_schema`) and `idx: 5` (`0005_routepulse_rls_grants`).
- `apps/api/src/test/helpers/test-db.ts` - Added all 9 new tables in FK-safe order to `TRUNCATE TABLE` in `resetTestDb()`.
- `apps/api/src/test/integration/routepulse-rls.spec.ts` - Added 5 live PostgreSQL (`app_runtime`) integration tests covering fail-closed RLS, read/insert/update tenant isolation on `max: 1` pool reuse, cross-tenant composite FKs, partial unique indexes (`IN_TRANSIT` driver/vehicle conflicts, soft-deleted keys), `processed_events` uniqueness and append-only revokes, and positive `CHECK` constraints.

## Verification
- `pnpm --filter @workspace/api typecheck`: ✅ Passed (exit 0, both after Task 1 and after Task 3)
- `pnpm --filter @workspace/api exec eslint src/infrastructure/database/schema/businessflow-orders.schema.ts src/infrastructure/database/schema/files.schema.ts src/infrastructure/database/schema/routepulse.schema.ts src/infrastructure/database/schema/index.ts src/test/helpers/test-db.ts src/test/integration/routepulse-rls.spec.ts`: ✅ Passed (exit 0, 0 errors/warnings)
- `pnpm --filter @workspace/api db:migrate` (`BypassSandbox: true`): ✅ Passed (`[✓] migrations applied successfully!`)
- `pnpm --filter @workspace/api db:migrate:test` (`BypassSandbox: true`): ✅ Passed (`Test database migrations applied successfully.`)
- `pnpm --filter @workspace/api test src/test/integration/routepulse-rls.spec.ts` (`BypassSandbox: true`): ✅ Passed (`Test Files 1 passed (1)`, `Tests 5 passed (5)`, `2922ms`)

## Notes / Deferred
- Commit step deferred because `.git/index.lock` is blocked in this sandbox environment.
- No out-of-scope files were modified (`packages/shared`, storage/outbox files, and `.gsd/STATE.md` were left untouched).
