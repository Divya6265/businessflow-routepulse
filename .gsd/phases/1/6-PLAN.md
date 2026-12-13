---
phase: 1
plan: 6
wave: 4
depends_on: ["03"]
files_modified:
  - apps/api/drizzle.config.ts
  - apps/api/vitest.config.ts
  - apps/api/src/infrastructure/database/schema/index.ts
  - apps/api/src/infrastructure/database/schema/users.schema.ts
  - apps/api/src/infrastructure/database/schema/companies.schema.ts
  - apps/api/src/infrastructure/database/schema/rbac.schema.ts
  - apps/api/src/infrastructure/database/schema/audit-outbox.schema.ts
  - apps/api/src/infrastructure/database/database.module.ts
  - apps/api/src/infrastructure/database/database.service.ts
  - apps/api/src/infrastructure/database/seed.ts
  - apps/api/src/test/helpers/test-db.ts
  - apps/api/drizzle/0000_core_schema.sql
  - apps/api/drizzle/0001_rls_triggers_pgboss.sql
  - apps/api/src/test/integration/rls-isolation.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "All 13 Core Platform tables, composite FKs, and partial unique indexes apply cleanly to both dev and test DBs via drizzle-kit migrate"
    - "ENABLE and FORCE ROW LEVEL SECURITY are active on hybrid and strict tenant tables, enforced under NOBYPASSRLS role app_runtime"
    - "Missing app.current_company_id fails closed on strict tenant tables; Company A context cannot read or mutate Company B records"
    - "membership_roles trigger rejects cross-company custom role assignment while permitting global system roles"
    - "pgboss schema is migrated by owner role and granted DML access to app_runtime"
  artifacts:
    - "apps/api/src/infrastructure/database/schema/*.ts defines all 13 Core Platform tables"
    - "apps/api/drizzle/*.sql contains Drizzle schema SQL plus inline FORCE RLS, policies, trigger, audit revoke, and pgboss setup"
    - "apps/api/src/infrastructure/database/database.service.ts exposes runInTenantTransaction, runInUserTransaction, runInWorkerTransaction, and runSystemTransaction"
    - "apps/api/src/test/integration/rls-isolation.spec.ts passes against real PostgreSQL as app_runtime (NOBYPASSRLS)"
  key_links:
    - "DatabaseService sets SET LOCAL app.current_company_id and app.current_user_id inside transactions so pooled connections never leak context"
    - "SECURITY DEFINER helper app_user_has_membership prevents companies <-> company_memberships RLS recursion during onboarding"
---

# Plan 1.6: Drizzle Core Schema, Inline RLS Migrations, `pg-boss` Setup & Seed (`apps/api`)

