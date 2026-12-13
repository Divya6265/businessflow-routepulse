---
phase: 1
plan: 3
wave: 3
depends_on: ["02"]
files_modified:
  - packages/shared/src/index.ts
  - packages/shared/src/common/enums.ts
  - packages/shared/src/common/api.schema.ts
  - packages/shared/src/common/pagination.schema.ts
  - packages/shared/src/core/auth.schema.ts
  - packages/shared/src/core/user.schema.ts
  - packages/shared/src/core/company.schema.ts
  - packages/shared/src/core/membership.schema.ts
  - packages/shared/src/core/role.schema.ts
  - packages/shared/src/core/audit-log.schema.ts
  - packages/shared/src/rbac/permissions.ts
  - packages/shared/src/rbac/system-roles.ts
  - packages/shared/src/__tests__/schemas.test.ts
  - packages/shared/src/__tests__/rbac.test.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "All Phase 1 API contracts, enums, and error codes are defined as Zod-first schemas in @workspace/shared"
    - "All RBAC permission keys follow module.resource.action and map accurately to all 10 system roles"
    - "Compiled package exports runtime Zod schemas and inferred TypeScript types usable by NestJS and Next.js"
  artifacts:
    - "packages/shared/src/common/api.schema.ts exports ErrorCode and ApiError/ApiSuccess schema factories"
    - "packages/shared/src/core/*.schema.ts exports auth, user, company, membership, invitation, role, and audit-log Zod schemas"
    - "packages/shared/src/rbac/permissions.ts and system-roles.ts export canonical permissions and 10 system roles"
  key_links:
    - "Error codes match docs/02-architecture/API.md section 8.2"
    - "System roles and permissions match docs/02-architecture/RBAC_AND_PERMISSIONS.md sections 3-5"
---

# Plan 1.3: Shared Zod Contracts, Error Envelopes & RBAC Catalog (`packages/shared`)

## Objective
Implement the Zod-first shared contract layer in `packages/shared` (`@workspace/shared`), exporting domain enums, standard API response/pagination/error envelopes, Phase 1 Core Platform request/response schemas, and the canonical RBAC `module.resource.action` permission catalog and 10 system role definitions for reuse across `apps/api` and `apps/web`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-007`)
- `docs/02-architecture/API.md`
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md`
- `docs/05-security/AUTHENTICATION_SECURITY.md`

## Tasks

