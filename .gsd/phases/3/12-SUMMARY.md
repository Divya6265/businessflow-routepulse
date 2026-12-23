---
phase: 3
plan: 12
completed_at: 2026-12-23T17:13:30Z
status: partial_sandbox_blocked
tasks_completed: 2/3
---

# Summary: Plan 3.12 — Delivery Viewer RBAC, Return Dialog Permission Guard & Live Verification Gates

## Results
- **2/3 tasks completed and sandbox-verified** (Tasks 1 & 2 code fixes and regression tests).
- **1/3 task blocked inside sandbox** (Task 3: live Docker Compose / PG16 / MinIO / Mailpit verification gates and `@workspace/api` Vitest execution).
- **Commits:** Not created — sandbox blocks `.git/index.lock` with `Permission denied`. Modified files and suggested commit messages are recorded below.

## Tasks Completed

| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Fix `isRestrictedToOwnDriver` RBAC guard and add `warehouse_staff` / `accountant` regression tests | uncommitted (sandbox `.git/index.lock`) | ✅ Code complete & typechecked/linted/built (live PG test pending Task 3) |
| 2 | Permission-gate `listWarehouses` in `ReturnDeliveryDialog` and add RTL test | uncommitted (sandbox `.git/index.lock`) | ✅ Complete & verified (`23/23` web tests) |
| 3 | Run live `db:migrate:test`, `@workspace/api test`, full build, and Playwright Phase 3 E2E outside sandbox | N/A | ⚠️ Blocked inside sandbox (`ERR_SWC_NATIVE_CACHE` + no live PG16/MinIO/Mailpit) |

## Code Changes

### Task 1 — Delivery Viewer RBAC Fix
- [deliveries.service.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/modules/routepulse/deliveries/deliveries.service.ts): Updated `isRestrictedToOwnDriver(actorPermissions)` (lines 77–82) to:
  ```ts
  return (
    actorPermissions.includes('routepulse.delivery.update_status') &&
    !actorPermissions.includes('routepulse.delivery.assign')
  );
  ```
  - `driver` (`view` + `update_status`, no `assign`) remains strictly restricted to own assigned deliveries.
  - `accountant` and `warehouse_staff` (and read-only viewer roles with `view` only) can now list and read company deliveries while `@RequirePermissions` continues returning `403 PERMISSION_DENIED` on mutating endpoints.
  - `owner`, `admin`, `manager`, and `delivery_manager` (`assign`) remain unrestricted company-wide.
- [routepulse-isolation.spec.ts](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/api/src/test/security/routepulse-isolation.spec.ts): Added regression test `allows warehouse_staff and accountant roles to view company deliveries while blocking all mutations` covering `GET /api/v1/routepulse/deliveries`, `GET /api/v1/routepulse/deliveries/:id` (`200`, asserting both unassigned and assigned deliveries are visible), and `403 PERMISSION_DENIED` on `POST /`, `PATCH /:id`, `POST /:id/assign`, `POST /:id/start`, `POST /:id/complete`, `POST /:id/fail`, `POST /:id/return`, `POST /:id/cancel`, `POST /:id/attachments/presign`, and `POST /:id/proof-of-delivery`. Existing `driver` isolation assertions were left intact.

