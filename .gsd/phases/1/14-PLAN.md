---
phase: 1
plan: 14
wave: 1
depends_on: []
files_modified:
  - apps/api/vitest.config.ts
autonomous: true
gap_closure: true
---

# Plan 1.14: Stabilize API Vitest Integration & Security Test Timeouts

## Objective
Eliminate deterministic and load-induced `5000ms` Vitest timeouts in `apps/api` integration and Supertest security suites (`memberships-rbac.spec.ts`, `auth-security.spec.ts`) by configuring explicit `testTimeout` and `hookTimeout` values in `apps/api/vitest.config.ts` appropriate for multi-user Argon2id hashing, PostgreSQL resets, `pg-boss` outbox dispatch, and Mailpit polling.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/phases/1/VERIFICATION.md`
- `apps/api/vitest.config.ts`
- `apps/api/src/test/security/memberships-rbac.spec.ts`

## Tasks

<task type="auto">
  <name>Configure Vitest testTimeout and hookTimeout in apps/api/vitest.config.ts</name>
  <files>
    apps/api/vitest.config.ts
  </files>
  <action>
    Update `apps/api/vitest.config.ts` so Supertest security and integration specs have sufficient timeout headroom without altering any security assertions or Argon2id parameters.

    Steps:
    1. Open `apps/api/vitest.config.ts` and add `testTimeout: 20_000` and `hookTimeout: 20_000` inside `defineConfig({ test: { ... } })`.
    2. Preserve `environment: 'node'`, `fileParallelism: false`, `include: ['src/**/*.spec.ts', 'src/**/*.test.ts']`, `swc.vite({ module: { type: 'es6' } })`, and `tsconfigPaths()`.

    AVOID: Lowering Argon2id security parameters, removing `beforeEach` DB resets, or increasing concurrency (`fileParallelism: true`) against the shared test database.
    USE: Explicit Vitest timeouts (`20_000` ms) matching real multi-user Argon2id + Outbox + Mailpit roundtrips.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api test
  </verify>
  <done>`apps/api/vitest.config.ts` defines `testTimeout: 20_000` and `hookTimeout: 20_000`, and `pnpm --filter @workspace/api test` passes all 5 test files and 24 tests with exit code 0.</done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `apps/api/vitest.config.ts` explicitly sets `testTimeout` and `hookTimeout` (`>= 20_000` ms)
- [ ] `pnpm --filter @workspace/api test` passes `5/5` files (`24/24` tests, including `memberships-rbac.spec.ts`) cleanly

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
