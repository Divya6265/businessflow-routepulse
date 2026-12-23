---
phase: 3
plan: 8
completed_at: 2026-12-22T22:47:00+05:30
status: blocked
---

# Summary: Plan 3.8 — Web RoutePulse API Client, Navigation & Sales Order Integration

## Results
- 2/2 tasks audited and complete in working tree (all 4 files already created/updated by the prior subagent and verified line-by-line against `8-PLAN.md`, backend controllers/services, and `@workspace/shared` schemas; no additional edits were needed).
- `core-shell.test.tsx` (5/5), `businessflow-pages.test.tsx` (5/5), and `eslint src` (0 errors/warnings) all pass.
- **Blocked on environment for final typecheck exit 0 & commit:**
  1. `pnpm --filter @workspace/web typecheck` exited 1 with **65** `error TS2307: Cannot find module 'next...'` errors (and **0** non-`next` errors) because `apps/web/node_modules/next` is a broken junction whose target `node_modules/.pnpm/next@15.5.29_@babel+core@7._64d8aa6b047986c1bbdee7b6404d806d/node_modules/next` is missing from `node_modules/.pnpm/` (only `@next+env@15.5.29` and `@next+swc-win32-x64-msvc@15.5.29` exist).
  2. Sandbox blocks `.git/index.lock` with Permission denied; no commits were attempted.

## Tasks Audited / Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create typed `routepulse-api.ts` client | uncommitted (sandbox blocks `.git/index.lock`) | ⚠️ Code complete; `tsc` blocked by missing `next@15.5.29` (0 errors in `routepulse-api.ts`) |
| 2 | Enable RoutePulse navigation, update `core-shell.test.tsx`, and wire Sales Order detail page | uncommitted (sandbox blocks `.git/index.lock`) | ⚠️ Code complete; tests & lint pass; `tsc` blocked by missing `next@15.5.29` (0 non-`next` errors) |

## Audit Details
- **`apps/web/src/lib/routepulse-api.ts`**:
  - Mirrors `businessflow-api.ts` using `apiRequest`, `apiRequestPaginated`, `toQueryString`, `PaginatedResult<T>`, and `@workspace/shared` types.
  - Drivers: `listDrivers`, `getDriver`, `createDriver`, `updateDriver`, `deactivateDriver` match `DriversController` (`/routepulse/drivers`) and `DriversService` return types (`{ deleted: true }` assignable to `{ deleted: boolean }`).
  - Vehicles: `listVehicles`, `getVehicle`, `createVehicle`, `updateVehicle`, `deactivateVehicle` match `VehiclesController` (`/routepulse/vehicles`) and `VehiclesService` return types.
  - Deliveries: `listDeliveries`, `getDelivery`, `createDelivery(payload, idempotencyKey?)`, `updateDelivery`, `assignDelivery`, `startDelivery`, `completeDelivery`, `failDelivery`, `returnDelivery(id, input?)`, `cancelDelivery` match `DeliveriesController` (`/routepulse/deliveries`) and `DeliveriesService`.
  - Attachments: `presignDeliveryAttachment` (`POST /routepulse/deliveries/:id/attachments/presign`), `attachDeliveryEvidence` (`POST /routepulse/deliveries/:id/proof-of-delivery`), and `uploadFileToPresignedUrl(uploadUrl, file)` (`fetch(..., { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })`) match backend contracts and throw on non-OK responses.
- **`apps/web/src/modules/core/navigation.ts`**:
  - `routepulse` group set to `collapsible: true, defaultOpen: true`.
  - Removed `disabled: true` and `badge: 'Phase 3'` from `Drivers & Vehicles` (`/routepulse/fleet`, `requiredPermissions: ['routepulse.driver.view', 'routepulse.vehicle.view']`) and `Deliveries` (`/routepulse/deliveries`, `requiredPermissions: 'routepulse.delivery.view'`).
  - Added breadcrumbs for `/routepulse/fleet`, `/routepulse/deliveries`, and `/routepulse/deliveries/*` (`Delivery Details`).
- **`apps/web/src/test/core-shell.test.tsx`**:
  - Verifies Driver sees `Deliveries` without `Phase 3` or `Drivers & Vehicles`; Sales Staff sees neither RoutePulse link; RoutePulse manager sees both enabled links and toggles collapsible `RoutePulse` (`aria-expanded`); breadcrumbs match for all 3 RoutePulse routes.
- **`apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx`**:
  - Queries linked deliveries via `listDeliveries({ salesOrderId: soId, limit: 50 })` gated by `activeCompanyId && soId && canViewDeliveries`.
  - Renders full-width `Fulfillment & Deliveries` table with `deliveryNumber` link, `deliveryDate`, `<StatusBadge status={d.status} />` (`PENDING`/`ASSIGNED`/`IN_TRANSIT`/`DELIVERED` etc. supported by `@workspace/ui`), and `View` button linking to `/routepulse/deliveries/${d.id}`.
  - Shows `Create Delivery` button linking to `/routepulse/deliveries?salesOrderId=${order.id}` only for `CONFIRMED`, `PROCESSING`, or `PARTIALLY_DELIVERED` orders when the user has `routepulse.delivery.create`.

## Deviations Applied
- None to code. Existing 4 files required zero edits.
- Environment constraint: did not run `git commit` because `.git/index.lock` is denied by sandbox.
- Environment constraint: did not run `pnpm install` to repair missing `node_modules/.pnpm/next@15.5.29_...` because sandbox emits `EPERM` reading `C:\Users\dell\.npmrc` and modifying `node_modules` without store/network access risks breaking workspace installs.

## Files Modified (Uncommitted) & Suggested Commit Messages
1. **Task 1** — `apps/web/src/lib/routepulse-api.ts` (new file)
   - Suggested commit: `feat(phase-3): add typed routepulse-api client`
2. **Task 2** — `apps/web/src/modules/core/navigation.ts`, `apps/web/src/test/core-shell.test.tsx`, `apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx`
   - Suggested commit: `feat(phase-3): enable RoutePulse nav and link deliveries on sales order page`

## Verification
- `pnpm --filter @workspace/web typecheck` — ❌ Exit 1: **65** `error TS2307` errors, ALL `Cannot find module 'next...'` (`.next-e2e/types`, `.next/types`, `next.config.ts`, `next/link`, `next/navigation`, `next/font/google`). **0** non-`next` errors (0 errors in `routepulse-api.ts`, `navigation.ts`, `core-shell.test.tsx`, and 0 non-`next` errors in `sales-orders/[id]/page.tsx`).
- `pnpm --filter @workspace/web test src/test/core-shell.test.tsx` — ✅ Exit 0: `Test Files 1 passed (1), Tests 5 passed (5)` (7.74s).
- `pnpm --filter @workspace/web test src/test/businessflow-pages.test.tsx` — ✅ Exit 0: `Test Files 1 passed (1), Tests 5 passed (5)` (8.24s) (regression check since `SalesOrderDetailPage` is rendered there).
- `pnpm --filter @workspace/web lint` — ✅ Exit 0: zero errors or warnings.

## Deferred / Follow-up (Outside Sandbox)
1. Restore `next@15.5.29` in `node_modules/.pnpm/` (e.g., `pnpm install` outside the sandbox where `.npmrc`/pnpm store is readable), then re-run `pnpm --filter @workspace/web typecheck` to confirm exit 0.
2. Commit the 4 files above using the suggested commit messages (keeping Tasks 1 and 2 separate or per orchestrator preference).
