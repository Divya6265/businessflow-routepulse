---
phase: 1
plan: 9
wave: 7
depends_on: ["08"]
files_modified:
  - apps/api/src/common/decorators/require-permissions.decorator.ts
  - apps/api/src/common/decorators/current-tenant.decorator.ts
  - apps/api/src/common/decorators/skip-tenant.decorator.ts
  - apps/api/src/common/guards/tenant-context.guard.ts
  - apps/api/src/common/guards/permissions.guard.ts
  - apps/api/src/modules/companies/companies.module.ts
  - apps/api/src/modules/companies/companies.service.ts
  - apps/api/src/modules/companies/companies.controller.ts
  - apps/api/src/modules/audit-logs/audit-logs.controller.ts
  - apps/api/src/modules/audit-logs/audit-logs.module.ts
  - apps/api/src/modules/auth/auth.service.ts
  - apps/api/src/modules/auth/auth.controller.ts
  - apps/api/src/app.module.ts
  - apps/api/src/test/security/tenant-companies.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "TenantContextGuard resolves active company from :companyId / X-Company-Id / user_sessions.active_company_id and verifies active membership + active company status"
    - "Mismatched :companyId route param and X-Company-Id header are rejected with 403 TENANT_ACCESS_DENIED"
    - "POST /api/v1/companies atomically creates company, Owner membership, membership_roles, audit_log, and sets user_sessions.active_company_id"
    - "GET /api/v1/auth/me returns active memberships, activeCompanyId, and resolved RBAC permission keys"
    - "GET /api/v1/companies/:companyId/audit-logs returns paginated, filtered logs strictly scoped to the authorized company"
  artifacts:
    - "apps/api/src/common/guards/tenant-context.guard.ts and permissions.guard.ts enforce tenant membership and module.resource.action RBAC"
    - "apps/api/src/modules/companies/companies.controller.ts exposes all 6 Company endpoints"
    - "apps/api/src/modules/audit-logs/audit-logs.controller.ts exposes GET /companies/:companyId/audit-logs"
    - "apps/api/src/test/security/tenant-companies.spec.ts passes all cross-company isolation, spoofing, switching, and suspension tests"
  key_links:
    - "TenantContextGuard resolves permissions from membership_roles -> role_permissions -> permissions inside DatabaseService"
    - "CompaniesService executes company-scoped operations inside DatabaseService.runInTenantTransaction(companyId, ...)"
---

# Plan 1.9: Tenant Context Guards, Companies Onboarding/Switching & Audit Logs API (`apps/api`)

