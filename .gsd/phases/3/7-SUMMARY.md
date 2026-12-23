---
phase: 3
plan: 7
completed_at: 2026-12-22T22:36:00+05:30
duration_minutes: 6
---

# Summary: Plan 3.7 — RoutePulse Integration, Outbox Sync, Concurrency & Security Tests

## Results
- 2 tasks completed
- All verifications passed (`routepulse-deliveries.spec.ts`: 7/7, `routepulse-isolation.spec.ts`: 3/3, `typecheck`: exit 0, `eslint`: exit 0)
- Zero bugs discovered in RoutePulse or BusinessFlow services — no production files were modified

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create RoutePulse lifecycle, allocation, and outbox sync integration tests (`apps/api/src/test/integration/routepulse-deliveries.spec.ts`) | uncommitted (sandbox blocks `.git/index.lock`) | ✅ |
| 2 | Create cross-company isolation, driver RBAC, and concurrency security tests (`apps/api/src/test/security/routepulse-isolation.spec.ts`) | uncommitted (sandbox blocks `.git/index.lock`) | ✅ |

## Deviations Applied
None — executed as planned.

Notes:
- `POST /api/v1/routepulse/deliveries/:id/attachments/presign` returns `objectKey` in the JSON payload (per `PresignedUploadResponseSchema` in `@workspace/shared`) and persists `storage_key` (`storageKey`) in the `files` table. The integration test asserts both equal `companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}`.
- Sandbox blocks `.git/index.lock` with permission denied, so `git commit` was not executed per orchestrator instruction.

## Files Changed
- `apps/api/src/test/integration/routepulse-deliveries.spec.ts` - Created 7 Supertest integration tests against live PostgreSQL (`app_runtime`) covering:
  1. Multi-delivery partial allocation from a `CONFIRMED` sales order and over-allocation rejection (`422 VALIDATION_ERROR`).
  2. `Idempotency-Key` replay without duplicate `deliveries` rows and `409 DUPLICATE_IDEMPOTENCY_KEY` on payload mismatch.
  3. Full `assign -> start -> complete` lifecycle, `onHand`/`reserved` decrement with `SALE` stock movement (`referenceType='DELIVERY'`), required `deliveredAt` + `receivedBy` validation (`422`), `proof_of_delivery` persistence, and driver availability reset.
  4. `OutboxWorker.dispatchPendingEvents()` + `SalesFulfillmentService.applyDeliveryStatusEvent()` transitioning Sales Order `CONFIRMED -> PROCESSING -> PARTIALLY_DELIVERED -> DELIVERED`, plus idempotent replay via `processed_events` and single `sales_order.status_synced` audit record.
  5. Failed delivery (`fail`) validation & no auto-restock, followed by explicit `return` recording `SALE_RETURN` (`referenceType='DELIVERY_RETURN'`) and restoring `onHand`.
  6. Reschedule flow (`start -> fail -> assign -> start -> complete`) asserting `dispatchedAt` prevents double stock deduction (still 1 `SALE` movement, `onHand` unchanged on restart).
  7. Presigned POD upload URL returning tenant-scoped `objectKey`/`storageKey` (`companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}`), attaching evidence via `POST /proof-of-delivery`, and rejecting disallowed MIME types (`text/html`) and oversized files (`MAX_POD_FILE_BYTES + 1`).
- `apps/api/src/test/security/routepulse-isolation.spec.ts` - Created 3 Supertest security tests against live PostgreSQL (`app_runtime`) covering:
  1. Cross-company isolation: `X-Company-Id` spoofing (`403 TENANT_ACCESS_DENIED`), Company A blocked from GET/PATCH/DELETE on Company B drivers/vehicles (`404`), Company A blocked from GET/PATCH/assign/start/complete/fail/return/cancel/presign/proof-of-delivery on Company B deliveries (`404`), and cross-tenant FK rejections (Company B sales order `404`, Company B SO item `422`, Company B driver/vehicle on assign `404`, Company B file on attach `404`).
  2. Driver role RBAC: driver list returns only their assigned delivery; accessing/starting/completing/failing/presigning another driver's delivery returns `403`/`404`; calling manager endpoints (`POST /deliveries`, `PATCH /deliveries/:id`, `POST /deliveries/:id/assign`, `POST /deliveries/:id/cancel`, `POST /deliveries/:id/return`, `POST/GET /drivers`, `POST/GET /vehicles`) returns `403 PERMISSION_DENIED`; driver can view/start/presign/complete their own assigned delivery.
  3. Concurrent `IN_TRANSIT` assignment races: `Promise.all([start(d1), start(d2)])` for both shared driver (distinct vehicles) and shared vehicle (distinct drivers) asserts sorted statuses `[200, 409]`, loser `error.code === 'CONFLICTING_ASSIGNMENT'`, and exactly 1 `IN_TRANSIT` row in `delivery_assignments`.

## Verification
- `pnpm --filter @workspace/api test src/test/integration/routepulse-deliveries.spec.ts` (outside sandbox for SWC native cache & PostgreSQL):
  - `Test Files  1 passed (1)`
  - `Tests  7 passed (7)`
  - `Duration  15.70s (tests 10.11s)`
- `pnpm --filter @workspace/api test src/test/security/routepulse-isolation.spec.ts` (outside sandbox for SWC native cache & PostgreSQL):
  - `Test Files  1 passed (1)`
  - `Tests  3 passed (3)`
  - `Duration  18.01s (tests 10.10s)`
- `pnpm --filter @workspace/api typecheck` (in sandbox): exit code 0
- `pnpm --filter @workspace/api exec eslint src/test/integration/routepulse-deliveries.spec.ts src/test/security/routepulse-isolation.spec.ts` (in sandbox): exit code 0

## Suggested Commit Messages
When committing outside the sandbox:
- Task 1: `test(phase-3): add RoutePulse delivery lifecycle and outbox sync integration tests` (`apps/api/src/test/integration/routepulse-deliveries.spec.ts`)
- Task 2: `test(phase-3): add RoutePulse isolation, driver RBAC, and concurrency security tests` (`apps/api/src/test/security/routepulse-isolation.spec.ts`)
- Or single combined commit: `test(phase-3): add RoutePulse integration, isolation, RBAC, and concurrency tests` (including `.gsd/phases/3/7-SUMMARY.md`)

## Deferred
- Pre-existing `pg` `DeprecationWarning: Calling client.query() when the client is already executing a query is deprecated and will be removed in pg@9.0.` logged during test runs (likely from concurrent queries inside a single transaction client via `Promise.all` or test harness; out of scope for Plan 3.7).
- Note: `typecheck` via `BypassSandbox: true` timed out waiting for permission prompt; re-ran successfully inside the sandbox with exit code 0.
