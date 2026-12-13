---
phase: 1
researched_at: 2026-12-13
discovery_level: 2
---

# Phase 1 Research

## Objective
Verify host tooling readiness, compatible `pnpm` monorepo package versions (`strict: true` TypeScript), Drizzle ORM + `drizzle-kit migrate` inline custom SQL mechanics for PostgreSQL RLS (`NOBYPASSRLS` runtime role, global/hybrid/strict table classification, composite FKs, partial unique indexes), and the exact Phase 1 Core Platform tables, API endpoints, RBAC system roles/permissions, auth/invitation flows, and UI shell/tokens required before decomposing Phase 1 into `PLAN.md` files.

## Discovery Level
**Level 2** — Standard research (local environment verification + doc synthesis + package compatibility & PostgreSQL/Drizzle/pg-boss integration checks).

---

## Key Decisions

### Decision 1: Package Versions & Zod-First Alignment
**Question:** Which exact backend, frontend, shared, and test package versions work cleanly together in a `pnpm` workspace with TypeScript `strict: true`?
**Options Considered:**
1. **Zod v3 (`^3.25.0`) + `nestjs-zod` v5 + `@hookform/resolvers` v4/v5**: Mature ecosystem compatibility, zero edge-case risk with Swagger/OpenAPI generation.
2. **Zod v4 (`^4.0.0`) + `nestjs-zod` v5 (`cleanupOpenApiDoc`) + `@hookform/resolvers` v5**: Native `z.toJSONSchema()` support and faster validation; requires keeping `@hookform/resolvers` updated so `zodResolver` matches Zod v4 types.
**Decision:** Standardize on **NestJS 11 (`^11.x`) + `nestjs-zod` v5 (`^5.0.0`) + `zod` v4 (`^4.x`, or `^3.25.0` if any `@hookform/resolvers` type friction arises at install)**, **`drizzle-orm` `0.45.x` + `drizzle-kit` `0.31.x`** (matching stable generation, avoiding `1.0.0-rc`), **`pg-boss` `^12.x`**, and **`next` `15.x`/`16.x` + `tailwindcss` `4.x` + `shadcn/ui` (`--monorepo`)**.
**Confidence:** High (needs live `pnpm install` verification once `pnpm` is enabled on the host).

### Decision 2: `pg-boss` + `NOBYPASSRLS` Runtime Role Boundary
**Question:** How does `pg-boss` operate when `apps/api` connects via a dedicated non-superuser `NOBYPASSRLS` role (`DATABASE_URL`) that lacks schema DDL privileges?
**Options Considered:**
1. Allow `pg-boss` to auto-migrate at app startup (`migrate: true`), requiring DDL grants for the runtime role.
2. Pre-create and migrate the `pgboss` schema during DB migration/setup using the migration owner role, grant DML + sequence/function permissions on `pgboss` to the `NOBYPASSRLS` runtime role, and instantiate `PgBoss` with `migrate: false` (`schema: 'pgboss'`).
**Decision:** **Option 2 (`migrate: false` at runtime)**. Run `pg-boss` schema creation/migration via `pg-boss` CLI or `PgBoss.getConstructionPlans()` under the migration role, and grant `USAGE, SELECT, INSERT, UPDATE, DELETE` on `pgboss` tables/sequences/functions to the runtime role.
**Confidence:** High.

### Decision 3: Composite FK for `membership_roles` & Hybrid RLS Policy Design
**Question:** How should `membership_roles` enforce tenant consistency when `roles.company_id` is `NULL` for global system roles (`DATABASE.md` §3.4, §16)?
**Options Considered:**
1. PostgreSQL composite FK `(company_id, role_id) REFERENCES roles(company_id, id)` directly. *Fails* for system roles because `roles.company_id` is `NULL`, and `MATCH SIMPLE` cannot match a non-null `membership_roles.company_id` to `NULL` in `roles`.
2. Composite FK `(company_id, membership_id) REFERENCES company_memberships(company_id, id)` + single-column FK `role_id REFERENCES roles(id)` + a PostgreSQL `BEFORE INSERT OR UPDATE` trigger ensuring `(role.company_id IS NULL OR role.company_id = NEW.company_id)`.
**Decision:** **Option 2**. Enforces strict database-level tenant integrity for both global system roles and company-scoped custom roles without duplicating system roles into every company.
**Confidence:** High.