## Objective
Implement centralized multi-tenant resolution and RBAC enforcement (`TenantContextGuard` using `X-Company-Id` + `user_sessions.active_company_id` fallback, `PermissionsGuard`, decorators), Company onboarding/CRUD/switching (`CompaniesModule`), tenant-scoped `AuditLogsController`, enriched `GET /api/v1/auth/me` context, and mandatory cross-company Supertest security tests.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-003`, `DECISION-007`)
- `docs/02-architecture/MULTI_TENANCY.md`
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (§8, §12)
- `docs/02-architecture/API.md` (§4.1, §9)
- `docs/07-quality/TESTING_STRATEGY.md` (§2.1–2.3)

## Tasks

<task type="auto">
  <name>Implement TenantContextGuard, PermissionsGuard, decorators, and enrich /auth/me with memberships & permissions</name>
  <files>
    apps/api/src/common/decorators/require-permissions.decorator.ts
    apps/api/src/common/decorators/current-tenant.decorator.ts
    apps/api/src/common/decorators/skip-tenant.decorator.ts
    apps/api/src/common/guards/tenant-context.guard.ts
    apps/api/src/common/guards/permissions.guard.ts
    apps/api/src/modules/auth/auth.service.ts
    apps/api/src/modules/auth/auth.controller.ts
  </files>
  <action>
    Implement centralized tenant resolution and RBAC guards (`DECISION-003`, `DECISION-007`).

    Steps:
    1. Create `@RequirePermissions(...keys: PermissionKey[])`, `@CurrentTenant()`, and `@SkipTenant()` decorators (mark `/auth/*`, `/users/*`, `/health`, `POST /companies`, `GET /companies`, `PATCH /companies/current` with `@SkipTenant()`).
    2. Implement `TenantContextGuard`:
       - Skips `@Public()` or `@SkipTenant()` handlers.
       - Resolves `companyId`: if `:companyId` param exists, validate UUID (`422` if malformed) and if `X-Company-Id` header is also present and differs, reject immediately with `403 TENANT_ACCESS_DENIED`. Else read `X-Company-Id` header (validate UUID) falling back to `user_sessions.active_company_id`. Reject missing context with `403 TENANT_ACCESS_DENIED`.
       - Verify `company_memberships` (`status === 'ACTIVE'`) joined with `companies` (`status === 'ACTIVE'`) for `(companyId, user.userId)`; reject missing/inactive with `403 TENANT_ACCESS_DENIED`.
       - Resolve permission keys via `membership_roles -> role_permissions -> permissions` and attach `request.tenant = { companyId, membershipId, userId, roleIds, permissions }`.
    3. Implement `PermissionsGuard`: denies by default on `@RequirePermissions(...)` endpoints if `request.tenant` lacks any required key (`403 PERMISSION_DENIED`).
    4. Update `AuthService.getMe(userId, sessionId, headerCompanyId?)` so `GET /api/v1/auth/me` returns active `memberships` (with company summary + assigned role names/slugs), resolved `activeCompanyId`, and resolved `permissions[]`.

    AVOID: Trusting `company_id` from request bodies/query params or skipping membership validation on `X-Company-Id` (`MULTI_TENANCY.md` §7, `DECISION-007`).
    USE: Membership-verified `TenantContextGuard` + fresh DB permission lookup per request.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`TenantContextGuard`, `PermissionsGuard`, decorators, and enriched `/auth/me` compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement CompaniesModule and tenant-scoped AuditLogsController</name>
  <files>
    apps/api/src/modules/companies/companies.module.ts
    apps/api/src/modules/companies/companies.service.ts
    apps/api/src/modules/companies/companies.controller.ts
    apps/api/src/modules/audit-logs/audit-logs.controller.ts
    apps/api/src/modules/audit-logs/audit-logs.module.ts
    apps/api/src/app.module.ts
  </files>
  <action>
    Implement Company onboarding/switching/CRUD (`API.md` §4.1) and tenant-scoped Audit Logs API.

    Steps:
    1. Implement `CompaniesService` and `CompaniesController` (`/api/v1/companies`):
       - `POST /` (`@SkipTenant()`): auto-generate unique slug if omitted (`409 CONFLICT` on explicit duplicate slug), run inside `DatabaseService.runInUserTransaction(userId, ...)` to insert `companies`, insert `company_memberships` (`ACTIVE`), execute `SET LOCAL app.current_company_id` inside the tx so strict RLS on `membership_roles` permits inserting system `owner` role assignment, update `user_sessions.active_company_id = company.id`, and log `company.created`.
       - `GET /` (`@SkipTenant()`): list all `ACTIVE` companies where user holds an `ACTIVE` membership (plus role info).
       - `GET /current`: returns active company resolved by `TenantContextGuard`.
       - `PATCH /current` (`@SkipTenant()`): validate `{ companyId }`, verify active membership + active company (`403 TENANT_ACCESS_DENIED` otherwise), update `user_sessions.active_company_id`, log `company.switched`, return updated company + permissions.
       - `GET /:companyId`: returns company details for authorized member.
       - `PATCH /:companyId` (`@RequirePermissions('settings.company.update')`): updates allowed profile fields (`name`, `email`, `phone`, `address`) and logs `company.updated` (`oldValues`/`newValues`).
    2. Implement `AuditLogsController` (`GET /api/v1/companies/:companyId/audit-logs`, `@RequirePermissions('audit.log.view')`): validates `AuditLogQuerySchema`, runs inside `DatabaseService.runInTenantTransaction(companyId, ...)`, filters strictly by `company_id = companyId` + optional `action`/`entityType`/`userId`/`from`/`to`, and returns paginated `{ data, meta }`.
    3. Register `CompaniesModule`, `AuditLogsController`, and global `APP_GUARD` order (`JwtAuthGuard` -> `TenantContextGuard` -> `PermissionsGuard`) in `AppModule`.

    AVOID: Ordering `/companies/:companyId` above `/companies/current` in NestJS controller routes (would capture `"current"` as `:companyId`)!
    USE: Declare `/current` routes BEFORE `/:companyId` routes in `CompaniesController` and run tenant queries inside `DatabaseService.runInTenantTransaction`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api build
  </verify>
  <done>`CompaniesModule` and `AuditLogsController` compile and wire into `AppModule` cleanly.</done>
</task>

<task type="auto">
  <name>Write Supertest cross-company isolation, header spoofing, and onboarding tests</name>
  <files>
    apps/api/src/test/security/tenant-companies.spec.ts
  </files>
  <action>
    Write `apps/api/src/test/security/tenant-companies.spec.ts` covering `TESTING_STRATEGY.md` §2.1–2.3.

    Steps:
    1. User A creates Company A (`POST /companies`) -> becomes `Owner`, `active_company_id` set, `/auth/me` shows Company A + `Owner` permissions, `company.created` appears in Company A `/audit-logs`.
    2. User B creates Company B (`POST /companies`).
    3. Cross-company access & header/param/body spoofing:
       - User A sending `X-Company-Id: <CompanyB>` on `GET /companies/current` -> `403 TENANT_ACCESS_DENIED`.
       - User A calling `GET /companies/<CompanyB>`, `PATCH /companies/<CompanyB>`, or `GET /companies/<CompanyB>/audit-logs` -> `403 TENANT_ACCESS_DENIED`.
       - User A calling `PATCH /companies/current` with `{ companyId: <CompanyB> }` -> `403 TENANT_ACCESS_DENIED`.
       - Mismatched `X-Company-Id: <CompanyA>` against `:companyId = <CompanyB>` -> `403 TENANT_ACCESS_DENIED`.
       - Sending `company_id` in `PATCH /companies/<CompanyA>` body cannot mutate Company B.
    4. Multi-company switching: multi-company user switches cleanly via `PATCH /companies/current`; `GET /audit-logs` reflects only the active company.
    5. Suspended membership & suspended company lose access (`403 TENANT_ACCESS_DENIED`) even with valid JWT; `Driver` role member receives `403 PERMISSION_DENIED` on `PATCH /companies/:companyId` and `GET /companies/:companyId/audit-logs`.

    AVOID: Testing only happy paths without header spoofing, mismatch, and suspension checks (`TESTING_STRATEGY.md` §2).
    USE: Real NestJS HTTP pipeline via Supertest against `TEST_DATABASE_URL` (`app_runtime`).
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/tenant-companies.spec.ts
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
  </verify>
  <done>All Supertest multi-tenant isolation, `X-Company-Id` spoofing, switching, suspension, and RBAC permission tests pass.</done>
</task>

## Must-Haves
- [ ] `TenantContextGuard` enforces `X-Company-Id` / `:companyId` / `user_sessions.active_company_id` against active `company_memberships`
- [ ] `POST /companies` atomically creates company, Owner membership, role link, and sets active session company
- [ ] `GET /companies/:companyId/audit-logs` is paginated, filterable, and strictly tenant-isolated
- [ ] Supertest security suite proves Company A cannot access/mutate Company B records or spoof tenant headers

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
