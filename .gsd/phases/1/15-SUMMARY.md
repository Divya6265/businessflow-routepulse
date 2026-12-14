---
phase: 1
plan: 15
status: complete
completed_at: 2026-12-14T22:32:00+05:30
---

# Summary: Plan 1.15 — Isolate Playwright E2E Web/API Servers & Next.js `distDir`

## Results
- 1/1 task completed (`gap_closure: true`).
- Added configurable `distDir: process.env.NEXT_DIST_DIR || '.next'` in `apps/web/next.config.ts` and ignored `.next-e2e/` in `.gitignore`.
- Updated `playwright.config.ts` to isolate Playwright E2E on ports `4100` (API) and `3100` (`next dev` with `NEXT_DIST_DIR: '.next-e2e'` and `NEXT_PUBLIC_API_URL: http://localhost:4100/api/v1`) with `reuseExistingServer: false`, avoiding collisions with running dev servers or production `.next` builds.
- Updated `tests/e2e/phase1/core-platform.spec.ts` to read `E2E_API_URL` / `NEXT_PUBLIC_API_URL` (`http://localhost:4100/api/v1`).

## Files Changed
- `apps/web/next.config.ts`
- `playwright.config.ts`
- `tests/e2e/phase1/core-platform.spec.ts`
- `.gitignore`

## Verification
- `pnpm exec eslint playwright.config.ts tests apps/web/next.config.ts` → Exit code `0`.
- `pnpm --filter @workspace/web typecheck` → Exit code `0`.
- `pnpm -r build` → Exit code `0` (`shared`, `api`, `web` built).
- `pnpm test:e2e` → `1` test passed (`core-platform.spec.ts` passed against isolated `4100`/`3100` servers, `46.9s`, total `1.4m`).
