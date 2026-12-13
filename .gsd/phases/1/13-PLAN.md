---
phase: 1
plan: 13
wave: 10
depends_on: ["12"]
files_modified:
  - playwright.config.ts
  - package.json
  - tests/e2e/helpers/mailpit.ts
  - tests/e2e/phase1/core-platform.spec.ts
  - docs/04-development/SETUP.md
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Playwright E2E verifies full Phase 1 journey end-to-end against real NestJS API, Next.js Web, PostgreSQL (app_runtime), and Mailpit"
    - "Unverified login fails in browser, Mailpit email verification unlocks login, Company A and Company B isolation holds end-to-end, and invitation acceptance + role assignment + audit logs work in browser"
    - "Full workspace CI pipeline (typecheck, lint, unit/integration/security tests, Playwright E2E, and build) passes with zero failures"
  artifacts:
    - "playwright.config.ts orchestrates NestJS API and Next.js Web servers cleanly"
    - "tests/e2e/helpers/mailpit.ts extracts verification and invitation tokens from Mailpit REST API"
    - "tests/e2e/phase1/core-platform.spec.ts passes against live stack"
    - "docs/04-development/SETUP.md matches actual workspace commands and environment variables"
  key_links:
    - "Playwright E2E observes real Mailpit delivery rather than bypassing email verification"
    - "All package test/typecheck/lint/build scripts execute non-interactively"
---

# Plan 1.13: Playwright Phase 1 E2E Suite & Full Verification Gate

## Objective
Set up Playwright end-to-end testing with Mailpit inbox token extraction, execute the complete Phase 1 browser E2E suite (registration -> unverified rejection -> Mailpit verification -> Company A onboarding -> invite User B via Mailpit -> role assignment -> Company B switching & isolation -> audit logs -> dark theme -> logout), synchronize `SETUP.md` if needed, and execute the full Phase 1 CI verification gate across all packages.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/ROADMAP.md`
- `docs/04-development/SETUP.md`
- `docs/07-quality/TESTING_STRATEGY.md` (§10, §13, §15)

## Tasks

<task type="auto">
  <name>Configure Playwright, Mailpit E2E helper, and Phase 1 multi-tenant browser E2E suite</name>
  <files>
    playwright.config.ts
    package.json
    tests/e2e/helpers/mailpit.ts
    tests/e2e/phase1/core-platform.spec.ts
  </files>
  <action>
    Configure Playwright and run end-to-end browser verification covering all Phase 1 Core Platform workflows (`TESTING_STRATEGY.md` §10).

    Steps:
    1. Create `playwright.config.ts` (`testDir: './tests/e2e'`, `webServer` entries starting NestJS API `http://localhost:4000/api/v1/health` and Next.js Web `http://localhost:3000/login`, trace/screenshot on failure), install Chromium (`pnpm exec playwright install chromium`), and wire `"test:e2e": "playwright test"` in `package.json`.
    2. Create `tests/e2e/helpers/mailpit.ts` polling `GET http://localhost:8025/api/v1/messages` + message body by recipient/subject and parsing verification/reset/invitation token query parameters (`TESTING_STRATEGY.md` §10 line 458).
    3. Create `tests/e2e/phase1/core-platform.spec.ts` verifying:
       - User A registers on `/register` -> attempts `/login` before verifying -> rejected with verification prompt.
       - Consumes verification token from Mailpit -> verifies on `/verify-email` -> logs in -> lands on `/onboarding/company` -> creates `Company A`.
       - Invites User B from `/team` as `Driver` -> User B registers, verifies email via Mailpit, accepts Company A invitation via Mailpit link -> logs into Company A -> sees `Driver` nav restrictions and receives `403` calling `GET /companies/:companyA/audit-logs`.
       - User A creates `Company B` via switcher "+ Create Company" -> switches between Company A and Company B -> confirms Company A audit logs (`company.created`, `membership.invited`) are scoped strictly to Company A and disappear when switched to Company B.
       - User A changes User B's role from `Driver` to `Admin` on `/team`, updates Company A profile, toggles dark mode on `/settings/profile` (verifying `html.dark` persists across reload), and logs out cleanly.

    AVOID: Bypassing email verification in E2E with direct DB edits or skipping multi-company isolation verification (`DECISION-007`, `TESTING_STRATEGY.md` §10).
    USE: Real Mailpit API token extraction + real Playwright browser context across two users and two companies.
  </action>
  <verify>
    pnpm exec playwright install chromium
    pnpm test:e2e
  </verify>
  <done>Playwright Phase 1 E2E suite passes against real NestJS, Next.js, PostgreSQL (`app_runtime`), and Mailpit.</done>
</task>

<task type="auto">
  <name>Synchronize SETUP.md and run complete Phase 1 workspace CI verification gate</name>
  <files>
    docs/04-development/SETUP.md
  </files>
  <action>
    Ensure `SETUP.md` matches the exact implemented environment variables and commands, and run every Phase 1 verification check cleanly (`TESTING_STRATEGY.md` §13, `AGENTS.md` §13).

    Steps:
    1. Review `docs/04-development/SETUP.md` §5–9 and update environment variable keys (`MIGRATION_DATABASE_URL`, `DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_ACCESS_SECRET`, `COOKIE_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `S3_ENDPOINT`, etc.) and actual commands (`docker compose up -d`, `pnpm install --frozen-lockfile`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm -r typecheck`, `pnpm -r lint`, `pnpm -r test`, `pnpm test:e2e`, `pnpm -r build`).
    2. Run every verification gate command one per invocation (NO `&&` or `||`):
       - `pnpm -r typecheck`
       - `pnpm -r lint`
       - `pnpm --filter @workspace/shared test`
       - `pnpm --filter @workspace/ui test`
       - `pnpm --filter @workspace/api test`
       - `pnpm --filter @workspace/web test`
       - `pnpm -r build`
       - `pnpm test:e2e`
    3. Verify `git status` shows no tracked `.env` or stray build artifacts.

    AVOID: Claiming verification passed without running every suite after the final edit (`PROJECT_RULES.md` §Proof Requirements).
    USE: Sequential command execution capturing passing output for every workspace gate.
  </action>
  <verify>
    pnpm -r typecheck
    pnpm -r lint
    pnpm --filter @workspace/shared test
    pnpm --filter @workspace/ui test
    pnpm --filter @workspace/api test
    pnpm --filter @workspace/web test
    pnpm -r build
    pnpm test:e2e
  </verify>
  <done>`SETUP.md` is synchronized and every Phase 1 typecheck, lint, unit, RLS integration, Supertest security, RTL, build, and Playwright E2E gate passes.</done>
</task>

## Must-Haves
- [ ] Playwright E2E verifies registration, Mailpit email verification, login, Company A/B onboarding & switching, Mailpit invitation acceptance, role assignment, audit logs, theme persistence, and cross-tenant isolation
- [ ] `docs/04-development/SETUP.md` matches actual workspace scripts and environment variables
- [ ] Full CI verification gate (`typecheck`, `lint`, `shared/ui/api/web` tests, `build`, `test:e2e`) passes cleanly

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
