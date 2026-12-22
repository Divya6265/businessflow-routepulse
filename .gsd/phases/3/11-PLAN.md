---
phase: 3
plan: 11
wave: 7
depends_on:
  - 3.9
  - 3.10
files_modified:
  - apps/web/src/test/routepulse-pages.test.tsx
  - tests/e2e/phase3/routepulse.spec.ts
  - docs/02-architecture/API.md
  - docs/04-development/SETUP.md
autonomous: true

must_haves:
  truths:
    - "RTL tests verify Fleet page RBAC tab guard and Deliveries status-gated actions"
    - "Playwright E2E test passes the full MVP journey: Register -> Create Company -> Product -> Warehouse & Stock -> Customer & SO Confirm -> Driver & Vehicle -> Delivery Create -> Assign -> Start -> Complete with POD -> Sales Order shows DELIVERED"
    - "API.md documents the implemented RoutePulse endpoints including /return and /attachments/presign"
    - "Full workspace CI gate passes: typecheck, lint, shared/ui/web/api tests, and build"
  artifacts:
    - "apps/web/src/test/routepulse-pages.test.tsx"
    - "tests/e2e/phase3/routepulse.spec.ts"
---

# Plan 3.11: RoutePulse RTL Tests, Playwright E2E, Docs Sync & Full CI Gate

<objective>
Add frontend RTL tests for RoutePulse pages, build the Playwright Phase 3 end-to-end journey test (Sales Order → Delivery → POD → Outbox Sync → `DELIVERED`), synchronize `API.md`/`SETUP.md`, and run the full workspace verification gate.

Purpose: Empirically verify the entire MVP vertical slice from browser UI through NestJS API, PostgreSQL RLS, `pg-boss` outbox, and back.
Output: Passing RTL tests, passing Playwright Phase 3 E2E suite, updated docs, and green CI checks.
</objective>

<context>
Load for context:
- apps/web/src/test/businessflow-pages.test.tsx
- tests/e2e/phase2/businessflow.spec.ts
- docs/02-architecture/API.md
- docs/04-development/SETUP.md
</context>

<tasks>

<task type="auto">
  <name>Add RoutePulse RTL page tests</name>
  <files>apps/web/src/test/routepulse-pages.test.tsx</files>
  <action>
    Write Vitest + React Testing Library tests covering:
    - Fleet page defaults to Vehicles tab when user has `routepulse.vehicle.view` without `routepulse.driver.view`
    - Fleet page renders create/edit/deactivate buttons only when manage permissions are present
    - Delivery detail page renders appropriate lifecycle buttons for `PENDING`, `ASSIGNED`, `IN_TRANSIT`, and `FAILED` statuses and hides unauthorized actions.
  </action>
  <verify>pnpm --filter @workspace/web test</verify>
  <done>All `@workspace/web` RTL tests pass with zero warnings.</done>
</task>

<task type="auto">
  <name>Add Playwright Phase 3 E2E suite and sync API/SETUP docs</name>
  <files>tests/e2e/phase3/routepulse.spec.ts, docs/02-architecture/API.md, docs/04-development/SETUP.md</files>
  <action>
    1. Create `tests/e2e/phase3/routepulse.spec.ts` following `tests/e2e/phase2/businessflow.spec.ts`:
       - Register & verify user (Mailpit), create Company A.
       - Create Warehouse, Category, Product (simple), adjust stock (onHand = 10), create Customer, create & confirm Sales Order (qty = 4).
       - Navigate to `/routepulse/fleet`, create Driver and Vehicle.
       - Navigate to Sales Order detail, click "Create Delivery", allocate qty = 4, create delivery (`PENDING`).
       - Assign Driver & Vehicle (`ASSIGNED`), Start Delivery (`IN_TRANSIT`), Complete Delivery with `receivedBy` + `deliveredAt` (`DELIVERED`).
       - Navigate back to Sales Order detail (poll briefly for `pg-boss` outbox sync) and assert Sales Order status badge reflects `DELIVERED`.
       - Also verify Company B cannot access Company A's delivery ID via `/api/v1/routepulse/deliveries/:id` (`404`).
    2. Update `docs/02-architecture/API.md` RoutePulse section to document `POST /deliveries/:id/return` and `POST /deliveries/:id/attachments/presign`, plus note `Idempotency-Key` support on `POST /routepulse/deliveries`.
    3. Verify `docs/04-development/SETUP.md` lists `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `S3_FORCE_PATH_STYLE`.
  </action>
  <verify>pnpm test:e2e -- tests/e2e/phase3/routepulse.spec.ts</verify>
  <done>Playwright Phase 3 E2E passes end-to-end and docs match the implemented contract.</done>
</task>

<task type="auto">
  <name>Run full workspace CI verification gate</name>
  <files>docs/02-architecture/API.md</files>
  <action>
    Run the complete verification gate across the monorepo:
    - `pnpm -r typecheck`
    - `pnpm -r lint`
    - `pnpm -r test`
    - `pnpm -r build`
    Fix any reported issues before marking Phase 3 ready for `/verify 3`.
  </action>
  <verify>pnpm -r typecheck; pnpm -r lint; pnpm -r test; pnpm -r build</verify>
  <done>All 4 workspace packages pass typecheck, lint, test, and build cleanly.</done>
</task>

</tasks>

<verification>
- [ ] `routepulse-pages.test.tsx` passes
- [ ] `tests/e2e/phase3/routepulse.spec.ts` passes
- [ ] `pnpm -r typecheck`, `pnpm -r lint`, `pnpm -r test`, `pnpm -r build` all pass
</verification>

<success_criteria>
- Phase 3 is completely verified across unit, integration, RLS, security, concurrency, RTL, E2E, and build gates.
</success_criteria>