---

## Findings

### 1. Host Environment & Workspace State (Windows)
Direct inspection of the workspace and host shell revealed:
- **Repository state:** Documentation-only workspace (`AGENTS.md`, `DECISIONS.md`, `PROJECT_RULES.md`, `README.md`, `VERSION`, `.gsd/`, `docs/`, `adapters/`, `scripts/`). No `package.json`, `pnpm-workspace.yaml`, `docker-compose.yml`, `apps/`, or `packages/` exist yet.
- **Git:** `git version 2.47.0.windows.1` is installed (`C:\Program Files\Git\cmd\git.exe`), but `.git` is **not initialized yet** (`fatal: not a git repository`).
- **Node.js / npm / Corepack:** `node -v` is **`v24.14.0`**, `npm -v` is **`11.9.0`**, `corepack --version` is **`0.34.6`**.
- **pnpm (GAP):** `pnpm` is **not recognized on `PATH`**, and neither `%LOCALAPPDATA%\pnpm\pnpm.exe` nor `%APPDATA%\npm\pnpm.cmd` exists. Needs `corepack enable` + `corepack prepare pnpm@latest --activate` (or `npm install -g pnpm`) before workspace bootstrap.
- **Docker / PostgreSQL (GAP):** `docker` and `docker compose` are **not on `PATH`** (`C:\Program Files\Docker\Docker\resources\bin\docker.exe` is missing; `where.exe docker` returned empty). `wsl.exe` exists (`C:\Windows\System32\wsl.exe`) but returned `Wsl/E_ACCESSDENIED` inside the agent sandbox, and `Get-Service *postgres*` returned `InvalidOperationException` (Service Control Manager access denied inside sandbox). Local PostgreSQL / Docker Desktop availability outside the sandbox could not be confirmed and must be verified/installed by the developer before running `docker compose up` or DB integration tests.