<task type="auto">
  <name>Define shared enums, API envelopes, error codes, and pagination schemas</name>
  <files>
    packages/shared/src/common/enums.ts
    packages/shared/src/common/api.schema.ts
    packages/shared/src/common/pagination.schema.ts
  </files>
  <action>
    Implement the shared foundation schemas in `packages/shared/src/common/`.

    Steps:
    1. Create `enums.ts` with Zod enums and inferred TS types for `UserStatus` (`ACTIVE`, `SUSPENDED`), `CompanyStatus` (`ACTIVE`, `SUSPENDED`, `DEACTIVATED`), `MembershipStatus` (`ACTIVE`, `SUSPENDED`, `REVOKED`), `InvitationStatus` (`PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED`), and `SortOrder` (`asc`, `desc`).
    2. Create `api.schema.ts` defining canonical `ErrorCode` enum (`VALIDATION_ERROR`, `UNAUTHENTICATED`, `EMAIL_NOT_VERIFIED`, `ACCOUNT_SUSPENDED`, `TENANT_ACCESS_DENIED`, `PERMISSION_DENIED`, `RESOURCE_NOT_FOUND`, `INSUFFICIENT_STOCK`, `INVALID_STATUS_TRANSITION`, `DEFAULT_VARIANT_REQUIRED`, `CONFLICTING_ASSIGNMENT`, `DUPLICATE_IDEMPOTENCY_KEY`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`), `ApiErrorResponseSchema` (`{ success: false, error: { code, message, details } }`), `PaginationMetaSchema` (`{ page, limit, total, totalPages }`), and generic `apiSuccessSchema(dataSchema)` / `apiPaginatedSchema(itemSchema)` helpers.
    3. Create `pagination.schema.ts` coercing and validating `page >= 1` (default 1), `1 <= limit <= 100` (default 20), optional trimmed `search`, `sortBy`, and `order` (`API.md` §9).

    AVOID: Duplicating error codes or returning inconsistent response envelopes between backend and frontend (`API.md` §8).
    USE: Shared Zod schemas with strict query string coercion (`z.coerce.number().int()`).
  </action>
  <verify>
    pnpm --filter @workspace/shared typecheck
  </verify>
  <done>Shared enums, API envelope factories, error codes, and pagination query schema typecheck cleanly.</done>
</task>

<task type="auto">
  <name>Implement Core Platform Zod schemas for Auth, Users, Companies, Memberships, Roles, and Audit Logs</name>
  <files>
    packages/shared/src/core/auth.schema.ts
    packages/shared/src/core/user.schema.ts
    packages/shared/src/core/company.schema.ts
    packages/shared/src/core/membership.schema.ts
    packages/shared/src/core/role.schema.ts
    packages/shared/src/core/audit-log.schema.ts
  </files>
  <action>
    Implement all Phase 1 request and response Zod schemas in `packages/shared/src/core/`.

    Steps:
    1. `auth.schema.ts`: `RegisterSchema` (normalized lowercase email, name, strong password ≥8 chars with uppercase/lowercase/number), `LoginSchema`, `VerifyEmailSchema`, `ResendVerificationSchema`, `ForgotPasswordSchema`, `ResetPasswordSchema`, `AuthTokenResponseSchema` (`accessToken`, `expiresIn`, `user`), `AuthMeResponseSchema` (`user`, `activeCompanyId`, `memberships`, `permissions`).
    2. `user.schema.ts`: `UpdateProfileSchema`, `ChangePasswordSchema`, `UserSessionSummarySchema` (`id`, `deviceName`, `ipAddress`, `userAgent`, `lastUsedAt`, `expiresAt`, `createdAt`, `isCurrent`).
    3. `company.schema.ts`: `CreateCompanySchema` (name, optional slug matching `^[a-z0-9-]+$`, email, phone, address), `UpdateCompanySchema`, `SwitchCompanySchema` (`{ companyId: uuid }`), `CompanySummarySchema`, `CompanyMembershipSummarySchema`.
    4. `membership.schema.ts`: `InviteMemberSchema` (`{ email, roleId }`), `AcceptInvitationSchema` (`{ token }`), `UpdateMembershipSchema` (`{ status?, roleId? }`), `MembershipDetailSchema`, `InvitationSummarySchema`, `MembershipListQuerySchema`.
    5. `role.schema.ts`: `CreateRoleSchema`, `UpdateRoleSchema`, `AssignRolePermissionsSchema`, `RoleSummarySchema`, `PermissionSummarySchema`.
    6. `audit-log.schema.ts`: `AuditLogQuerySchema` (`page`, `limit`, `action?`, `entityType?`, `userId?`, `from?`, `to?`, `sortBy: 'created_at'`, `order`), `AuditLogItemSchema`.

    AVOID: Exposing `passwordHash`, `refreshTokenHash`, or raw verification/reset token fields in response schemas (`AUTHENTICATION_SECURITY.md` §5, §20).
    USE: Email normalization (`trim().toLowerCase()`) and UUID validation on all identifier fields.
  </action>
  <verify>
    pnpm --filter @workspace/shared typecheck
  </verify>
  <done>All Core Platform Zod schemas compile with strict TS and infer clean DTO types.</done>
</task>

<task type="auto">
  <name>Define canonical RBAC permission keys, 10 system role definitions, package barrel exports, and unit tests</name>
  <files>
    packages/shared/src/rbac/permissions.ts
    packages/shared/src/rbac/system-roles.ts
    packages/shared/src/index.ts
    packages/shared/src/__tests__/schemas.test.ts
    packages/shared/src/__tests__/rbac.test.ts
  </files>
  <action>
    Encode the complete RBAC permission catalog and 10 system roles from `RBAC_AND_PERMISSIONS.md` and cover all shared contracts with Vitest unit tests.

    Steps:
    1. In `permissions.ts`, export `PERMISSIONS` and `PermissionKey` following `module.resource.action`: Core (`settings.company.view/update`, `users.membership.view/manage`, `roles.role.view/manage`, `roles.permission.manage`, `audit.log.view`, `notifications.notification.view/manage`), BusinessFlow (`products.category.*`, `products.product.*`, `inventory.warehouse.*`, `inventory.stock.*`, `customers.customer.*`, `suppliers.supplier.*`, `sales.order.*`, `purchases.order.*`, `reports.businessflow.view`), and RoutePulse (`routepulse.driver.*`, `routepulse.vehicle.*`, `routepulse.delivery.*`, `routepulse.report.view`).
    2. In `system-roles.ts`, export `SYSTEM_ROLES` defining all 10 roles (`owner`, `admin`, `manager`, `accountant`, `inventory_manager`, `sales_staff`, `purchase_staff`, `warehouse_staff`, `delivery_manager`, `driver`) with exact permission key lists (`driver` strictly restricted to delivery view/status/POD; `owner` has all permissions).
    3. Export all modules from `packages/shared/src/index.ts`.
    4. Write Vitest unit tests in `schemas.test.ts` (email normalization, weak password rejection, pagination bounds `1..100`, UUID validation, error envelope parsing) and `rbac.test.ts` (all permission keys match `^[a-z]+\.[a-z_]+\.[a-z_]+$`, zero duplicates, exactly 10 system roles, `owner` has all keys, `driver` lacks admin/supplier/sales write keys).
    5. Run `pnpm --filter @workspace/shared build`, `pnpm --filter @workspace/shared test`, and `pnpm --filter @workspace/shared lint`.

    AVOID: Giving `driver` administrative or BusinessFlow supplier/sales permissions (`RBAC_AND_PERMISSIONS.md` §3).
    USE: Typed `as const` definitions checked by automated unit tests (`TESTING_STRATEGY.md` §1).
  </action>
  <verify>
    pnpm --filter @workspace/shared build
    pnpm --filter @workspace/shared test
    pnpm --filter @workspace/shared lint
  </verify>
  <done>`@workspace/shared` builds cleanly to `dist/` and all Zod schema and RBAC unit tests pass.</done>
</task>

## Must-Haves
- [ ] All Core Platform request/response DTOs and error codes exist as Zod schemas in `@workspace/shared`
- [ ] All 10 system roles and canonical `module.resource.action` permission keys are exported and verified
- [ ] `@workspace/shared` builds `dist/` JS + `.d.ts` artifacts cleanly for downstream API and Web consumption

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
