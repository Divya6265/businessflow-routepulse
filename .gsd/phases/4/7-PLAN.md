---
phase: 4
plan: 7
wave: 4
gap_closure: false
depends_on:
  - 4.5
  - 4.6
files_modified:
  - tests/e2e/phase4/mvp-smoke.spec.ts
  - docs/02-architecture/API.md
  - docs/04-development/SETUP.md
  - README.md
autonomous: true

must_haves:
  truths:
    - "Playwright Phase 4 MVP smoke test passes the complete SPEC journey including multi-variant default replacement, sales order confirmation, delivery + POD completion, outbox sync to DELIVERED, live dashboard KPI reflection, Company B isolation, and responsive mobile viewport check"
    - "API.md documents GET /api/v1/businessflow/dashboard, GET /api/v1/routepulse/dashboard, query parameters, security headers, and SWAGGER_ENABLED"
    - "README.md removes duplicated Quick Links fence and lists apps/, packages/, and tests/"
    - "Full workspace release verification gate (typecheck, lint, test, build, test:e2e) passes cleanly with captured command outputs"
  artifacts:
    - "tests/e2e/phase4/mvp-smoke.spec.ts"
    - "docs/02-architecture/API.md"
    - "docs/04-development/SETUP.md"
    - "README.md"
---

# Plan 4.7: Full MVP Playwright E2E Smoke Suite, Docs Sync & Release Verification Gate

## Objective
Add the final MVP Playwright smoke suite covering every `.gsd/SPEC.md` success criterion (including live dashboard KPI reflection, multi-variant default rules, Company B isolation, theme/mobile layout, and zero console/403/500 errors), synchronize `API.md`/`SETUP.md`/`README.md`, and run the complete workspace verification gate across all packages and E2E suites.

> **Precondition Note:** Per `.gsd/STATE.md`, Phase 3 (`11/11` plans) is executed but live host verification (`docker compose up -d`, `pnpm db:migrate:test`, Phase 3 API tests, web build, Phase 3 Playwright E2E) and the Phase 3 git commit remain pending outside the sandbox. Ensure Docker services (PostgreSQL 16, MinIO, Mailpit) are running on the host and test migrations are applied before executing Task 3.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/STATE.md`
- `tests/e2e/phase3/routepulse.spec.ts`
- `tests/e2e/helpers/mailpit.ts`
- `playwright.config.ts`
- `docs/02-architecture/API.md`
- `docs/04-development/SETUP.md`
- `README.md`

## Tasks

<task type="auto">
  <name>Create Phase 4 full MVP Playwright smoke suite</name>
  <files>
    tests/e2e/phase4/mvp-smoke.spec.ts
  </files>
  <action>
    Create `tests/e2e/phase4/mvp-smoke.spec.ts` following `tests/e2e/phase3/routepulse.spec.ts` conventions (reuse `waitForMailpitMessage` and `extractTokenFromEmail` from `../helpers/mailpit`).

    Steps:
    1. Attach `page.on('console')` and `page.on('pageerror')` collectors (ignoring expected browser warnings if any, failing on uncaught page errors or unexpected `403`/`500` API responses during normal Owner flows).
    2. Register & verify Owner A via Mailpit, create Company A, land on `/dashboard`:
       - Assert `"Phase 3"` / `"Scheduled in Phase 3"` text is absent.
       - Assert initial empty dashboard KPIs render (`0` products, `0` deliveries, `—` completion rate) cleanly without errors.
    3. Execute the full MVP flow from `.gsd/SPEC.md`:
       - Create Category, then Product with **2 variants** (Default V1 + V2), switch default variant to V2 (verifying multi-variant default invariant in UI).
       - Create Warehouse and record stock adjustment (`onHand = 10` on V2).
       - Create Customer, create Sales Order (`qty = 4` of V2), and Confirm (`CONFIRMED`).
       - Create Driver and Vehicle in `/routepulse/fleet`.
       - From Sales Order detail, create Delivery (`qty = 4`), assign Driver & Vehicle (`ASSIGNED`), Start (`IN_TRANSIT`), Complete with POD (`receivedBy`, `deliveredAt` -> `DELIVERED`).
       - Poll/refresh Sales Order detail until `pg-boss` outbox sync updates Sales Order badge to `DELIVERED`.
    4. Navigate back to `/dashboard`:
       - Assert BusinessFlow KPIs reflect real data (Active Products `1`, Inventory Value matches exact remaining stock × cost, Delivered sales orders `1`).
       - Assert RoutePulse KPIs reflect real data (Total Deliveries `1`, Completion Rate `100%`, Action-needed queue empty).
    5. Verify light/dark theme toggle works and `/dashboard` renders without horizontal overflow on mobile viewport (`390x844`).
    6. Open a second isolated browser context, register Owner B / Company B:
       - Assert Company B `/dashboard` displays strictly `0` products and `0` deliveries (zero leak from Company A).
       - Verify direct API call from Company B to Company A's delivery ID returns `404`, and spoofing `X-Company-Id` with Company A's ID returns `403`.

    AVOID: Duplicating brittle arbitrary `waitForTimeout` sleeps — use Playwright `expect(...).toBeVisible()` / `expect.poll(...)` for outbox synchronization.
    AVOID: Relying on hardcoded emails/SKUs — include `Date.now()` runId suffix matching Phase 1-3 specs.
  </action>
  <verify>
    pnpm test:e2e -- tests/e2e/phase4/mvp-smoke.spec.ts
  </verify>
  <done>
    Playwright Phase 4 MVP smoke suite passes end-to-end with zero unexpected console, page, `403`, or `500` errors.
  </done>
</task>

<task type="auto">
  <name>Synchronize API.md, SETUP.md, and README.md</name>
  <files>
    docs/02-architecture/API.md
    docs/04-development/SETUP.md
    README.md
  </files>
  <action>
    Update repository documentation to match the implemented Phase 4 code and fix existing doc drift.

    Steps:
    1. In `docs/02-architecture/API.md`:
       - Add `GET /api/v1/businessflow/dashboard` (under §5, permission `reports.businessflow.view`, query params `lowStockThreshold` default `10` / `0..10000`, `recentLimit` default `5` / `1..10`, note exact `NUMERIC(18,2)` aggregate strings and active stocked low-stock definition).
       - Add `GET /api/v1/routepulse/dashboard` (under §6, permission `routepulse.report.view`, query param `recentLimit`, note nullable `completionRatePercent`).
       - Note baseline HTTP security headers, disabled `X-Powered-By`, graceful shutdown hooks, and `SWAGGER_ENABLED` production toggle (`false` by default in `NODE_ENV=production`).
    2. In `docs/04-development/SETUP.md`:
       - Document optional `SWAGGER_ENABLED` env var and production hardening requirements (`NODE_ENV=production` forbids wildcard `CORS_ORIGIN=*`).
       - Add the full MVP release verification commands in both **PowerShell** (one command per line, NO `&&`) and **Bash** forms.
    3. In `README.md`:
       - Fix the duplicated closing code fence and duplicated `## Quick Links` section (currently lines 48–70).
       - Update the Repository Structure tree to include `apps/` (`api`, `web`), `packages/` (`shared`, `ui`), and `tests/e2e/`.
  </action>
  <verify>
    Select-String -Path "docs/02-architecture/API.md" -Pattern "/businessflow/dashboard","/routepulse/dashboard","SWAGGER_ENABLED"
    Select-String -Path "docs/04-development/SETUP.md" -Pattern "SWAGGER_ENABLED","CORS_ORIGIN"
    Select-String -Path "README.md" -Pattern "^## Quick Links"
  </verify>
  <done>
    `API.md` lists both dashboard endpoints and `SWAGGER_ENABLED`, `SETUP.md` documents prod hardening and verification commands, and `README.md` contains exactly one `## Quick Links` heading with `apps/`, `packages/`, and `tests/` in the tree.
  </done>
