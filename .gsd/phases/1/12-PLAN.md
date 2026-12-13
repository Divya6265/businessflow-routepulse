---
phase: 1
plan: 12
wave: 9
depends_on: ["10", "11"]
files_modified:
  - apps/web/src/modules/core/navigation.ts
  - apps/web/src/modules/core/invite-member-dialog.tsx
  - apps/web/src/modules/core/edit-membership-dialog.tsx
  - apps/web/src/app/(app)/layout.tsx
  - apps/web/src/app/onboarding/company/page.tsx
  - apps/web/src/app/(app)/dashboard/page.tsx
  - apps/web/src/app/(app)/company/profile/page.tsx
  - apps/web/src/app/(app)/team/page.tsx
  - apps/web/src/app/(app)/audit-logs/page.tsx
  - apps/web/src/app/(app)/settings/profile/page.tsx
  - apps/web/src/test/core-shell.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Authenticated shell displays active company switcher, permission-filtered Core links, and Phase 2/3 coming-soon indicators for BusinessFlow & RoutePulse"
    - "Users without memberships are guided to /onboarding/company to create their first company"
    - "Owners/Admins can invite members, assign any of the 10 seeded roles, suspend/revoke with ConfirmationDialog, and edit company profile"
    - "Authorized users can search/filter/paginate company audit logs and manage profile, password, sessions, and light/dark theme"
  artifacts:
    - "apps/web/src/app/(app)/layout.tsx wires ApplicationLayout, Sidebar, Topbar, and TenantSwitcher to AuthProvider"
    - "apps/web/src/app/onboarding/company/page.tsx creates first company via POST /api/v1/companies"
    - "apps/web/src/app/(app)/dashboard, company/profile, team, audit-logs, and settings/profile pages implement all Phase 1 Core screens"
    - "apps/web/src/test/core-shell.test.tsx passes RTL tests and pnpm --filter @workspace/web build succeeds"
  key_links:
    - "TenantSwitcher triggers AuthProvider.switchCompany(companyId) -> PATCH /companies/current -> queryClient.clear()"
    - "PermissionGuard and Sidebar nav evaluation hide unauthorized actions while backend guards enforce security"
---

# Plan 1.12: Authenticated Core App Shell & Platform Management Pages (`apps/web`)