### 2. Compatible Package Versions & Monorepo Patterns (`strict: true`)
| Layer | Package | Recommended Target | Key Integration Notes |
|---|---|---|---|
| Workspace | `pnpm` + `typescript` | `pnpm` v9+/v10+, TS `5.x` (`strict: true`) | Root `tsconfig.base.json` with `strict: true`; `apps/api/tsconfig.json` adds `experimentalDecorators: true` and `emitDecoratorMetadata: true`. |
| Shared Contracts | `zod` | `^4.x` (or `^3.25.0`) | `packages/shared` exports schemas, enums, error codes, and inferred TS types used by both `apps/api` and `apps/web` (`DECISION-007` in `DECISIONS.md:374`). |
| API Framework | `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/swagger`, `@nestjs/jwt`, `@nestjs/throttler` | NestJS `^11.x` | `nestjs-zod` v5 (`^5.0.0`) explicitly supports NestJS 10/11 and Zod v3/v4; use `ZodValidationPipe`, `ZodSerializerInterceptor`, and `cleanupOpenApiDoc` (replaces deprecated `patchNestJsSwagger`). |
| Database | `drizzle-orm`, `drizzle-kit`, `pg`, `@types/pg` | `drizzle-orm` `0.45.x`, `drizzle-kit` `0.31.x`, `pg` `^8.x` | Keep `drizzle-orm` and `drizzle-kit` on matching stable generation. Use `pg.Pool` + `drizzle(pool, { schema })`. |
| Auth & Email | `argon2`, `nodemailer`, `@types/nodemailer` | `argon2` `^0.45.x`, `nodemailer` `^6.x`–`^10.x` | Argon2id (`type: argon2.argon2id`) per `AUTHENTICATION_SECURITY.md:79`. Nodemailer targets Mailpit SMTP (`1025`) locally (`DECISIONS.md:367`). |
| Jobs | `pg-boss` | `^12.x` | Explicit `await boss.createQueue(name)` required before `send()`/`work()`; `work()` handler receives job array `([job]) => ...`; set `migrate: false` for non-superuser runtime role. |
| Frontend | `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `lucide-react`, `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers` | Next `15.x`/`16.x`, React `19.x`, Tailwind `4.x` | Initialize `packages/ui` with `shadcn@latest init --monorepo`; in `apps/web/app/globals.css`, add `@import "@workspace/ui/styles/globals.css";` and `@source "../../../packages/ui/src";` for Tailwind v4 utility scanning. |
| Testing | `vitest`, `unplugin-swc`, `@swc/core`, `vite-tsconfig-paths`, `supertest`, `@playwright/test`, `@testing-library/react` | `vitest` `^3.x`/`^4.x`+, `supertest` `^7.x`, `@playwright/test` `^1.x` | `apps/api/vitest.config.ts` **must** use `unplugin-swc` (`swc.vite(...)`) instead of ESBuild so NestJS DI parameter metadata (`emitDecoratorMetadata`) works in Vitest. |

### 3. Drizzle ORM + `drizzle-kit migrate` + Inline Custom SQL & PostgreSQL RLS

#### Role Separation (`DECISION-007`, `DECISIONS.md:377-378`)
- **Owner / Migration Role (`MIGRATION_DATABASE_URL`)**: Owns tables, runs `drizzle-kit migrate`, and runs `pg-boss` schema setup (`PgBoss.getConstructionPlans()` or `npx pg-boss migrate`).
- **Runtime Role (`DATABASE_URL`)**: Provisioned via Docker init SQL (`postgres/init/01-roles.sql`) as `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`. Granted `USAGE` on `public` and `pgboss` plus DML (`SELECT, INSERT, UPDATE, DELETE`) and sequence/function permissions via inline custom SQL in Drizzle migrations (`ALTER DEFAULT PRIVILEGES FOR ROLE <owner> IN SCHEMA public GRANT ... TO <runtime_role>`).

#### Custom SQL in Drizzle Migrations (`DECISIONS.md:373`)
1. Define schema constraints natively in Drizzle TS where supported:
   - Composite FKs: `foreignKey({ columns: [table.companyId, table.membershipId], foreignColumns: [companyMemberships.companyId, companyMemberships.id], name: '...' })` paired with `unique('...').on(table.companyId, table.id)` on parent tables.
   - Partial unique indexes: `uniqueIndex('...').on(table.companyId, table.slug).where(sql\`${table.companyId} IS NOT NULL\`)`.
   - RLS flag & policies: `pgTable.withRLS(...)` and `pgPolicy(...)`.
2. Generate schema migrations with `drizzle-kit generate`, then run `drizzle-kit generate --custom --name=<migration_name>` to append raw SQL inside the same versioned `drizzle/` migration folder for items Drizzle does not emit natively:
   - `ALTER TABLE "..." FORCE ROW LEVEL SECURITY;` (prevents accidental bypass even if table ownership ever aligns).
   - Runtime role `GRANT` / `ALTER DEFAULT PRIVILEGES` statements.
   - Trigger on `membership_roles` validating `role.company_id IS NULL OR role.company_id = NEW.company_id`.
   - `pgboss` schema creation & grants (or `pg-boss` migration CLI step).
3. Run `drizzle-kit migrate` as the single migration runner (`TESTING_STRATEGY.md:473`, `DECISIONS.md:373`).

#### Explicit RLS Table Classification (`DECISION-007`, `DECISIONS.md:378`)
Per `MULTI_TENANCY.md:171-201`, `DATABASE.md:818-824`, and `DECISIONS.md:378`:
1. **Global Tables (No `company_id`; RLS not enabled — protected by auth/service layer):**
   - `users`, `user_sessions` (holds nullable `active_company_id` per `DECISION-007`), `email_verification_tokens`, `password_reset_tokens`, `permissions`, `role_permissions`.
2. **Hybrid Tables (Both pre-tenant auth/onboarding lookups AND company-scoped operations):**
   - Establish transaction-local settings via a centralized Drizzle transaction helper (`SET LOCAL app.current_company_id = '...'` and/or `SET LOCAL app.current_user_id = '...'`; use `NULLIF(current_setting('app.current_company_id', true), '')::uuid` to fail closed cleanly when unset or empty string — note `RESET` / `SET LOCAL` guarantees pooled connections never retain stale context per `DECISION-003` in `DECISIONS.md:163-165` and `TESTING_STRATEGY.md:84-98`).
   - `companies`: `SELECT` permitted if `id = current_company_id` OR user holds an active `company_memberships` row for `id` (`current_user_id` match); `INSERT` permitted during authenticated onboarding; `UPDATE` restricted to `id = current_company_id`. *(Caution: avoid circular RLS recursion between `companies` and `company_memberships` during onboarding by using a `SECURITY DEFINER` membership-check helper or setting `app.onboarding_user_id` inside the creation transaction.)*
   - `company_memberships`: `SELECT` permitted if `company_id = current_company_id` OR `user_id = current_user_id`; `INSERT/UPDATE/DELETE` permitted if `company_id = current_company_id` (plus initial owner creation during `POST /companies` transaction where `user_id = current_user_id`).
   - `roles`: `SELECT` permitted if `company_id IS NULL` (global system roles) OR `company_id = current_company_id`; `INSERT/UPDATE/DELETE` permitted **only** if `company_id IS NOT NULL AND company_id = current_company_id` (protects system roles at DB level).
   - `company_invitations`: `company_id` NOT NULL; `SELECT/INSERT/UPDATE/DELETE` if `company_id = current_company_id`, plus `SELECT/UPDATE` when `email` matches verified `current_user_email` / invitation acceptance context.
   - `audit_logs`: `company_id` nullable (`NULL` for global auth events like `auth.login`/`auth.register`, UUID for tenant events). Policy: `SELECT` when `company_id = current_company_id` (tenant logs) or `company_id IS NULL AND user_id = current_user_id`; `INSERT` allowed for `company_id = current_company_id` or `company_id IS NULL`. Append-only (`REVOKE UPDATE, DELETE ON audit_logs FROM <runtime_role>` per `DATABASE.md:245`).
   - `outbox_events`: `company_id` nullable (`NULL` for auth emails like verification/password reset; UUID for company invites/domain events). API inserts within the active transaction; dispatcher worker polls/processes with explicit tenant context when `company_id IS NOT NULL` (`MULTI_TENANCY.md:165`, `INTEGRATION_FLOWS.md:600-606`).
3. **Strict Tenant-Owned Tables (`company_id NOT NULL`; fail-closed RLS):**
   - `membership_roles` (Phase 1), plus `idempotency_keys`, `processed_events`, `notifications`, `files` (shared Core/Infra tables if created in Phase 1), and all Phase 2/3 BusinessFlow & RoutePulse tables.
   - Policy: `USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)` and `WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)`. Missing `app.current_company_id` returns 0 rows on `SELECT` and rejects `INSERT/UPDATE/DELETE` (`TESTING_STRATEGY.md:88-89`).

### 4. Phase 1 Scope: Core Platform Tables, APIs, RBAC, Auth Flows & UI Shell

#### Phase 1 Database Tables
1. `users` (`DATABASE.md:97-116`, `AUTHENTICATION_SECURITY.md:283-292`) — `id`, `name`, `email` (unique normalized lowercase), `password_hash`, `status` (`ACTIVE`/`SUSPENDED`), `email_verified_at`, `created_at`, `updated_at`.
2. `user_sessions` (`AUTHENTICATION_SECURITY.md:154-168,294-305`, `DECISIONS.md:372,379`) — `id`, `user_id`, `active_company_id` (nullable FK -> `companies.id`), `refresh_token_hash`, `token_family_id` (or `previous_refresh_token_hash` + `rotated_at` grace window for multi-tab atomic rotation), `device_name`, `user_agent`, `ip_address`, `expires_at`, `last_used_at`, `revoked_at`, `created_at`.
3. `email_verification_tokens` (`AUTHENTICATION_SECURITY.md:307-314`) — `id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`.
4. `password_reset_tokens` (`AUTHENTICATION_SECURITY.md:316-323`) — `id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`.
5. `companies` (`DATABASE.md:118-135`) — `id`, `name`, `slug` (unique), `email`, `phone`, `address`, `status` (`ACTIVE`/`SUSPENDED`/`DEACTIVATED`), `created_at`, `updated_at`.
6. `company_memberships` (`DATABASE.md:137-157`) — `id`, `company_id`, `user_id`, `status` (`ACTIVE`/`SUSPENDED`/`REVOKED`), `joined_at`, `created_at`, `updated_at`; unique `(company_id, user_id)` and unique `(company_id, id)`.
7. `company_invitations` (`API.md:129`, `AUTHENTICATION_SECURITY.md:54`, `DECISIONS.md:367`) — `id`, `company_id`, `email`, `role_id`, `token_hash`, `invited_by_user_id`, `status` (`PENDING`/`ACCEPTED`/`REVOKED`/`EXPIRED`), `expires_at`, `accepted_at`, `created_at`, `updated_at`.
8. `roles` (`DATABASE.md:159-172`, `RBAC_AND_PERMISSIONS.md:311-320`) — `id`, `company_id` (nullable), `name`, `slug`, `description`, `is_system`, `created_at`, `updated_at`; partial unique `(slug) WHERE company_id IS NULL` and `(company_id, slug) WHERE company_id IS NOT NULL`.
9. `permissions` (`DATABASE.md:174-200`, `RBAC_AND_PERMISSIONS.md:322-330`) — `id`, `key` (`module.resource.action` unique), `module`, `resource`, `action`, `description`, `created_at`.
10. `role_permissions` (`DATABASE.md:201-212`, `RBAC_AND_PERMISSIONS.md:332-337`) — `id`, `role_id`, `permission_id`, `created_at`; unique `(role_id, permission_id)`.
11. `membership_roles` (`DATABASE.md:214-227`, `RBAC_AND_PERMISSIONS.md:339-345`) — `id`, `company_id`, `membership_id`, `role_id`, `created_at`; composite FK `(company_id, membership_id)`, unique `(membership_id, role_id)`.
12. `audit_logs` (`DATABASE.md:229-245`) — `id`, `company_id` (nullable), `user_id` (nullable), `action`, `entity_type`, `entity_id`, `old_values`, `new_values`, `ip_address`, `created_at`.
13. `outbox_events` (`DATABASE.md:949`, `INTEGRATION_FLOWS.md:325-343`) — `id`, `company_id` (nullable), `event_type`, `aggregate_type`, `aggregate_id`, `payload`, `occurred_at`, `processed_at`, `attempts`, `next_attempt_at`, `last_error`.

#### Phase 1 API Endpoints (`/api/v1`)
- **Auth (`/api/v1/auth`)** (`API.md:80-99`, `AUTHENTICATION_SECURITY.md:43-246`, `DECISIONS.md:367,379`):
  - `POST /register` (creates `ACTIVE` unverified user, hashes password with Argon2id, stores hashed `email_verification_tokens`, inserts `outbox_events` for `pg-boss` + Mailpit)
  - `POST /verify-email` & `POST /resend-verification` (single-use hashed token, sets `email_verified_at`)
  - `POST /login` (rejects unverified email per `DECISION-007`; rejects suspended user; creates `user_sessions`, returns 15m JWT access token `{ sub, sid, iss, aud, jti }` + `HttpOnly; SameSite=Lax` rotating refresh cookie)
  - `POST /refresh` (enforces `Origin`/`Referer` check against CSRF per `API.md:99`; atomic single-use rotation; reuse detection revokes session family)
  - `POST /logout` (revokes current session, clears cookie)
  - `GET /me` (authenticated user + memberships + active company + resolved permissions)
  - `POST /forgot-password` & `POST /reset-password` (generic response, single-use hashed token, revokes active sessions on reset per `AUTHENTICATION_SECURITY.md:231`)
- **Users (`/api/v1/users`)** (`API.md:134-144`, `AUTHENTICATION_SECURITY.md:169-174`):
  - `GET /me`, `PATCH /me`, `PATCH /me/password`, plus session listing/revocation (`GET /me/sessions`, `DELETE /me/sessions/:sessionId`).
- **Companies (`/api/v1/companies`)** (`API.md:103-118`, `DECISIONS.md:372`):
  - `POST /` (creates company + active `Owner` membership atomically + sets session `active_company_id`), `GET /`, `GET /current`, `PATCH /current` (validates active membership, updates `user_sessions.active_company_id`), `GET /:companyId`, `PATCH /:companyId`.
- **Memberships & Invitations (`/api/v1/companies/:companyId/memberships`)** (`API.md:120-133`):
  - `GET /`, `POST /invitations` (creates `company_invitations` + `outbox_events` email via `pg-boss`), `GET /:membershipId`, `PATCH /:membershipId` (status & primary role assignment, guarding last active `Owner` per `RBAC_AND_PERMISSIONS.md:402`), `DELETE /:membershipId` (guards last active `Owner`), plus `POST /api/v1/invitations/accept` (accepts token for authenticated user).
- **Roles & Permissions (`/api/v1/companies/:companyId/roles`, `/api/v1/permissions`)** (`API.md:146-171`, `DECISIONS.md:368`):
  - `GET /permissions`, `GET /roles`, and optional custom-role API CRUD (`POST/GET/PATCH/DELETE /:roleId`, `PUT /:roleId/permissions`) while protecting `is_system = true` roles.
- **Audit Logs & Health** (`DECISIONS.md:369`, `DESIGN.md:92`):
  - `GET /api/v1/companies/:companyId/audit-logs` (paginated/filtered per `API.md` §9) + `GET /api/v1/health`.
- **Response/Error Envelope** (`API.md:361-460`): `{ success: true, data, meta? }` and `{ success: false, error: { code, message, details } }` with standard codes (`VALIDATION_ERROR` 422, `UNAUTHENTICATED` 401, `TENANT_ACCESS_DENIED` 403, `PERMISSION_DENIED` 403, `RESOURCE_NOT_FOUND` 404, etc.).

#### RBAC System Roles & Permissions (`RBAC_AND_PERMISSIONS.md:42-285`)
- **10 Seeded System Roles (`company_id = NULL`, `is_system = true`):**
  1. `Owner` (`owner`)
  2. `Admin` (`admin`)
  3. `Manager` (`manager`)
  4. `Accountant` (`accountant`)
  5. `Inventory Manager` (`inventory_manager`)
  6. `Sales Staff` (`sales_staff`)
  7. `Purchase Staff` (`purchase_staff`)
  8. `Warehouse Staff` (`warehouse_staff`)
  9. `Delivery Manager` (`delivery_manager`)
  10. `Driver` (`driver`)
- **Permission Format:** `module.resource.action` (`RBAC_AND_PERMISSIONS.md:173-199`), covering Core (`settings.company.*`, `users.membership.*`, `roles.role.*`, `roles.permission.*`, `audit.log.view`) plus BusinessFlow and RoutePulse permissions seeded upfront so all 10 roles have complete mappings.

#### Phase 1 UI Shell & Design Tokens (`DESIGN.md`, `DECISIONS.md:369`)
- **Design Tokens (`packages/ui/src/tokens/` & `globals.css`)** (`DESIGN.md:430-495`):
  - Light mode: Primary `#2563EB` (`#1D4ED8` hover, `#DBEAFE` tint), Background `#F8FAFC`, Surface `#FFFFFF`, Border `#E2E8F0`, Text `#0F172A` / `#64748B`, Semantic `#16A34A` / `#D97706` / `#DC2626` / `#0284C7`.
  - Dark mode (`html.dark`): Primary `#3B82F6` (`#60A5FA` hover, `#1E3A8A` tint), Background `#0B1120`, Surface `#111827`, Border `#1E293B`, Text `#F8FAFC` / `#94A3B8`, Semantic `#22C55E` / `#F59E0B` / `#EF4444` / `#38BDF8`.
  - Font: `Inter`; spacing scale `4, 8, 12, 16, 20, 24, 32, 40, 48px`; radii `6, 8, 10, 12px`.
- **Shared Components (`packages/ui`)** (`DESIGN.md:502-550`): `ApplicationLayout`, `Sidebar` (collapsible + mobile drawer), `Topbar`, `TenantSwitcher`, `Breadcrumbs`, `PageHeader`, `DataTable`, `SearchInput`, `FilterPanel`, `Pagination`, `FormField`, `SelectInput`, `StatusBadge`, `ConfirmationDialog`, `DropdownMenu`, `EmptyState`, `LoadingState`, `ErrorState`, `ToastNotification`, `PermissionGuard`, plus `button`, `input`, `select`, `dialog`, `table`, `card`, `badge`, `toast`.
- **Phase 1 Web Routes (`apps/web`)** (`DECISIONS.md:369`, `DESIGN.md:85-145`):
  - Auth: `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/invitations/accept`.
  - Onboarding & Core Shell: `/onboarding/company`, `/dashboard` (Core Dashboard), `/company/profile`, `/team` (Memberships + Invite + Role Assignment), `/audit-logs`, `/settings/profile` (Profile, Password, Sessions, Light/Dark theme). Phase 2/3 BusinessFlow & RoutePulse nav items either hidden or marked gated/coming-soon.
  - **Client Auth Refresh (`DECISION-007`, `DECISIONS.md:379`)**: Keep access token in memory (`useRef`/module store), use single-flight deduplicated `/auth/refresh` promise on `401`, and reset TanStack Query cache (`queryClient.clear()`) on `X-Company-Id` / active-company switch (`DESIGN.md:75-76`).

---

## Patterns to Follow
- **Centralized Tenant Transaction Helper**: Wrap every tenant-scoped DB operation in `db.runInTenantTransaction(companyId, async (tx) => { await tx.execute(sql\`SELECT set_config('app.current_company_id', ${companyId}, true)\`); ... })` so pooled connections never leak tenant context (`DECISIONS.md:163-165`).
- **Single-Flight Refresh + Atomic Rotation**: Deduplicate concurrent `/auth/refresh` calls on the frontend (`refreshPromise` singleton) AND perform conditional atomic `UPDATE user_sessions SET refresh_token_hash = $new WHERE id = $id AND refresh_token_hash = $old AND revoked_at IS NULL RETURNING *` on the backend (`DECISIONS.md:379`).
- **Transactional Outbox for All Phase 1 Emails**: Commit user/token/invitation write + `outbox_events` row in the same PostgreSQL transaction; `pg-boss` worker claims and sends via Nodemailer/Mailpit idempotently (`DECISIONS.md:265-272`).

## Anti-Patterns to Avoid
- **Never connect `apps/api` as `postgres` superuser or table owner** — superusers and owners bypass non-`FORCE` RLS silently (`DECISIONS.md:377`, `TESTING_STRATEGY.md:97`).
- **Never run `pg-boss` auto-migrations under the restricted runtime role** — use `migrate: false` at runtime and migrate `pgboss` schema under the owner role.
- **Never put a composite FK `(company_id, role_id)` against nullable `roles.company_id`** — use a DB trigger for global-or-company role ownership validation.
- **Never accept `company_id` from request bodies/query params as authorization** — resolve solely from `X-Company-Id` (validated against active membership) or `user_sessions.active_company_id` (`DECISIONS.md:372`).
- **Never use Vitest's default ESBuild transform for NestJS** — always configure `unplugin-swc` so decorator metadata is preserved.

---

## Dependencies Identified
| Package | Version | Purpose |
|---|---|---|
| `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/swagger`, `@nestjs/jwt`, `@nestjs/throttler` | `^11.1.x` | NestJS modular monolith API, Swagger, JWT, rate limiting |
| `nestjs-zod` | `^5.0.0` | Zod DTOs, validation pipe, serializer, OpenAPI cleanup |
| `zod` | `^4.x` (or `^3.25.x`) | Shared schema validation in `packages/shared` |
| `drizzle-orm` / `drizzle-kit` | `0.45.x` / `0.31.x` | PostgreSQL ORM & versioned SQL migrations |
| `pg` / `@types/pg` | `^8.x` | PostgreSQL connection pool |
| `pg-boss` | `^12.x` | PostgreSQL-backed job queue |
| `argon2` | `^0.45.x` | Argon2id password hashing |
| `nodemailer` / `@types/nodemailer` | `^6.x`–`^10.x` | Mailpit / SMTP email delivery |
| `next`, `react`, `react-dom` | `15.x`/`16.x`, `19.x` | Next.js App Router frontend |
| `tailwindcss`, `@tailwindcss/postcss`, `lucide-react` | `4.x` | Shared UI styling & icons |
| `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers` | `^5.x`, `^7.x`, `^5.x` | Data fetching & Zod form handling |
| `vitest`, `unplugin-swc`, `@swc/core`, `supertest`, `@playwright/test` | `^3.x`/`^4.x`+, `^7.x`, `^1.x` | Unit, DB/RLS integration, HTTP security, and E2E testing |

---

## Risks
- **Missing `pnpm` & `docker` on Windows host:** Verified `pnpm` and `docker` are not currently on `PATH` in this host environment (and `git` is uninitialized). **Mitigation:** Include an explicit pre-flight check/setup step in Phase 1 Plan 1 (`corepack enable`, `git init`, and verifying Docker Desktop / PostgreSQL 16 + Mailpit + MinIO availability).
- **Hybrid RLS Circularity on Onboarding (`companies` ↔ `company_memberships`):** If `companies` `SELECT` policy checks `company_memberships` and `company_memberships` checks `companies`, PostgreSQL can reject or recurse during `POST /companies`. **Mitigation:** Use `SECURITY DEFINER` membership lookup helper or `INSERT ... RETURNING` with explicit `app.current_user_id` policy, and cover `POST /companies` + `GET /companies` + missing-context fail-closed behavior in real PostgreSQL RLS integration tests (`TESTING_STRATEGY.md:84-98`).
- **Multi-Tab Refresh Race False-Positive Reuse Detection:** Concurrent browser tabs hitting `/auth/refresh` simultaneously with the same refresh token could trigger reuse revocation. **Mitigation:** Frontend single-flight refresh lock + backend short grace window (or atomic `previous_refresh_token_hash` check within e.g. 5–10s returning the newly rotated token once, or strict lock + single-flight) tested under concurrent Supertest requests (`DECISIONS.md:379`).

---

## Recommendations for Planning
1. **Wave 1 — Workspace, Git & Infra Bootstrap:** Initialize Git, enable `pnpm` via Corepack, scaffold `pnpm-workspace.yaml`, root `package.json`, `tsconfig.base.json` (`strict: true`), ESLint/Prettier, `docker-compose.yml` (PostgreSQL 16 + init script creating `NOBYPASSRLS` runtime role, MinIO, Mailpit), and `.env.example`.
2. **Wave 2 — Shared Contracts (`packages/shared`) & UI Design System (`packages/ui`):** Define all Phase 1 Zod schemas, enums, error codes, and RBAC permission keys in `packages/shared`; scaffold `packages/ui` with Tailwind v4 light/dark tokens (`DESIGN.md` §11.1) and core shadcn/ui + shell components (`ApplicationLayout`, `TenantSwitcher`, `DataTable`, `PermissionGuard`, `ConfirmationDialog`).
3. **Wave 3 — Drizzle Schema, Inline RLS Migrations, `pg-boss` & Seed:** Author all 13 Core Platform tables + composite FKs + partial unique indexes + `ENABLE/FORCE ROW LEVEL SECURITY` + hybrid/strict RLS policies + `membership_roles` trigger + `pgboss` schema migration (`migrate: false` runtime) + idempotent seed for 10 system roles & permissions.
4. **Wave 4 — Core Platform NestJS Modules:** Implement `DatabaseModule` (tenant transaction helper), `OutboxModule` + `MailModule` (`pg-boss` + Mailpit), `AuthModule` (Argon2id, strict email verification, JWT + rotating refresh cookie + CSRF Origin check), `TenantContext` (`X-Company-Id` + `user_sessions.active_company_id`), `CompaniesModule`, `MembershipsModule` (invitations + last-owner protection), `RolesModule`, `UsersModule`, and `AuditLogsModule`.
5. **Wave 5 — `apps/web` Core Shell & Mandatory Security Verification:** Build Auth, Onboarding, Dashboard, Team/Role Assignment, Audit Logs, and Profile/Theme pages; run `vitest` (unit + `NOBYPASSRLS` PostgreSQL RLS integration), `supertest` (cross-tenant isolation, header spoofing, refresh reuse, RBAC escalation), and `playwright` smoke tests.