</task>

<task type="auto">
  <name>Run full workspace release verification gate (PowerShell-safe single commands)</name>
  <files>
    docs/04-development/SETUP.md
  </files>
  <action>
    Execute every workspace verification check sequentially as separate commands (NO `&&` or `||` chaining per `PROJECT_RULES.md`), confirming Phase 3 preconditions first (`docker compose up -d`, `pnpm db:migrate:test`).

    Commands (one per invocation):
    1. `pnpm -r typecheck`
    2. `pnpm -r lint`
    3. `pnpm --filter @workspace/shared build`
    4. `pnpm --filter @workspace/shared test`
    5. `pnpm --filter @workspace/ui test`
    6. `pnpm --filter @workspace/web test`
    7. `pnpm --filter @workspace/api test`
    8. `pnpm -r build`
    9. `pnpm test:e2e`

    If any step fails, fix the root cause (keeping fixes minimal and documented), re-run the affected suite, and capture exact pass counts before marking Phase 4 ready for `/verify 4`.
  </action>
  <verify>
    pnpm -r typecheck
    pnpm -r lint
    pnpm -r test
    pnpm -r build
    pnpm test:e2e
  </verify>
  <done>
    All 4 workspace packages pass typecheck, lint, unit/integration/security tests, and production build, and all Playwright E2E suites (Phase 1, 2, 3, and 4) pass cleanly.
  </done>
</task>

## Must-Haves
- [ ] `tests/e2e/phase4/mvp-smoke.spec.ts` passes all `.gsd/SPEC.md` success criteria end-to-end
- [ ] `API.md`, `SETUP.md`, and `README.md` are synchronized and free of duplicated sections
- [ ] Full `typecheck`, `lint`, `test`, `build`, and `test:e2e` gate results captured empirically

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Ready for `/verify 4` and MVP v1.0 release commit
