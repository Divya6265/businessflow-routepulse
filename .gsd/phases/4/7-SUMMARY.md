---
phase: 4
plan: 7
completed_at: 2026-12-25T16:46:00Z
status: partial_sandbox_verified
---

# Summary: Plan 4.7 — Full MVP Playwright E2E Smoke Suite, Docs Sync & Release Verification Gate

## Results
- All 3 tasks executed; all code, documentation, static analysis, unit/RTL tests, and production builds passed inside the sandbox.
- Live database-backed checks (`pnpm --filter @workspace/api test`, live `pnpm test:e2e`) and `git commit` remain host-only because Docker/PostgreSQL/MinIO/Mailpit (`localhost:5432` unreachable) and `.git/index.lock` are unavailable inside the sandbox.
- `.gsd/STATE.md` and `.gsd/ROADMAP.md` were intentionally left untouched per orchestrator instructions.

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create Phase 4 full MVP Playwright smoke suite (`tests/e2e/phase4/mvp-smoke.spec.ts`) | Pending host commit (`.git/index.lock` blocked) | ⚠️ Written & statically verified (`--list`, ESLint, Prettier, `tsc`); live E2E run host-only |
| 2 | Synchronize `docs/02-architecture/API.md`, `docs/04-development/SETUP.md`, and `README.md` | Pending host commit (`.git/index.lock` blocked) | ✅ Verified via `Select-String` |
| 3 | Run full workspace release verification gate (single PowerShell-safe commands) | Pending host commit (`.git/index.lock` blocked) | ⚠️ All sandbox-capable checks passed (`typecheck`, `lint`, `shared`/`ui`/`web` tests, `shared`/`api`/`web` builds); live API Vitest & Playwright E2E host-only |

## Files Created / Changed
- `tests/e2e/phase4/mvp-smoke.spec.ts` — Created full MVP Playwright smoke suite reusing `waitForMailpitMessage` and `extractTokenFromEmail` from `../helpers/mailpit`, covering:
  - Runtime collectors (`pageerror`, `console.error` excluding only expected unauthenticated `/auth/refresh` `401` on initial mount, and API `403`/`>=500` checks during Owner A flow).
  - Owner A registration, Mailpit verification, Company A onboarding, assertion that `"Phase 3"` / `"Scheduled in Phase 3"` text is absent, and initial empty dashboard KPIs (`0` Active Products, `0` Total Deliveries, `—` Completion Rate).
  - Full MVP workflow: Category creation, 2-variant Product creation (`BOX-V1-*` default, `BOX-V2-*` non-default) and switching default variant to `BOX-V2-*`, Warehouse creation & stock adjustment (`onHand = 10` on V2 at cost `7.50`), Customer creation, Sales Order creation (`qty = 4` of V2 at selling price `15.00`) & confirmation, Driver & Vehicle creation in `/routepulse/fleet`, Delivery creation (`qty = 4`), assignment, start (`IN_TRANSIT` deducts reserved stock to `6 on hand · 0 reserved`), completion with POD (`deliveredAt`, `receivedBy: 'Jamie Lee'`), and `expect.poll(...)` reload waiting for `pg-boss` outbox sync to exact `DELIVERED` badge.
  - Live dashboard KPI reflection checks: Active Products `1`, Inventory Value `$45.00` (`6 on hand · 0 reserved`), Confirmed Sales Value `$60.00`, `DELIVERED` badge in Recent Sales Orders, cross-check against `GET /api/v1/businessflow/dashboard` (`salesByStatus.DELIVERED === 1`, `inventoryValue === '45.00'`), RoutePulse Total Deliveries `1`, Completion Rate `100%`, and empty action-needed queue (`No deliveries need action`).
  - Light/dark theme toggle verification and mobile viewport (`390x844`) zero horizontal overflow check.
  - Isolated Company B context verifying zero data leak on `/dashboard` (`0` products, `0` deliveries, `—` completion rate, no Company A customer/product text), direct API read of Company A's delivery returns `404`, and spoofing `X-Company-Id` with Company A's ID returns `403`.
