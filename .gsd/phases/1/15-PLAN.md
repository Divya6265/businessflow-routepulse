---
phase: 1
plan: 15
wave: 1
depends_on: []
files_modified:
  - apps/web/next.config.ts
  - playwright.config.ts
  - tests/e2e/phase1/core-platform.spec.ts
  - .gitignore
autonomous: true
gap_closure: true
---

# Plan 1.15: Isolate Playwright E2E Web/API Servers & Next.js `distDir`

## Objective
Prevent `pnpm test:e2e` from colliding with a running `pnpm dev` session or a prior `pnpm -r build` (which overwrites the shared `.next` folder and leaves a live `next dev` process serving `404` CSS/JS assets) by isolating Next.js E2E output via `NEXT_DIST_DIR`, running Playwright on dedicated E2E ports (`4100`/`3100`) with `reuseExistingServer: false`, and verifying `tests/e2e/phase1/core-platform.spec.ts` passes end-to-end.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/phases/1/VERIFICATION.md`
- `apps/web/next.config.ts`
- `apps/api/src/common/config/env.config.ts`
- `playwright.config.ts`
- `tests/e2e/phase1/core-platform.spec.ts`
- `.gitignore`

## Tasks

<task type="auto">
  <name>Add configurable NEXT_DIST_DIR to Next.js and isolate Playwright webServer ports</name>
  <files>
    apps/web/next.config.ts
    playwright.config.ts
    tests/e2e/phase1/core-platform.spec.ts
    .gitignore
  </files>
  <action>
    Isolate Playwright E2E server startup and Next.js build output from local `pnpm dev` (ports `3000`/`4000`, `.next`).

    Steps:
    1. Update `apps/web/next.config.ts` to set `distDir: process.env.NEXT_DIST_DIR || '.next'`.
    2. Add `.next-e2e/` under `# Build outputs` in `.gitignore`.
    3. Update `playwright.config.ts`:
       - Define `E2E_API_PORT = process.env.E2E_API_PORT || '4100'` and `E2E_WEB_PORT = process.env.E2E_WEB_PORT || '3100'`.
       - Compute `E2E_APP_URL = \`http://localhost:${E2E_WEB_PORT}\`` and `E2E_API_URL = \`http://localhost:${E2E_API_PORT}/api/v1\``, and export `process.env.E2E_API_URL = E2E_API_URL` so test workers read the exact E2E API URL.
       - Set `timeout: 120_000`, `expect: { timeout: 20_000 }`, and `use.baseURL = E2E_APP_URL`.
       - Configure `webServer` with `reuseExistingServer: false` for both servers:
         * API: `command: apiBuilt ? 'pnpm --filter @workspace/api start' : 'pnpm --filter @workspace/api dev'`, `url: \`${E2E_API_URL}/health\``, `env: { PORT: E2E_API_PORT, APP_URL: E2E_APP_URL, API_URL: \`http://localhost:${E2E_API_PORT}\`, CORS_ORIGIN: E2E_APP_URL }`.
         * Web: `command: \`pnpm --filter @workspace/web exec next dev --port ${E2E_WEB_PORT}\``, `url: \`${E2E_APP_URL}/login\``, `env: { NEXT_DIST_DIR: '.next-e2e', NEXT_PUBLIC_API_URL: E2E_API_URL }`.
    4. Update `tests/e2e/phase1/core-platform.spec.ts` line 4 so `API_BASE_URL` resolves `(process.env.E2E_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4100/api/v1').replace(/\/+$/, '')`.

    AVOID: Reusing existing `:3000`/`:4000` servers (`reuseExistingServer: true`) or writing E2E compile artifacts into `apps/web/.next`.
    USE: Dedicated ports (`4100`/`3100`) and `NEXT_DIST_DIR=.next-e2e` so `pnpm -r build`, `pnpm dev`, and `pnpm test:e2e` remain mutually safe.
  </action>
  <verify>
    pnpm exec eslint playwright.config.ts tests apps/web/next.config.ts
    pnpm --filter @workspace/web typecheck
    pnpm -r build
    pnpm test:e2e
  </verify>
  <done>Playwright launches isolated NestJS (`4100`) and Next.js (`3100`, `.next-e2e`) servers cleanly without disturbing `.next` or `:3000`/`:4000`, and `tests/e2e/phase1/core-platform.spec.ts` passes `1/1` end-to-end.</done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `apps/web/next.config.ts` supports `NEXT_DIST_DIR` (defaulting to `.next`) and `.gitignore` ignores `.next-e2e/`
- [ ] `playwright.config.ts` launches isolated API & Web servers with `reuseExistingServer: false`
- [ ] `pnpm -r build` and `pnpm test:e2e` pass sequentially (`core-platform.spec.ts` `1/1`) even when `pnpm dev` is running on `:3000`/`:4000`

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
