---
phase: 1
plan: 10
wave: 8
depends_on: ["09"]
files_modified:
  - apps/api/src/modules/memberships/memberships.module.ts
  - apps/api/src/modules/memberships/memberships.service.ts
  - apps/api/src/modules/memberships/memberships.controller.ts
  - apps/api/src/modules/memberships/invitations.controller.ts
  - apps/api/src/modules/roles/roles.module.ts
  - apps/api/src/modules/roles/roles.service.ts
  - apps/api/src/modules/roles/roles.controller.ts
  - apps/api/src/modules/roles/permissions.controller.ts
  - apps/api/src/app.module.ts
  - apps/api/src/test/security/memberships-rbac.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Company invitations send hashed single-use tokens via Outbox -> Mailpit and accept atomically only for matching verified email"
    - "The last active Owner of a company cannot be demoted, suspended, or removed"
    - "System roles (is_system = true) cannot be edited or deleted via company role APIs; custom roles are strictly tenant-scoped and cannot escalate caller privileges"
    - "Cross-tenant role assignment and cross-company membership modifications are rejected at both API and PostgreSQL trigger/RLS layers"
  artifacts:
    - "apps/api/src/modules/memberships/memberships.controller.ts and invitations.controller.ts expose membership management and invitation flows"
    - "apps/api/src/modules/roles/roles.controller.ts and permissions.controller.ts expose permission catalog and role CRUD/assignment endpoints"
    - "apps/api/src/test/security/memberships-rbac.spec.ts verifies invitations, last-owner protection, custom-role isolation, and cross-tenant RBAC"
  key_links:
    - "Invitations enqueue core.company.invitation_email.v1 via OutboxService inside the invitation transaction"
    - "Membership updates validate target role ownership (is_system OR company_id = current company) and lock active Owners"
---

# Plan 1.10: Team Memberships, Invitations & RBAC Roles/Permissions API (`apps/api`)

