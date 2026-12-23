---
phase: 3
plan: 12
wave: 8
gap_closure: true
depends_on:
  - 3.11
files_modified:
  - apps/api/src/modules/routepulse/deliveries/deliveries.service.ts
  - apps/api/src/test/security/routepulse-isolation.spec.ts
  - apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx
  - apps/web/src/test/routepulse-pages.test.tsx
autonomous: true

must_haves:
  truths:
    - "Accountant and Warehouse Staff (holding routepulse.delivery.view without routepulse.delivery.update_status or routepulse.delivery.assign) can list and read company deliveries while remaining blocked (403) from mutation endpoints"
    - "Driver role (holding routepulse.delivery.view + routepulse.delivery.update_status without routepulse.delivery.assign) remains strictly restricted to their own assigned deliveries"
    - "ReturnDeliveryDialog only queries GET /api/v1/businessflow/warehouses when the actor holds inventory.warehouse.view, preventing spurious 403 requests for Delivery Manager"
    - "Live API integration/RLS/security/concurrency suites (pnpm --filter @workspace/api test) and Playwright Phase 3 E2E (tests/e2e/phase3/routepulse.spec.ts) pass outside the sandbox against live Docker Compose (PG16, MinIO, Mailpit)"
  artifacts:
    - "apps/api/src/modules/routepulse/deliveries/deliveries.service.ts"
    - "apps/api/src/test/security/routepulse-isolation.spec.ts"
    - "apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx"
    - "apps/web/src/test/routepulse-pages.test.tsx"
---

# Plan 3.12: Gap Closure — Delivery Viewer RBAC, Return Dialog Permission Guard & Live Verification Gates

## Objective
Fix the `isRestrictedToOwnDriver()` over-restriction defect in `DeliveriesService` that locks out `Accountant` and `Warehouse Staff` from viewing company deliveries, permission-gate the warehouse list fetch in `ReturnDeliveryDialog` to avoid spurious `403` calls for `Delivery Manager`, add regression tests for both fixes, and execute the live API and Playwright E2E verification gates outside the sandbox.

## Context
Load these files for context:
- `.gsd/phases/3/VERIFICATION.md`
- `packages/shared/src/rbac/system-roles.ts`
- `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts`
- `apps/api/src/test/security/routepulse-isolation.spec.ts`
- `apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx`
- `apps/web/src/test/routepulse-pages.test.tsx`

## Tasks

<task type="auto">
  <name>Fix isRestrictedToOwnDriver RBAC guard and add regression tests</name>
  <files>
    apps/api/src/modules/routepulse/deliveries/deliveries.service.ts
    apps/api/src/test/security/routepulse-isolation.spec.ts
  </files>
  <action>
    1. In `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts` (line 77), update `isRestrictedToOwnDriver(actorPermissions)` from:
       `return !actorPermissions.includes('routepulse.delivery.assign');`
       to:
       `return actorPermissions.includes('routepulse.delivery.update_status') && !actorPermissions.includes('routepulse.delivery.assign');`
       Rationale:
       - `driver` holds `routepulse.delivery.view` + `routepulse.delivery.update_status` (no `assign`) -> stays strictly restricted to own assigned deliveries on `list`, `getById`, `start`, `complete`, `fail`, `presignAttachment`, and `attachEvidence`.
       - `accountant` and `warehouse_staff` (and custom read-only viewer roles) hold `routepulse.delivery.view` without `update_status` or `assign` -> can read company deliveries while `@RequirePermissions` continues to return `403` on every mutating endpoint.
       - `owner`, `admin`, `manager`, and `delivery_manager` hold `routepulse.delivery.assign` -> unrestricted company-wide access.
    2. In `apps/api/src/test/security/routepulse-isolation.spec.ts`, add assertions confirming:
       - A user with the `warehouse_staff` role can `GET /api/v1/routepulse/deliveries` and `GET /api/v1/routepulse/deliveries/:id` for Company A deliveries (`200`) and gets `403` on `start`/`complete`/`fail`/`assign`/`cancel`/`return`/`create`.
       - A user with the `accountant` role can `GET /api/v1/routepulse/deliveries` and `GET /api/v1/routepulse/deliveries/:id` (`200`) and gets `403` on mutating endpoints.
       - Existing `driver` isolation assertions remain intact and passing.
    AVOID: Weakening any `driver` ownership check or allowing any role without `routepulse.delivery.view` to read deliveries.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>
    `isRestrictedToOwnDriver` only restricts delivery-executor roles without `assign`; `warehouse_staff` and `accountant` regression tests compile and pass against live PG.
  </done>
</task>

<task type="auto">
  <name>Permission-gate listWarehouses in ReturnDeliveryDialog and add RTL test</name>
  <files>
    apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx
    apps/web/src/test/routepulse-pages.test.tsx
  </files>
  <action>
    1. In `ReturnDeliveryDialog` (`apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx`, lines 694 and 711-715):
       - Destructure `permissions` from `useAuth()`.
       - Compute `const canViewWarehouses = permissions.includes('inventory.warehouse.view');`
       - Gate `warehousesQuery` with `enabled: Boolean(open && activeCompanyId && canViewWarehouses)`.
       - Keep the existing fallback option for `delivery.warehouseId` / `delivery.warehouseName` so `Delivery Manager` can still return stock to the sales order's fulfilling warehouse with zero `403` network requests.
    2. In `apps/web/src/test/routepulse-pages.test.tsx`, add a test asserting that opening `ReturnDeliveryDialog` without `inventory.warehouse.view` does NOT call `/businessflow/warehouses` and still displays the SO warehouse default option.
    AVOID: Blocking `Delivery Manager` from opening or submitting `ReturnDeliveryDialog` when they lack `inventory.warehouse.view`.
  </action>
  <verify>
    pnpm --filter @workspace/web test
  </verify>
  <done>
    All `@workspace/web` RTL tests pass, including the new `ReturnDeliveryDialog` permission-gate test.
  </done>
</task>

<task type="auto">
  <name>Run blocked live API, RLS, concurrency, and Playwright E2E gates outside sandbox</name>
  <files>
    .gsd/phases/3/VERIFICATION.md
  </files>
  <action>
    Execute outside the sandbox (with Docker Compose PostgreSQL 16, MinIO, and Mailpit running):
    1. `pnpm db:migrate:test`
    2. `pnpm --filter @workspace/api test`
    3. `pnpm typecheck`
    4. `pnpm lint`
    5. `pnpm build`
    6. `pnpm exec playwright test tests/e2e/phase3/routepulse.spec.ts`
    7. Optionally verify a live browser presigned PUT upload to MinIO succeeds without CORS errors and downloads back with the signed GET URL.
    8. Re-run `/verify 3` to record passing empirical outputs for all 12 must-haves.
  </action>
  <verify>
    pnpm --filter @workspace/api test
  </verify>
  <done>
    Migrations, API test suite (including `routepulse-rls.spec.ts`, `routepulse-fleet.spec.ts`, `routepulse-deliveries.spec.ts`, `routepulse-isolation.spec.ts`), Playwright Phase 3 E2E, typecheck, lint, and full build all exit 0 with real captured outputs.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `accountant` and `warehouse_staff` can list and view company deliveries (`200`) and remain blocked (`403`) on mutations
- [ ] `driver` remains restricted strictly to own assigned deliveries
- [ ] `ReturnDeliveryDialog` never fires `/businessflow/warehouses` without `inventory.warehouse.view`
- [ ] Live `@workspace/api test` and `tests/e2e/phase3/routepulse.spec.ts` pass cleanly outside sandbox

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in existing Phase 1/2/3 tests
