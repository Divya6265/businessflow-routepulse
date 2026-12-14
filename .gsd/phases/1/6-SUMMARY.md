---
phase: 1
plan: 6
status: complete
completed_at: 2026-12-14T16:05:00+05:30
---

# Summary: Plan 1.6 — Drizzle Core Schema, Inline RLS Migrations, `pg-boss` Setup & Seed (`apps/api`)

## Results
- 3/3 tasks completed in `@workspace/api`.
- Authored all 13 Core Platform tables in Drizzle ORM (`users`, `user_sessions`, `email_verification_tokens`, `password_reset_tokens`, `companies`, `company_memberships`, `company_invitations`, `roles`, `permissions`, `role_permissions`, `membership_roles`, `audit_logs`, `outbox_events`).
- Generated `0000_core_schema.sql` and custom `0001_rls_triggers_pgboss.sql` (`app_user_has_membership` helper, `ENABLE/FORCE ROW LEVEL SECURITY` + hybrid/strict policies, `SECURITY DEFINER` `enforce_membership_role_tenant` trigger, `REVOKE UPDATE, DELETE ON audit_logs`, `pgboss` v12 schema + `app_runtime` grants) and migrated both dev and test DBs.
- Implemented `DatabaseService` (`set_config(..., true)` transaction wrappers), idempotent `seed.ts` (53 permissions, 10 system roles, dev fixtures), `test-db.ts`, and `rls-isolation.spec.ts` (`7/7` tests passed as `app_runtime` `NOBYPASSRLS`).

## Tasks Completed
| Task | Description | Status |
|---|---|---|
| 1 | Author Drizzle schema definitions for all 13 Core Platform tables | ✅ Verified |
| 2 | Generate Drizzle migrations with inline RLS/triggers/pg-boss SQL and apply to dev & test DBs | ✅ Verified |
| 3 | Implement DatabaseService transaction helpers, idempotent seed, test DB helper, and NOBYPASSRLS RLS tests | ✅ Verified |

## Files Changed
- `apps/api/package.json`, `apps/api/drizzle.config.ts`, `apps/api/vitest.config.ts`
- `apps/api/src/infrastructure/database/schema/{index.ts,users.schema.ts,companies.schema.ts,rbac.schema.ts,audit-outbox.schema.ts}`
- `apps/api/drizzle/{0000_core_schema.sql,0001_rls_triggers_pgboss.sql,meta/...}`
- `apps/api/src/infrastructure/database/{database.module.ts,database.service.ts,migrate-test.ts,seed.ts}`
- `apps/api/src/test/helpers/test-db.ts`
- `apps/api/src/test/integration/rls-isolation.spec.ts`

## Verification
- `pnpm --filter @workspace/api db:migrate` → `[✓] migrations applied successfully!`
- `pnpm --filter @workspace/api db:migrate:test` → `Test database migrations applied successfully.`
- `pnpm --filter @workspace/api db:seed` → `Seed completed: system RBAC + dev fixtures.`
- `pnpm --filter @workspace/api test src/test/integration/rls-isolation.spec.ts` → `1` test file passed, `7` tests passed (`app_runtime`, `rolsuper = false`, `rolbypassrls = false`).
- `pnpm --filter @workspace/api typecheck` → Exit code `0`.
- `pnpm --filter @workspace/api lint` → Exit code `0`.

## Wave 4 Snapshot
- **Objective:** Deliver shared UI shell composites/layouts (`packages/ui`) and Core Platform Drizzle schema + PostgreSQL RLS foundation (`apps/api`).
- **Verification:** `8/8` UI RTL tests + `7/7` PostgreSQL `NOBYPASSRLS` RLS integration tests + dev/test migrations + seed + typecheck + lint all passed.
- **Next Wave TODO:** Execute Wave 5 (`7-PLAN.md` NestJS bootstrap, `nestjs-zod` envelopes/OpenAPI, `pg-boss`, Mailpit mailer, and Outbox worker).
