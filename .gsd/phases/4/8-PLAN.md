---
phase: 4
plan: 8
wave: 5
gap_closure: true
depends_on:
  - 4.7
files_modified:
  - tests/e2e/phase1/core-platform.spec.ts
  - .gsd/STATE.md
  - .gsd/ROADMAP.md
autonomous: true

must_haves:
  truths:
    - "pnpm --filter @workspace/api test completes with all 20/20 spec files passing on host (including api-hardening.spec.ts and mvp-security-audit.spec.ts)"
    - "pnpm test:e2e passes 4/4 tests across Phase 1-4 in a single clean run with no cold /register hydration flake"
    - ".gsd/STATE.md and .gsd/ROADMAP.md accurately reflect commit 6cc50c8 and final empirical host verification counts"
  artifacts:
    - "tests/e2e/phase1/core-platform.spec.ts"
    - ".gsd/STATE.md"
    - ".gsd/ROADMAP.md"
---

# Plan 4.8: Host API Security Gate, Phase 1 E2E Hydration Stability & State Sync

## Objective
Close the empirical verification gaps recorded in `.gsd/phases/4/VERIFICATION.md`: run and confirm the complete 20/20 `@workspace/api` test suite (specifically `api-hardening.spec.ts` and `mvp-security-audit.spec.ts`), eliminate the cold `/register` hydration race in `tests/e2e/phase1/core-platform.spec.ts` if reproducible, capture a single clean green `4/4` `pnpm test:e2e` run, and sync `.gsd/STATE.md` and `.gsd/ROADMAP.md`.

## Context
Load these files for context:
- `.gsd/phases/4/VERIFICATION.md`
- `apps/web/src/app/(auth)/register/page.tsx`
- `tests/e2e/phase1/core-platform.spec.ts`
- `.gsd/STATE.md`
- `.gsd/ROADMAP.md`

## Tasks

<task type="auto">
  <name>Run full 20/20 @workspace/api suite on host (starting with api-hardening and mvp-security-audit)</name>
  <files>
    apps/api/src/test/security/api-hardening.spec.ts
    apps/api/src/test/security/mvp-security-audit.spec.ts
  </files>
  <action>
    Execute on the host (with Docker PostgreSQL 16, MinIO, and Mailpit running; one command per invocation, no `&&` or `||`).

    Steps:
    1. Run `docker compose up -d` and `pnpm db:migrate:test`.
    2. Run `pnpm --filter @workspace/api test -- src/test/security/api-hardening.spec.ts` and capture exact pass count.
    3. Run `pnpm --filter @workspace/api test -- src/test/security/mvp-security-audit.spec.ts` and capture exact pass count.
    4. Run `pnpm --filter @workspace/api test` to completion and confirm all 20/20 spec files pass. If any test fails or times out, investigate and apply a minimal fix without weakening security or tenant checks.

    AVOID: Interrupting `pnpm --filter @workspace/api test` partway through — `auth-security.spec.ts` and concurrent specs legitimately take several seconds per Argon2id hash and DB reset.
    USE: Exact single-command runs and captured summary lines (Test Files / Tests / Duration).
  </action>
  <verify>
    pnpm --filter @workspace/api test
  </verify>
  <done>
    All 20/20 `@workspace/api` spec files (including `api-hardening.spec.ts`, `dashboard-isolation.spec.ts`, and `mvp-security-audit.spec.ts`) exit 0 with zero failures.
  </done>
</task>

<task type="auto">
  <name>Stabilize cold /register hydration in Phase 1 E2E spec and capture clean 4/4 pnpm test:e2e pass</name>
  <files>
    tests/e2e/phase1/core-platform.spec.ts
  </files>
  <action>
    Eliminate the cold-load hydration flake observed in host Run 2 when `/register` is filled before React Hook Form attaches handlers.

    Steps:
    1. In `tests/e2e/phase1/core-platform.spec.ts`, wait for the `/register` form inputs to be ready/settled on initial navigation (e.g., `await page.goto('/register', { waitUntil: 'networkidle' })` and assert `await expect(fullNameInput).toHaveValue('Alice Owner')`, `email`, and `password` before clicking `Create account`).
    2. Keep edits strictly minimal and test-only; do not weaken any assertions.
    3. Run `pnpm test:e2e` on host and confirm all 4/4 tests (`phase1`, `phase2`, `phase3`, `phase4/mvp-smoke.spec.ts`) pass in a single clean run.

    AVOID: Arbitrary `waitForTimeout(...)` sleeps.
    USE: `waitUntil: 'networkidle'` plus `toHaveValue(...)` assertions before form submission.
  </action>
  <verify>
    pnpm test:e2e
  </verify>
  <done>
    A single clean `pnpm test:e2e` run exits 0 with `4 passed`.
  </done>
</task>

<task type="auto">
  <name>Sync STATE.md and ROADMAP.md with commit 6cc50c8 and final host results</name>
  <files>
    .gsd/STATE.md
    .gsd/ROADMAP.md
  </files>
  <action>
    Update project tracking docs so they match actual git history and captured host test results.

    Steps:
    1. Update `.gsd/STATE.md` to record commit `6cc50c8`, exact `20/20` API test counts, exact `4/4` Playwright E2E result, and remove stale `"git commit pending outside sandbox"` wording.
    2. Update `.gsd/ROADMAP.md` Phase 4 status to reflect completion pending final `/verify 4` re-check (or verified once re-verification returns `passed`).
    3. Commit changes on host using `fix(phase-4): ...` or `docs(phase-4): ...` per `PROJECT_RULES.md`.
  </action>
  <verify>
    git log -1 --oneline
  </verify>
  <done>
    `.gsd/STATE.md` and `.gsd/ROADMAP.md` match git history and verified host evidence, ready for `/verify 4` re-verification.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `api-hardening.spec.ts`, `dashboard-isolation.spec.ts`, `mvp-security-audit.spec.ts`, and all 20/20 `@workspace/api` spec files pass on host
- [ ] `pnpm test:e2e` passes 4/4 in a single clean run
- [ ] `.gsd/STATE.md` and `.gsd/ROADMAP.md` reflect `6cc50c8` and final empirical counts

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in existing unit, integration, security, build, or E2E suites