## Objective
Define all 13 Core Platform tables in Drizzle ORM, generate and apply versioned migrations containing inline custom PostgreSQL SQL (`FORCE ROW LEVEL SECURITY`, hybrid/strict RLS policies, `SECURITY DEFINER` onboarding helper, `membership_roles` tenant-role trigger, append-only `audit_logs`, `pgboss` schema + runtime grants for `app_runtime`), build `DatabaseService` transaction wrappers, implement idempotent RBAC + dev seeds, and prove RLS isolation against real PostgreSQL as `app_runtime`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-003`, `DECISION-005`, `DECISION-007`)
- `.gsd/phases/1/RESEARCH.md` (§2-3)
- `docs/02-architecture/DATABASE.md`
- `docs/02-architecture/MULTI_TENANCY.md`
- `docs/07-quality/TESTING_STRATEGY.md` (§2.4, §7)

## Tasks

<task type="auto">
  <name>Author Drizzle schema definitions for all 13 Core Platform tables</name>
  <files>
    apps/api/drizzle.config.ts
    apps/api/src/infrastructure/database/schema/index.ts
    apps/api/src/infrastructure/database/schema/users.schema.ts
    apps/api/src/infrastructure/database/schema/companies.schema.ts
    apps/api/src/infrastructure/database/schema/rbac.schema.ts
    apps/api/src/infrastructure/database/schema/audit-outbox.schema.ts
  </files>
  <action>
    Author Drizzle schema definitions in `apps/api/src/infrastructure/database/schema/` matching `DATABASE.md` §3 and `RESEARCH.md` §4.

    Steps:
    1. Create `apps/api/drizzle.config.ts` pointing to `src/infrastructure/database/schema/index.ts` and `drizzle/`, reading `MIGRATION_DATABASE_URL` (supporting override for test DB migration).
    2. `users.schema.ts`: `users` (`id`, `name`, `email` unique, `password_hash`, `status`, `email_verified_at`, `created_at`, `updated_at`), `user_sessions` (`id`, `user_id` FK, `active_company_id` nullable FK -> `companies.id`, `refresh_token_hash`, `previous_refresh_token_hash`, `rotated_at`, `token_family_id`, `device_name`, `user_agent`, `ip_address`, `expires_at`, `last_used_at`, `revoked_at`, `created_at`), `email_verification_tokens`, `password_reset_tokens`.
    3. `companies.schema.ts`: `companies` (`id`, `name`, `slug` unique, `email`, `phone`, `address`, `status`, `created_at`, `updated_at`), `company_memberships` (`id`, `company_id`, `user_id`, `status`, `joined_at`, `created_at`, `updated_at`, unique `(company_id, user_id)`, unique `(company_id, id)`), `company_invitations` (`id`, `company_id`, `email`, `role_id` FK, `token_hash`, `invited_by_user_id` FK, `status`, `expires_at`, `accepted_at`, `created_at`, `updated_at`).
    4. `rbac.schema.ts`: `roles` (`id`, `company_id` nullable FK -> `companies.id`, `name`, `slug`, `description`, `is_system`, `created_at`, `updated_at`, partial unique `(slug) WHERE company_id IS NULL` and `(company_id, slug) WHERE company_id IS NOT NULL`), `permissions` (`id`, `key` unique, `module`, `resource`, `action`, `description`, `created_at`), `role_permissions` (unique `(role_id, permission_id)`), `membership_roles` (`id`, `company_id`, `membership_id`, `role_id` FK -> `roles.id`, composite FK `(company_id, membership_id)` -> `company_memberships(company_id, id)`, unique `(membership_id, role_id)`).
    5. `audit-outbox.schema.ts`: `audit_logs` (`id`, `company_id` nullable, `user_id` nullable, `action`, `entity_type`, `entity_id`, `old_values` jsonb, `new_values` jsonb, `ip_address`, `created_at`), `outbox_events` (`id`, `company_id` nullable, `event_type`, `aggregate_type`, `aggregate_id`, `payload` jsonb, `occurred_at`, `processed_at`, `attempts`, `next_attempt_at`, `last_error`).

    AVOID: Adding a composite FK `(company_id, role_id)` on `membership_roles` against nullable `roles.company_id` (`RESEARCH.md` Decision 3).
    USE: Composite FK `(company_id, membership_id)` on `membership_roles` paired with a PostgreSQL trigger in Task 2.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>All 13 Core Platform Drizzle table schemas and constraints typecheck cleanly.</done>
</task>

<task type="auto">
  <name>Generate Drizzle migrations with inline RLS/triggers/pg-boss SQL and apply to dev & test DBs</name>
  <files>
    apps/api/drizzle/0000_core_schema.sql
    apps/api/drizzle/0001_rls_triggers_pgboss.sql
  </files>
  <action>
    Generate schema SQL and inline custom PostgreSQL SQL (`DECISION-007`), and migrate both dev and test databases.

    Steps:
    1. Run `pnpm --filter @workspace/api exec drizzle-kit generate --name=core_schema`.
    2. Run `pnpm --filter @workspace/api exec drizzle-kit generate --custom --name=rls_triggers_pgboss` and author the custom SQL migration:
       - `SECURITY DEFINER` helper `app_user_has_membership(target_company_id uuid)` checking active `company_memberships` for `NULLIF(current_setting('app.current_user_id', true), '')::uuid`.
       - `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on `companies`, `company_memberships`, `company_invitations`, `roles`, `membership_roles`, `audit_logs`, `outbox_events`.
       - Hybrid & strict RLS policies using `NULLIF(current_setting('app.current_company_id', true), '')::uuid`:
         * `companies`: `SELECT` (`id = current_company_id OR app_user_has_membership(id)`), `INSERT` (`current_user_id IS NOT NULL`), `UPDATE` (`id = current_company_id`).
         * `company_memberships`: `SELECT` (`company_id = current_company_id OR user_id = current_user_id`), `INSERT/UPDATE/DELETE` (`company_id = current_company_id` plus `INSERT` when `user_id = current_user_id`).
         * `roles`: `SELECT` (`company_id IS NULL OR company_id = current_company_id`), `INSERT/UPDATE/DELETE` (`company_id IS NOT NULL AND company_id = current_company_id`).
         * `company_invitations`: `SELECT/INSERT/UPDATE/DELETE` (`company_id = current_company_id`), plus `SELECT/UPDATE` when `lower(email) = lower(NULLIF(current_setting('app.current_user_email', true), ''))`.
         * `audit_logs`: `SELECT` (`company_id = current_company_id OR (company_id IS NULL AND user_id = current_user_id)`), `INSERT` (`company_id = current_company_id OR company_id IS NULL`), `REVOKE UPDATE, DELETE ON audit_logs FROM app_runtime`.
         * `outbox_events`: `SELECT/INSERT/UPDATE` (`company_id = current_company_id OR company_id IS NULL OR NULLIF(current_setting('app.worker_mode', true), '') = 'true'`).
         * `membership_roles`: strict `company_id = current_company_id` for `SELECT/INSERT/UPDATE/DELETE`.
       - `BEFORE INSERT OR UPDATE` trigger `enforce_membership_role_tenant` on `membership_roles` validating target role has `company_id IS NULL OR company_id = NEW.company_id`.
       - Create `pgboss` tables/functions/indexes (`PgBoss.getConstructionPlans('pgboss')` output embedded in custom migration) + `GRANT` DML/sequence/function execution privileges in `pgboss` and `public` (except `audit_logs` update/delete) to `app_runtime`, plus `ALTER DEFAULT PRIVILEGES IN SCHEMA public`.
    3. Configure `apps/api/package.json` scripts `"db:migrate"` (`drizzle-kit migrate`) and `"db:migrate:test"` (using `TEST_MIGRATION_DATABASE_URL`), and run both so dev and test DBs are migrated identically.

    AVOID: Letting `app_runtime` bypass RLS or omitting `FORCE ROW LEVEL SECURITY` (`RESEARCH.md` §3).
    USE: `drizzle-kit migrate` as the single migration runner (`DECISION-007`).
  </action>
  <verify>
    pnpm --filter @workspace/api db:migrate
    pnpm --filter @workspace/api db:migrate:test
  </verify>
  <done>Both dev (`businessflow_routepulse`) and test (`businessflow_routepulse_test`) databases migrate cleanly via `drizzle-kit migrate`.</done>
