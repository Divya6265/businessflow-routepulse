---
phase: 4
plan: 6
wave: 3
gap_closure: false
depends_on:
  - 4.2
  - 4.3
  - 4.4
files_modified:
  - apps/api/src/test/security/dashboard-isolation.spec.ts
  - apps/api/src/test/security/mvp-security-audit.spec.ts
autonomous: true

must_haves:
  truths:
    - "Company A and Company B dashboard KPIs are 100% isolated across stock valuation, orders, deliveries, and fleet metrics"
    - "RBAC matrix enforces reports.businessflow.view and routepulse.report.view accurately across all system roles including multi-company users with distinct roles"
    - "Suspended or revoked membership immediately blocks dashboard and operational endpoints with 403"
    - "Security audit suite verifies remaining TESTING_STRATEGY.md vectors: query/body company_id spoofing, cross-company file access, non-owner self-privilege escalation, driver restriction, and standard error envelope"
    - "OpenAPI document exposes both /api/v1/businessflow/dashboard and /api/v1/routepulse/dashboard"
  artifacts:
    - "apps/api/src/test/security/dashboard-isolation.spec.ts"
    - "apps/api/src/test/security/mvp-security-audit.spec.ts"
---

# Plan 4.6: Dashboard Isolation, Multi-Company Roles & Security Audit Suites

## Objective
Verify Phase 4 KPI dashboards under real PostgreSQL RLS (`app_runtime`) and Supertest HTTP pipelines, and close any remaining cross-company security, RBAC, privilege-escalation, spoofing, or OpenAPI coverage gaps required by `docs/07-quality/TESTING_STRATEGY.md`.

## Context
Load these files for context:
- `docs/07-quality/TESTING_STRATEGY.md`
- `apps/api/src/test/security/businessflow-isolation.spec.ts`
- `apps/api/src/test/security/routepulse-isolation.spec.ts`
- `apps/api/src/test/security/memberships-rbac.spec.ts`
- `apps/api/src/test/security/businessflow-concurrency.spec.ts`
- `apps/api/src/modules/businessflow/dashboard/businessflow-dashboard.controller.ts`
- `apps/api/src/modules/routepulse/dashboard/routepulse-dashboard.controller.ts`

## Tasks

<task type="auto">
  <name>Create dashboard isolation, accuracy, RBAC, and OpenAPI Supertest suite</name>
  <files>
    apps/api/src/test/security/dashboard-isolation.spec.ts
  </files>
  <action>
    Write `apps/api/src/test/security/dashboard-isolation.spec.ts` following `businessflow-isolation.spec.ts` and `routepulse-isolation.spec.ts` conventions (real `createTestApp()` + `resetTestDb()` + `app_runtime` DB role).

    Steps:
    1. Seed Company A and Company B with known data:
       - Company A: active product with variant (`costPrice = '12.35'`, `sellingPrice = '25.00'`), stock `onHand = 10`, confirmed SO (`qty = 4`, reserve = 4 -> available = 6, verify `inventoryValue = '123.50'` exact decimal without float drift), draft PO + confirmed PO, 1 active driver + 1 active vehicle, 1 delivered delivery + 1 failed delivery + 1 pending delivery (`completionRatePercent = 50`).
       - Company B: large decoy stock (`onHand = 500`, `costPrice = '99.99'`), orders, drivers, vehicles, deliveries.
    2. Assert Company A KPIs match exact expected values and NEVER include any Company B totals.
    3. Assert `lowStockThreshold=5` excludes the variant with `available = 6`, while `lowStockThreshold=6` includes it.
    4. Assert `completionRatePercent` is `null` for a fresh Company C with zero terminal deliveries (and only `PENDING` deliveries).
    5. Assert RBAC matrix on both `/api/v1/businessflow/dashboard` and `/api/v1/routepulse/dashboard`:
       - `Owner`, `Admin`, `Manager`, `Accountant` -> `200` on both.
       - `Inventory Manager` -> `200` BF, `403` RP.
       - `Delivery Manager` -> `403` BF, `200` RP.
       - `Driver`, `Sales Staff`, `Purchase Staff`, `Warehouse Staff` -> `403` on both.
       - Unauthenticated -> `401` on both.
    6. Assert multi-company user with distinct roles (`Owner` in Company A, `Driver` in Company B):
       - With `X-Company-Id: companyAId` -> `200` on both dashboards.
       - With `X-Company-Id: companyBId` -> `403 PERMISSION_DENIED` on both dashboards.
       - Query param `?company_id=<companyBId>` while using `X-Company-Id: companyAId` cannot leak Company B data.
       - After updating Company A membership status to `SUSPENDED` (and later `REVOKED`), the same still-valid JWT immediately receives `403 TENANT_ACCESS_DENIED`.
    7. Assert OpenAPI document generated from `app` contains `/api/v1/businessflow/dashboard` and `/api/v1/routepulse/dashboard`.
    8. Assert `actionNeededDeliveries` and `recentDeliveries` contain exactly 1 row per delivery even after a delivery is reassigned (reassignment history does not multiply rows!).
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/dashboard-isolation.spec.ts
  </verify>
  <done>
    All dashboard accuracy, isolation, RBAC, multi-company role-switching, membership-revocation, reassigned-delivery deduplication, and OpenAPI assertions pass.
  </done>
