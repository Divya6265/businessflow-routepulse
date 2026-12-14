---
phase: 1
plan: 12
status: complete
completed_at: 2026-12-14T18:28:00+05:30
---

# Summary: Plan 1.12 — Authenticated Core App Shell & Platform Management Pages (`apps/web`)

## Results
- 3/3 tasks completed in `@workspace/web`.
- Built the authenticated `(app)` layout shell wrapping `@workspace/ui` `ApplicationLayout`, RBAC-filtered sidebar navigation (`Phase 2` / `Phase 3` module placeholders), `TenantSwitcher` (`+ Create Company` modal triggering `/onboarding/company`), and session/onboarding redirect guards.
- Implemented `/onboarding/company`, `/dashboard`, `/company/profile`, `/team` (members table, role editor modal, invitation dialog + table, revocation confirmation + `409` last-Owner handling), `/audit-logs` (paginated filterable viewer), and `/settings/profile` (profile name update + light/dark `ThemeProvider` toggle).
- Verified `apps/web` (`auth-client.test.tsx` + `core-shell.test.tsx` = `9/9` tests passed), `tsc --noEmit`, `eslint src`, and `next build` (`15/15` static pages).

## Tasks Completed
| Task | Description | Status |
|---|---|---|
| 1 | Build authenticated Core App Shell layout, RBAC navigation config, and Company Onboarding page | ✅ Verified |
| 2 | Build Dashboard, Company Profile, Team/Roles management, Audit Logs, and Profile/Theme Settings pages | ✅ Verified |
| 3 | Test RBAC sidebar filtering, Team/Invite/Role management, Audit Logs states, Theme toggle, and Next.js build | ✅ Verified |

## Files Changed
- `apps/web/src/modules/core/{navigation.ts,invite-member-dialog.tsx,edit-membership-dialog.tsx}`
- `apps/web/src/app/(app)/{layout.tsx,dashboard/page.tsx,company/profile/page.tsx,team/page.tsx,audit-logs/page.tsx,settings/profile/page.tsx}`
- `apps/web/src/app/onboarding/company/page.tsx`
- `apps/web/src/test/core-shell.test.tsx`
- `apps/web/tsconfig.json` (`next build` synced `lib` and `allowJs`)

## Verification
- `pnpm --filter @workspace/web test` → `2` test files passed (`auth-client.test.tsx` 5/5, `core-shell.test.tsx` 4/4), `9` tests passed.
- `pnpm --filter @workspace/web typecheck` → Exit code `0`.
- `pnpm --filter @workspace/web lint` → Exit code `0`.
- `pnpm --filter @workspace/web build` → `next build` succeeded (`15/15` static pages).

## Wave 9 Snapshot
- **Objective:** Deliver authenticated Core App Shell, tenant onboarding/switching, RBAC-gated navigation, Team/Roles/Audit Logs/Company/Settings pages, RTL tests, and production `next build`.
- **Verification:** `9/9` Vitest/RTL tests + `tsc --noEmit` + `eslint src` + `next build` all passed.
- **Next Wave TODO:** Execute Wave 10 (`13-PLAN.md` Playwright Phase 1 E2E suite with Mailpit helper, `SETUP.md` sync, and full workspace CI verification gate).
