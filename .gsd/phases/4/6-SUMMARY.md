---
phase: 4
plan: 6
completed_at: 2026-12-25T16:36:30Z
status: implemented_pending_host_runtime_tests
---

# Summary: Plan 4.6 — Dashboard Isolation, Multi-Company Roles & Security Audit Suites

## Results
- 2/2 tasks implemented cleanly (`files_modified` strictly adhered to).
- Static verification passed inside sandbox (`eslint` exit 0, `tsc --noEmit` exit 0).
- Live Vitest execution against PostgreSQL (`app_runtime`) and `git commit` are pending outside the sandbox (see Constraints & Host Commands below).

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Created `apps/api/src/test/security/dashboard-isolation.spec.ts` (isolation, KPI accuracy, low-stock boundaries, null completion rate, 10-role RBAC matrix, multi-company role switching, query spoofing, membership `SUSPENDED`/`REVOKED` blocking, reassigned delivery deduplication, OpenAPI doc) | Pending host commit (`.git/index.lock` blocked in sandbox) | Implemented & lint/typecheck passed |
| 2 | Created `apps/api/src/test/security/mvp-security-audit.spec.ts` (query/header/route spoofing sweep, non-owner `PUT /roles/:roleId/permissions` escalation & cross-company role assignment, last-owner guard, cross-module SO -> Delivery -> File isolation, validation & redacted error envelope contract) | Pending host commit (`.git/index.lock` blocked in sandbox) | Implemented & lint/typecheck passed |

## Deviations Applied
- **[Rule 2 - Test Reliability / Rate-Limit Safety]** `AuthController` applies `@Throttle({ default: { limit: 12, ttl: 60_000 } })` on `POST /api/v1/auth/login`. Rather than logging in 15+ times in `dashboard-isolation.spec.ts` and tripping HTTP `429 RATE_LIMITED` during host execution, the 10-role RBAC matrix test logs in once and swaps `membership_roles.role_id` across all 10 system roles between requests (exercising live `TenantContextGuard` + `PermissionsGuard` queries on every request). Total logins: `7` in `dashboard-isolation.spec.ts` and `9` in `mvp-security-audit.spec.ts` (both safely under `12/60s`).
- **[Rule 1 - Assertion Ordering Accuracy]** `DeliveriesService.start()` invokes `SalesFulfillmentService.deductReservedStockOnDispatch()` synchronously. In `dashboard-isolation.spec.ts`, Company A's BusinessFlow dashboard assertions (`onHand = 10`, `reserved = 4`, `available = 6`, `inventoryValue = '123.50'`, `lowStockThreshold = 5` vs `6`) run after Company B's full decoy seed (including Company B deliveries) and strictly before dispatching Company A's own deliveries, keeping the exact seeded KPI math intact while proving cross-tenant isolation.

## Files Changed
- `apps/api/src/test/security/dashboard-isolation.spec.ts` — Created Supertest + PostgreSQL RLS (`app_runtime`) suite verifying BusinessFlow and RoutePulse KPI isolation, exact decimal `NUMERIC` valuation (`'123.50'`), `lowStockThreshold` boundary (`5` vs `6`), `null` completion rate on Company C with only `PENDING` deliveries, full 10-role RBAC matrix + unauthenticated `401`, multi-company distinct roles (`owner` in A / `driver` in B), `?company_id=` spoofing immunity, immediate `403 TENANT_ACCESS_DENIED` on `SUSPENDED`/`REVOKED` membership with the same JWT, reassigned delivery row deduplication (`delivery_assignments` history >= 2 rows -> 1 dashboard row with latest driver/vehicle), and OpenAPI path coverage (`/api/v1/businessflow/dashboard`, `/api/v1/routepulse/dashboard`).
- `apps/api/src/test/security/mvp-security-audit.spec.ts` — Created Supertest + PostgreSQL RLS (`app_runtime`) cross-module audit suite covering `?companyId=`/`?company_id=` spoofing across 5 endpoints (`/businessflow/products`, `/businessflow/sales-orders`, `/businessflow/inventory`, `/routepulse/deliveries`, `/routepulse/drivers`), mismatched route `:companyId` vs `X-Company-Id` header (`403 TENANT_ACCESS_DENIED`), non-owner (`admin`, `manager`) `PUT /companies/:companyId/roles/:roleId/permissions` escalation (`403 PERMISSION_DENIED`), last-owner demote/suspend/revoke guard (`409 INVALID_STATUS_TRANSITION`), cross-company custom role assignment rejection, cross-company `salesOrderId`/`salesOrderItemId`/`presignedFileId` link rejections with zero extra records/attachments created, and `422`/`404` standard redacted error envelope checks (invalid UUIDs, invalid `X-Company-Id`, `limit=500`, `lowStockThreshold=-1`, `recentLimit=99`, missing IDs).
- `.gsd/phases/4/6-SUMMARY.md` — Created this summary report.

## Verification

### Executed Inside Sandbox
1. `pnpm --filter @workspace/api exec eslint src/test/security/dashboard-isolation.spec.ts src/test/security/mvp-security-audit.spec.ts`
   - Result: **Exited with code 0** (0 errors, 0 warnings; only sandbox `.npmrc` `EPERM` pnpm warning).
2. `pnpm --filter @workspace/api exec tsc --noEmit`
   - Result: **Exited with code 0** (0 errors; only sandbox `.npmrc` `EPERM` pnpm warning).

### Blocked Inside Sandbox — Run on Host
Live Vitest execution in `apps/api` is blocked in this sandbox by `ERR_SWC_NATIVE_CACHE` (and PostgreSQL test infrastructure is unavailable inside the sandbox), and `git commit` is blocked by `.git/index.lock`.

Run these commands on the host:
```powershell
pnpm --filter @workspace/api test -- src/test/security/dashboard-isolation.spec.ts
pnpm --filter @workspace/api test -- src/test/security/mvp-security-audit.spec.ts
```

## Notes / Concerns
- Both spec files use `createTestApp()` (which connects as `app_runtime`, not superuser) and only use `ownerPool` (`getTestMigrationUrl()`) for seeding fixtures, asserting raw `delivery_assignments` history count, swapping roles in the single-login RBAC matrix, and updating membership status to `SUSPENDED`/`REVOKED`.
- `apps/api/src/test/security/dashboard-isolation.spec.ts` and `apps/api/src/test/security/mvp-security-audit.spec.ts` have not yet been executed at runtime against live PostgreSQL due to sandbox constraints; confirm both pass on host before marking Plan 4.6 verified.
- No files under `apps/web/**`, `.gsd/STATE.md`, or `.gsd/ROADMAP.md` were touched.