## Objective
Implement team membership management, email invitations (`company_invitations` + `OutboxService` -> Mailpit + `POST /api/v1/invitations/accept`), last-active-Owner protection, global `GET /api/v1/permissions`, and company custom-role APIs (`GET/POST/PATCH/DELETE /api/v1/companies/:companyId/roles` + `PUT /:roleId/permissions`) with strict privilege-escalation and cross-tenant security tests.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-007`)
- `docs/02-architecture/API.md` (§4.2, §4.4, §4.5)
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (§6, §10, §12, §13)
- `docs/07-quality/TESTING_STRATEGY.md` (§2.3)

## Tasks

<task type="auto">
  <name>Implement MembershipsModule with last-active-Owner guard and role assignment</name>
  <files>
    apps/api/src/modules/memberships/memberships.module.ts
    apps/api/src/modules/memberships/memberships.service.ts
    apps/api/src/modules/memberships/memberships.controller.ts
  </files>
  <action>
    Implement company membership listing, inspection, status/role updates, and revocation (`API.md` §4.2, `RBAC_AND_PERMISSIONS.md` §10).

    Steps:
    1. Implement `MembershipsController` (`/api/v1/companies/:companyId/memberships`) guarded by `TenantContextGuard` + `PermissionsGuard`:
       - `GET /` (`@RequirePermissions('users.membership.view')`): paginated/searchable list of company memberships joined with user name/email and assigned primary role(s).
       - `GET /:membershipId` (`@RequirePermissions('users.membership.view')`): fetch membership within `companyId` (`404 RESOURCE_NOT_FOUND` if missing or owned by another company).
       - `PATCH /:membershipId` (`@RequirePermissions('users.membership.manage')`): update `status` (`ACTIVE`/`SUSPENDED`) and/or `roleId`:
         * Validate target `roleId` is system (`company_id IS NULL`) or owned by `companyId`.
         * Reject non-Owner attempting to assign `Owner` role or modify an `Owner` membership (`403 PERMISSION_DENIED`).
         * Lock active `Owner` memberships in `companyId` (`FOR UPDATE`) and reject demoting or suspending the **last active `Owner`** (`409 INVALID_STATUS_TRANSITION`).
         * Update `membership_roles` atomically and record `membership.updated` in `audit_logs`.
       - `DELETE /:membershipId` (`@RequirePermissions('users.membership.manage')`): set `status = 'REVOKED'`, enforce last-active-`Owner` guard and non-Owner guard, clear `user_sessions.active_company_id` for revoked user if pointing to `companyId`, and log `membership.revoked`.

    AVOID: Allowing the last active Owner to be demoted/removed or allowing Admins to escalate to Owner (`RBAC_AND_PERMISSIONS.md` §10, §12).
    USE: Transactional `FOR UPDATE` locking around active Owner checks inside `DatabaseService.runInTenantTransaction`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`MembershipsController` & `MembershipsService` enforce last-Owner safety, cross-company rejection, and audited role assignment.</done>
</task>

<task type="auto">
  <name>Implement company invitations creation (via Outbox/Mailpit), listing/revocation, and acceptance endpoint</name>
  <files>
    apps/api/src/modules/memberships/memberships.service.ts
    apps/api/src/modules/memberships/memberships.controller.ts
    apps/api/src/modules/memberships/invitations.controller.ts
  </files>
  <action>
    Implement the full email invitation lifecycle (`API.md` §4.2, `DECISION-007`).

    Steps:
    1. On `MembershipsController` (`/api/v1/companies/:companyId/memberships`):
       - `POST /invitations` (`@RequirePermissions('users.membership.manage')`): validate `{ email, roleId }` (role must be global system or owned by `companyId`; non-Owner cannot invite `Owner`), reject if user already has `ACTIVE` membership (`409 CONFLICT`), expire/revoke duplicate pending invite or reject cleanly, store SHA-256 token hash in `company_invitations` (7-day TTL), enqueue `core.company.invitation_email.v1` via `OutboxService` in the same tx, log `membership.invited`.
       - `GET /invitations` (`@RequirePermissions('users.membership.view')`): list invitations without exposing `tokenHash`.
       - `DELETE /invitations/:invitationId` (`@RequirePermissions('users.membership.manage')`): revoke pending invitation (`status = 'REVOKED'`), log `membership.invitation_revoked`.
    2. Create `InvitationsController` (`/api/v1/invitations`) with `@SkipTenant()`:
       - `POST /accept` (`AcceptInvitationSchema`): authenticated user submits `{ token }`.
       - Inside `DatabaseService.runInUserTransaction(user.userId, { userEmail: user.email })`, validate hashed token exists, `status === 'PENDING'`, `expires_at > NOW()`, and `lower(invitation.email) === lower(user.email)` (`403 PERMISSION_DENIED` on email mismatch).
       - Set `SET LOCAL app.current_company_id = invitation.company_id`, upsert `company_memberships` (`ACTIVE`, `joined_at = NOW()`), assign `invitation.role_id` in `membership_roles`, mark invitation `ACCEPTED`, set `user_sessions.active_company_id` if null, and write `membership.invitation_accepted` audit log.

    AVOID: Ordering `/invitations` below `/:membershipId` in `MembershipsController`, or exposing `tokenHash` in responses (`AUTHENTICATION_SECURITY.md` §20).
    USE: Declare `/invitations` routes BEFORE `/:membershipId` routes, SHA-256 hashed tokens, and `OutboxService` transactional delivery.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>Invitation create, list, revoke, and authenticated acceptance flows compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement PermissionsController & RolesController CRUD and Supertest RBAC/invitation security tests</name>
  <files>
    apps/api/src/modules/roles/roles.module.ts
    apps/api/src/modules/roles/roles.service.ts
    apps/api/src/modules/roles/roles.controller.ts
    apps/api/src/modules/roles/permissions.controller.ts
    apps/api/src/app.module.ts
    apps/api/src/test/security/memberships-rbac.spec.ts
  </files>
  <action>
    Implement `PermissionsController`, `RolesController` (`API.md` §4.4–4.5, `DECISION-007`), wire into `AppModule`, and test memberships, invitations, and RBAC security via Supertest.

    Steps:
    1. `PermissionsController` (`GET /api/v1/permissions`, `@SkipTenant()`): returns all seeded permissions sorted by module/resource/action.
    2. `RolesController` (`/api/v1/companies/:companyId/roles`, protected by `TenantContextGuard` + `PermissionsGuard`):
       - `GET /` (`@RequirePermissions('roles.role.view')` or `users.membership.manage`): returns global system roles (`company_id IS NULL`) + company custom roles (`company_id = companyId`) with permission keys.
       - `POST /` (`@RequirePermissions('roles.role.manage')`): creates custom role (`company_id = companyId, is_system = false`, unique `(companyId, slug)`), validating caller holds all assigned permissions unless `Owner` (blocks privilege escalation).
       - `GET /:roleId`, `PATCH /:roleId`, `DELETE /:roleId`, `PUT /:roleId/permissions`: protect `is_system = true` roles (`403`), reject cross-company roles (`404`), prevent deleting roles assigned to active memberships (`409`), prevent granting unheld permissions (`403 PERMISSION_DENIED`), and audit all role changes.
    3. Register `MembershipsModule` and `RolesModule` in `AppModule`.
    4. Write `apps/api/src/test/security/memberships-rbac.spec.ts` covering:
       - Owner invites user -> Mailpit receives invite email -> invited user accepts via `POST /invitations/accept` -> gains membership & role permissions in `/auth/me`.
       - Mismatched email user cannot accept invite (`403`); expired/revoked invite rejected.
       - Last active Owner cannot be demoted or deleted (`409`); second Owner permits demoting the first.
       - Admin cannot demote/delete Owner or assign Owner role (`403 PERMISSION_DENIED`).
       - Custom role CRUD works within Company A; `is_system` roles cannot be modified/deleted; privilege escalation blocked; Company B cannot access or assign Company A's custom role (`404`/`403`).
       - `Driver` role user receives `403 PERMISSION_DENIED` on memberships, roles, company settings update, and audit logs.

    AVOID: Allowing `is_system` role modification or cross-company custom role visibility/assignment (`RBAC_AND_PERMISSIONS.md` §6, §10, §12).
    USE: Explicit `is_system` checks, caller-delegation checks, and real PostgreSQL + Mailpit Supertest verification.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/memberships-rbac.spec.ts
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
  </verify>
  <done>All membership, invitation (with Mailpit), custom role CRUD, last-Owner protection, and cross-tenant RBAC security tests pass.</done>
</task>

## Must-Haves
- [ ] Invitations dispatch via Outbox -> Mailpit, store hashed tokens, and accept strictly for matching verified email
- [ ] Last active Owner cannot be demoted, suspended, or removed
- [ ] System roles are immutable, custom roles are company-isolated, and privilege escalation is blocked
- [ ] Supertest security suite proves cross-tenant RBAC isolation and invitation/last-owner enforcement

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