- `docs/02-architecture/API.md` — Added `§5.9 BusinessFlow Dashboard API` (`GET /api/v1/businessflow/dashboard`, `reports.businessflow.view`, `lowStockThreshold`, `recentLimit`, `NUMERIC(18,2)` aggregate strings, active stocked low-stock rule), `§6.5 RoutePulse Dashboard API` (`GET /api/v1/routepulse/dashboard`, `routepulse.report.view`, `recentLimit`, nullable `completionRatePercent`), and `§13` runtime hardening details (`SWAGGER_ENABLED`, disabled `X-Powered-By`, baseline security headers, prod HSTS, `app.enableShutdownHooks()`, wildcard `CORS_ORIGIN=*` rejection in prod).
- `docs/04-development/SETUP.md` — Added optional `SWAGGER_ENABLED` env var, production hardening note (`CORS_ORIGIN=*` forbidden when `NODE_ENV=production`), and dual PowerShell/Bash full MVP release verification command blocks (one command per line, no `&&`).
- `README.md` — Removed duplicated closing code fence and duplicated `## Quick Links` section; added `apps/` (`api`, `web`), `packages/` (`shared`, `ui`), and `tests/e2e/` to Repository Structure tree.

## Deviations Applied
- `[Rule 3 - Formatting]` Ran `pnpm exec prettier --write tests/e2e/phase4/mvp-smoke.spec.ts` after `prettier --check` reported formatting warnings; re-verified ESLint and Playwright discovery afterward.
- `[Rule 2 - Verification Clarity]` Added explicit `Base endpoint: GET /api/v1/.../dashboard` lines inside `§5.9` and `§6.5` of `docs/02-architecture/API.md` so both relative-table conventions and full-path grep checks match cleanly.
- `[Environment Constraint]` Did not run `git commit` (`.git/index.lock` blocked in sandbox) and did not run live DB/E2E suites (`localhost:5432` unreachable in sandbox).

## Verification Results (Empirical)

### Passed Inside Sandbox
- `pnpm exec playwright test --list` -> Exit `0` (`Total: 4 tests in 4 files`, discovering `phase1/core-platform.spec.ts`, `phase2/businessflow.spec.ts`, `phase3/routepulse.spec.ts`, and `phase4/mvp-smoke.spec.ts:139:3`).
- `pnpm exec eslint tests/e2e/phase4/mvp-smoke.spec.ts` -> Exit `0` (0 errors, 0 warnings; re-verified after Prettier write).
- `pnpm exec prettier --write tests/e2e/phase4/mvp-smoke.spec.ts` -> Exit `0`.
- `pnpm exec tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --typeRoots apps/api/node_modules/@types tests/e2e/phase4/mvp-smoke.spec.ts` -> Exit `0`.
- `Select-String -Path "docs/02-architecture/API.md" -Pattern "/businessflow/dashboard","/routepulse/dashboard","SWAGGER_ENABLED"` -> Exit `0` (matched lines 281, 361, 557).
- `Select-String -Path "docs/04-development/SETUP.md" -Pattern "SWAGGER_ENABLED","CORS_ORIGIN"` -> Exit `0` (matched lines 140, 141, 144).
- `Select-String -Path "README.md" -Pattern "^## Quick Links"` -> Exit `0` (exactly 1 match, line 54).
- `pnpm -r typecheck` -> Exit `0` (`4/4`: `packages/shared`, `packages/ui`, `apps/api`, `apps/web`).
- `pnpm -r lint` -> Exit `0` (`4/4`: `packages/shared`, `packages/ui`, `apps/api`, `apps/web`).
- `pnpm --filter @workspace/shared build` -> Exit `0` (`tsc`).
- `pnpm --filter @workspace/shared test` -> Exit `0` (`5` test files, `31 passed (31)`).
- `pnpm --filter @workspace/ui test` -> Exit `0` (`1` test file, `10 passed (10)`).
- `pnpm --filter @workspace/web test` -> Exit `0` (`5` test files, `29 passed (29)`).
- `pnpm --filter @workspace/api build` -> Exit `0` (`nest build`).
- `pnpm --filter @workspace/web build` -> Exit `0` (`next build`, Next.js `15.5.29`, `25/25` routes generated; non-fatal warning: Next.js ESLint plugin not detected in ESLint config).

### Blocked Inside Sandbox (Run on Host)
- `Test-NetConnection -ComputerName localhost -Port 5432 -InformationLevel Quiet` -> `False` (PostgreSQL unreachable in sandbox; Docker Compose PG/MinIO/Mailpit not accessible).
- Host-only follow-up commands (PowerShell — one command per line):
  ```powershell
  docker compose up -d
  pnpm db:migrate:test
  pnpm --filter @workspace/api test
  pnpm test:e2e
  git add -A
  git commit -m "test(phase-4): add MVP E2E smoke suite, sync docs, and run release gate"
  git log -1 --oneline
  ```
