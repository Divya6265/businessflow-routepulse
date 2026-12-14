---
phase: 1
plan: 10
status: complete
completed_at: 2026-12-14T18:15:00+05:30
---

# Summary: Plan 1.10 — Team Memberships, Invitations & RBAC Roles/Permissions API (`apps/api`)

## Results
- 3/3 tasks completed in `@workspace/api`.
- Implemented `MembershipsModule` (`/api/v1/companies/:companyId/memberships` + `/invitations/accept` via `InvitationsController`) with `FOR UPDATE` last-active-`Owner` protection, Admin-vs-Owner boundaries, and Outbox/Mailpit invitation emails.
- Implemented `RolesModule` (`GET /api/v1/permissions` + `/api/v1/companies/:companyId/roles` CRUD + `PUT /:roleId/permissions`) with immutable `is_system` roles and privilege-escalation prevention.
- Verified `memberships-rbac.spec.ts` (`3/3` tests passed against real PostgreSQL + Mailpit + Supertest).

## Tasks Completed
| Task | Description | Status |
|---|---|---|
| 1 | Implement MembershipsModule with last-active-Owner guard and role assignment | ✅ Verified |
| 2 | Implement company invitations creation (via Outbox/Mailpit), listing/revocation, and acceptance endpoint | ✅ Verified |
| 3 | Implement PermissionsController & RolesController CRUD and Supertest RBAC/invitation security tests | ✅ Verified |

## Files Changed
- `apps/api/src/modules/memberships/{memberships.dto.ts,memberships.module.ts,memberships.service.ts,memberships.controller.ts,invitations.controller.ts}`
- `apps/api/src/modules/roles/{roles.dto.ts,roles.module.ts,roles.service.ts,roles.controller.ts,permissions.controller.ts}`
- `apps/api/src/app.module.ts`
- `apps/api/src/test/security/memberships-rbac.spec.ts`

## Verification
- `pnpm --filter @workspace/api test src/test/security/memberships-rbac.spec.ts` → `1` test file passed, `3` tests passed.