## Objective
Build the authenticated `(app)` layout shell (`ApplicationLayout`, `Sidebar`, `Topbar`, `TenantSwitcher`), company onboarding (`/onboarding/company`), Core Dashboard (`/dashboard` with BusinessFlow/RoutePulse Phase 2/3 gated nav indicators), Company Profile (`/company/profile`), Team Memberships & Role Assignment (`/team`), Audit Logs viewer (`/audit-logs`), and User Settings (`/settings/profile`), verified by RTL tests and production `next build`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-007`)
- `docs/03-design/DESIGN.md` (§3–6, §10A, §11.5, §13)
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (§4, §8)
- `docs/07-quality/TESTING_STRATEGY.md` (§9)

## Tasks

<task type="auto">
  <name>Build authenticated (app) layout shell, TenantSwitcher wiring, /onboarding/company, and /dashboard</name>
  <files>
    apps/web/src/modules/core/navigation.ts
    apps/web/src/app/(app)/layout.tsx
    apps/web/src/app/onboarding/company/page.tsx
    apps/web/src/app/(app)/dashboard/page.tsx
  </files>
  <action>
    Implement the shared authenticated SaaS shell, company onboarding flow, and Core Dashboard (`DESIGN.md` §3–5, `DECISION-007`).

    Steps:
    1. Create `navigation.ts` defining Core Platform links (`Dashboard`, `Company Profile` [`settings.company.view`], `Team & Roles` [`users.membership.view`], `Audit Logs` [`audit.log.view`], `Settings`) alongside BusinessFlow (`Phase 2`) and RoutePulse (`Phase 3`) coming-soon section links (`disabled: true`, badge `'Phase 2'` / `'Phase 3'` per `DECISION-007`).
    2. Create `(app)/layout.tsx`: redirects unauthenticated users to `/login` and zero-membership users to `/onboarding/company`; renders `@workspace/ui` `ApplicationLayout` with `Sidebar`, `Topbar` (theme toggle + logout/settings menu), and `TenantSwitcher` connected to `switchCompany` + "+ Create Company" routing to `/onboarding/company`.
    3. Create `/onboarding/company/page.tsx`: `CreateCompanySchema` form calling `POST /api/v1/companies`, refreshing `AuthProvider`, clearing query cache, and routing to `/dashboard`.
    4. Create `/dashboard/page.tsx`: renders active company summary card, user's role & permissions count, accessible companies quick-switcher, recent company audit activity (if `audit.log.view`), and BusinessFlow / RoutePulse upcoming module cards (`DESIGN.md` §5.1).

    AVOID: Displaying hardcoded fake operational metrics (`DESIGN.md` §5.3) or leaking cached data across company switches.
    USE: Real `/auth/me`, `/companies`, and `/audit-logs` queries keyed by `activeCompanyId`.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>Authenticated shell layout, company onboarding, and Core Dashboard compile cleanly.</done>
</task>

<task type="auto">
  <name>Build /company/profile, /team (invite & role assignment), /audit-logs, and /settings/profile pages</name>
  <files>
    apps/web/src/app/(app)/company/profile/page.tsx
    apps/web/src/modules/core/invite-member-dialog.tsx
    apps/web/src/modules/core/edit-membership-dialog.tsx
    apps/web/src/app/(app)/team/page.tsx
    apps/web/src/app/(app)/audit-logs/page.tsx
    apps/web/src/app/(app)/settings/profile/page.tsx
  </files>
  <action>
    Implement all remaining Phase 1 Core Platform management pages using `@workspace/ui` and `@workspace/shared`.

    Steps:
    1. `/company/profile/page.tsx`: shows active company profile (`GET /companies/:companyId`); when `settings.company.update` is held (`PermissionGuard`), enables `UpdateCompanySchema` editing via `PATCH /companies/:companyId`.
    2. `/team/page.tsx` + `invite-member-dialog.tsx` + `edit-membership-dialog.tsx`:
       - Fetches memberships, pending invitations, and company roles (`GET /companies/:companyId/roles` — displaying the 10 seeded system roles).
       - `InviteMemberDialog`: `InviteMemberSchema` modal submitting `POST .../invitations` with role selector and toast feedback.
       - `EditMembershipDialog`: `UpdateMembershipSchema` modal updating status (`ACTIVE`/`SUSPENDED`) or primary `roleId` (`PATCH .../memberships/:id`), surfacing backend last-Owner errors cleanly.
       - Revoke membership / revoke invitation actions guarded by `ConfirmationDialog` (`DESIGN.md` §6.4) and `PermissionGuard` (`users.membership.manage`).
    3. `/audit-logs/page.tsx`: `DataTable` + `SearchInput`/action/entityType filters + `Pagination` backed by `GET /companies/:companyId/audit-logs`.
    4. `/settings/profile/page.tsx`: `UpdateProfileSchema` (`PATCH /users/me`), `ChangePasswordSchema` (`PATCH /users/me/password`), active sessions list (`GET /users/me/sessions`) with revoke `ConfirmationDialog` (`DELETE /users/me/sessions/:sessionId`), and Light/Dark/System theme toggle (`useTheme`).

    AVOID: Skipping `ConfirmationDialog` on destructive revocations, or adding an out-of-scope custom-role UI editor (`DECISION-007`).
    USE: Shared `@workspace/ui` tables, status badges, confirmation dialogs, and loading/empty/error states.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>Company Profile, Team & Role Assignment, Audit Logs, and Settings pages compile cleanly.</done>
</task>

<task type="auto">
  <name>Write RTL tests for Core Shell & Team pages and verify production Next.js build</name>
  <files>
    apps/web/src/test/core-shell.test.tsx
  </files>
  <action>
    Write RTL tests verifying Core Shell behavior (`TESTING_STRATEGY.md` §9) and validate `next build`.

    Steps:
    1. Create `apps/web/src/test/core-shell.test.tsx` testing:
       - Navigation hides `Team & Roles` / `Audit Logs` for a `Driver` user while displaying them for an `Owner`.
       - `TeamPage` renders memberships with `StatusBadge`, opens `InviteMemberDialog` and submits invite, triggers `ConfirmationDialog` before membership revocation, and displays error feedback when last-Owner protection triggers.
       - `AuditLogsPage` renders paginated data rows, empty state when 0 results, and error retry UI on API failure.
       - `SettingsProfilePage` switches theme (`html.dark` class toggled).
    2. Run `pnpm --filter @workspace/web test`, `pnpm --filter @workspace/web lint`, and `pnpm --filter @workspace/web build`.

    AVOID: Skipping `next build` verification (`TESTING_STRATEGY.md` §13).
    USE: Full Vitest suite + ESLint + production `next build`.
  </action>
  <verify>
    pnpm --filter @workspace/web test
    pnpm --filter @workspace/web lint
    pnpm --filter @workspace/web build
  </verify>
  <done>All `@workspace/web` RTL tests, ESLint, and `next build` pass with zero errors.</done>
</task>

## Must-Haves
- [ ] Authenticated shell renders active company switcher, Core navigation filtered by permissions, and Phase 2/3 gated nav indicators
- [ ] Users can onboard a company, edit company profile, invite members, assign any of the 10 seeded roles, suspend/revoke with confirmation, view audit logs, and manage sessions/theme
- [ ] `next build` and RTL tests pass cleanly

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