</task>

<task type="auto">
  <name>Implement DatabaseService transaction helpers, idempotent seed, test DB helper, and NOBYPASSRLS RLS tests</name>
  <files>
    apps/api/vitest.config.ts
    apps/api/src/infrastructure/database/database.module.ts
    apps/api/src/infrastructure/database/database.service.ts
    apps/api/src/infrastructure/database/seed.ts
    apps/api/src/test/helpers/test-db.ts
    apps/api/src/test/integration/rls-isolation.spec.ts
  </files>
  <action>
    Build `DatabaseModule`/`DatabaseService`, idempotent seed + reusable test DB helper, Vitest `unplugin-swc` config, and real PostgreSQL RLS integration tests.

    Steps:
    1. Create `apps/api/vitest.config.ts` using `unplugin-swc` (`swc.vite(...)`), `vite-tsconfig-paths`, and `fileParallelism: false` (prevents test-file truncation races against the shared PostgreSQL test database) (`RESEARCH.md` §2).
    2. Implement `DatabaseService` (`pg.Pool` using `DATABASE_URL` = `app_runtime` `NOBYPASSRLS`) with:
       - `runInTenantTransaction(companyId, fn, opts?)`: sets `SET LOCAL app.current_company_id`, optional `app.current_user_id`/`app.current_user_email`.
       - `runInUserTransaction(userId, fn, opts?)`: resets `app.current_company_id = ''`, sets `app.current_user_id` (+ optional `app.current_user_email`).
       - `runInWorkerTransaction(fn, companyId?)`: sets `app.worker_mode = 'true'` + optional `app.current_company_id`.
       - `runSystemTransaction(fn)`: resets tenant/user settings to `''`.
    3. Create `seed.ts` exporting `seedSystemRbac(db)` (idempotent upsert of all `PERMISSIONS` + 10 `SYSTEM_ROLES` + `role_permissions`) and `seedDevFixtures(db)` (Company A, Company B, verified sample users for local dev only; skipped in production). Create `apps/api/src/test/helpers/test-db.ts` exposing `resetTestDb()` (truncates mutable user/company tables using `TEST_MIGRATION_DATABASE_URL` and ensures `seedSystemRbac` is intact).
    4. Write `apps/api/src/test/integration/rls-isolation.spec.ts` connecting strictly via `TEST_DATABASE_URL` (`app_runtime` `NOBYPASSRLS`) verifying:
       - Missing `app.current_company_id` returns 0 rows and rejects inserts on `membership_roles`.
       - Company A context cannot `SELECT`, `UPDATE`, or `DELETE` Company B `membership_roles`, `company_invitations`, or `audit_logs`.
       - Sequential Company A -> Company B queries over a pooled single-connection pool (`max: 1`) never leak Company A rows.
       - Onboarding transaction (`runInUserTransaction`) creates `companies` + `company_memberships` + `membership_roles` without circular RLS error.
       - `membership_roles` trigger rejects assigning Company B custom role to Company A membership while permitting system roles (`company_id IS NULL`).
       - `app_runtime` `UPDATE`/`DELETE` on `audit_logs` fails with PostgreSQL permission error.

    AVOID: Running RLS integration tests as `postgres` superuser (`TESTING_STRATEGY.md` §2.4).
    USE: `TEST_DATABASE_URL` (`app_runtime` `NOBYPASSRLS`) with `Pool({ max: 1 })` pooling isolation test.
  </action>
  <verify>
    pnpm --filter @workspace/api db:seed
    pnpm --filter @workspace/api test -- src/test/integration/rls-isolation.spec.ts
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>Seed succeeds idempotently and all real-PostgreSQL `app_runtime` RLS, trigger, pooling, and audit immutability tests pass.</done>
</task>

## Must-Haves
- [ ] All 13 Core tables, composite FKs, partial unique indexes, and RLS policies apply cleanly to dev and test DBs via `drizzle-kit migrate`
- [ ] `DatabaseService` sets transaction-local `app.current_company_id` / `app.current_user_id` safely across pooled connections
- [ ] `pgboss` schema is migrated by owner role and accessible to `app_runtime`
- [ ] Real PostgreSQL integration tests as `app_runtime` (`NOBYPASSRLS`) prove fail-closed RLS, pooling hygiene, trigger enforcement, and `audit_logs` immutability

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