</task>

<task type="auto">
  <name>Create cross-module security audit suite closing remaining TESTING_STRATEGY.md gaps</name>
  <files>
    apps/api/src/test/security/mvp-security-audit.spec.ts
  </files>
  <action>
    Before writing tests, inspect `apps/api/src/test/security/businessflow-isolation.spec.ts`, `routepulse-isolation.spec.ts`, and `memberships-rbac.spec.ts` so this file strictly covers uncovered or end-to-end cross-module scenarios without duplicating slow setup.

    Steps:
    1. Query/header spoofing sweep:
       - Company A user sends `?companyId=<companyBId>` and `?company_id=<companyBId>` against `/businessflow/products`, `/businessflow/sales-orders`, `/businessflow/inventory`, `/routepulse/deliveries`, and `/routepulse/drivers`, asserting zero Company B records are ever returned.
       - Mismatched route `:companyId` vs `X-Company-Id` header returns `403 TENANT_ACCESS_DENIED`.
    2. Self-privilege escalation & last-owner guard sweep:
       - Non-Owner (`Admin` lacking `roles.permission.manage`, and `Manager`) calling `PUT /companies/:companyId/roles/:roleId/permissions` returns `403 PERMISSION_DENIED`.
       - Attempting to assign Company A's role ID inside Company B membership update fails safely (`404`/`403`/`422`, zero cross-company role bleed).
    3. Cross-module Sales Order -> Delivery -> File isolation check:
       - Company A's `salesOrderId` and `presignedFileId` passed in Company B's `POST /routepulse/deliveries` or `POST /routepulse/deliveries/:id/proof-of-delivery` are rejected with `404`/`422` and zero records created.
    4. Validation & error envelope contract check:
       - Invalid UUID params, out-of-range pagination (`limit=500`), invalid `lowStockThreshold=-1`, and non-existent IDs return `422`/`404` inside `{ success: false, error: { code, message, details } }` with zero stack traces or SQL snippets.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/mvp-security-audit.spec.ts
  </verify>
  <done>
    All cross-module security audit checks pass against real PostgreSQL (`app_runtime`).
  </done>
</task>

## Must-Haves
- [ ] `dashboard-isolation.spec.ts` verifies exact KPI values, tenant isolation, all 10 system roles, multi-company distinct roles, membership revocation, reassignment row deduplication, and OpenAPI coverage
- [ ] `mvp-security-audit.spec.ts` closes remaining spoofing, cross-company role/file/order link, privilege escalation, and error envelope vectors from `TESTING_STRATEGY.md`
- [ ] Zero tests rely on PostgreSQL superuser; all HTTP requests execute under `app_runtime`

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in existing API security or integration suites