### Task 2 — ReturnDeliveryDialog Permission Guard
- [delivery-action-dialogs.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx): Destructured `permissions` from `useAuth()` in `ReturnDeliveryDialog`, added `const canViewWarehouses = permissions.includes('inventory.warehouse.view')`, and updated `warehousesQuery` `enabled` to `Boolean(open && activeCompanyId && canViewWarehouses)`. Preserved the fallback option `${delivery.warehouseName} — SO Warehouse` (`delivery.warehouseId`) so `Delivery Manager` can submit returns with zero `403` requests.
- [routepulse-pages.test.tsx](file:///c:/Users/dell/Desktop/Learning/saas%20project/apps/web/src/test/routepulse-pages.test.tsx): Added RTL test `skips fetching /businessflow/warehouses in ReturnDeliveryDialog without inventory.warehouse.view and keeps SO warehouse default` asserting opening the dialog as a role with `routepulse.delivery.view` + `routepulse.delivery.assign` (without `inventory.warehouse.view`) makes `0` calls to `/businessflow/warehouses`, renders no fallback warning banner, and keeps `Main Warehouse — SO Warehouse` (`wh-1`) selected in the `Return warehouse` combobox.

### Task 3 — Live Verification Gates (Not Executed in Sandbox)
- Did **not** modify `.gsd/phases/3/VERIFICATION.md` so no unverified live pass is fabricated.
- Host execution required (with Docker Compose PostgreSQL 16, MinIO, and Mailpit running):
  1. `pnpm db:migrate:test`
  2. `pnpm --filter @workspace/api test`
  3. `pnpm typecheck`
  4. `pnpm lint`
  5. `pnpm build`
  6. `pnpm exec playwright test tests/e2e/phase3/routepulse.spec.ts`
  7. Manual browser verification of presigned PUT upload to MinIO (CORS + GET download)
  8. Re-run `/verify 3` to update `.gsd/phases/3/VERIFICATION.md`

## Deviations Applied
- `[Rule 1 - Test Query]` First run of the new RTL test in `routepulse-pages.test.tsx` failed with `Found multiple elements with the text: Main Warehouse — SO Warehouse` because Radix `Select` renders both a visible `<span>` in the combobox trigger and a hidden `<option>` shim. Updated assertions to `getByRole('combobox', { name: /return warehouse/i })` with `toHaveTextContent('Main Warehouse — SO Warehouse')` and `getByRole('option', { name: 'Main Warehouse — SO Warehouse', hidden: true })` with `toHaveAttribute('value', 'wh-1')`, then re-ran `pnpm --filter @workspace/web test` (`23/23` passed).

## Verification Results

| Command | Exit | Result |
|---------|-----:|--------|
| `pnpm --filter @workspace/api typecheck` | `0` | `tsc --noEmit` passed (clean) |
| `pnpm --filter @workspace/api lint` | `0` | `eslint src` passed (clean) |
| `pnpm --filter @workspace/api build` | `0` | `nest build` passed (clean) |
| `pnpm --filter @workspace/web typecheck` | `0` | `tsc --noEmit` passed (clean) |
| `pnpm --filter @workspace/web lint` | `0` | `eslint src` passed (clean) |
| `pnpm --filter @workspace/web test` (1st run) | `1` | `22/23` passed — duplicate text match on Radix Select trigger + hidden `<option>` (fixed above) |
| `pnpm --filter @workspace/web test` (2nd run) | `0` | `Test Files 4 passed (4)`, `Tests 23 passed (23)` (`routepulse-pages.test.tsx`: 8/8) |
| `pnpm --filter @workspace/api test` | `1` | **Blocked in sandbox** — `ERR_SWC_NATIVE_CACHE`: `Access is denied. (os error 5)` on `C:\Users\dell\AppData\Local\swc\...`, `C:\Users\dell\.swc-cache`, and `C:\ProgramData\swc-native-...` (cannot load `vitest.config.ts`; plus no live PostgreSQL) |
| `pnpm db:migrate:test` / `tests/e2e/phase3/routepulse.spec.ts` | N/A | **Not executed** — requires Docker Compose (PG16, MinIO, Mailpit) + live API/Web servers outside sandbox |

Note: `pnpm` emitted a non-fatal sandbox warning on each invocation: `WARN Issue while reading "C:\Users\dell\.npmrc". EPERM: operation not permitted`.

## Modified Files & Suggested Commits

### Files Modified by Plan 3.12
- `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts`
- `apps/api/src/test/security/routepulse-isolation.spec.ts`
- `apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx`
- `apps/web/src/test/routepulse-pages.test.tsx`
- `.gsd/phases/3/12-SUMMARY.md` (new)

### Pre-existing Untouched Changes Observed in `git status -s`
- `apps/web/next-env.d.ts` (`M`)
- `.gsd/phases/3/12-PLAN.md` (`??`)
- `.gsd/phases/3/VERIFICATION.md` (`??`)

### Suggested Commit Messages (Run Outside Sandbox)
1. Task 1: `fix(phase-3): scope isRestrictedToOwnDriver to delivery executors and add viewer RBAC tests`
   - Files: `apps/api/src/modules/routepulse/deliveries/deliveries.service.ts`, `apps/api/src/test/security/routepulse-isolation.spec.ts`
2. Task 2: `fix(phase-3): permission-gate ReturnDeliveryDialog warehouse fetch and add RTL test`
   - Files: `apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx`, `apps/web/src/test/routepulse-pages.test.tsx`
3. Docs/Summary (or combined single commit): `docs(phase-3): record Plan 3.12 gap closure summary`
   - Files: `.gsd/phases/3/12-SUMMARY.md`

*(Or single combined commit if preferred after host Task 3 verification: `fix(phase-3): close delivery viewer RBAC and return dialog permission guard gaps`)*

## Deferred / Remaining Actions
- Execute Task 3 live gates outside the sandbox (PG16 migrations, `pnpm --filter @workspace/api test`, `pnpm exec playwright test tests/e2e/phase3/routepulse.spec.ts`, and manual MinIO browser CORS/PUT upload check), then re-run `/verify 3`.
- Commit the modified files outside the sandbox where `.git/index.lock` is writable.
