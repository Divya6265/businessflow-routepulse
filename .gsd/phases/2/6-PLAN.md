---
phase: 2
plan: 6
wave: 3
depends_on: ["3"]
files_modified:
  - apps/api/src/modules/businessflow/partners/customers.dto.ts
  - apps/api/src/modules/businessflow/partners/customers.service.ts
  - apps/api/src/modules/businessflow/partners/customers.controller.ts
  - apps/api/src/modules/businessflow/partners/suppliers.dto.ts
  - apps/api/src/modules/businessflow/partners/suppliers.service.ts
  - apps/api/src/modules/businessflow/partners/suppliers.controller.ts
  - apps/api/src/modules/businessflow/partners/partners.module.ts
  - apps/api/src/test/integration/partners.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Customers (/api/v1/businessflow/customers) and Suppliers (/api/v1/businessflow/suppliers) support paginated, searchable, filterable CRUD scoped strictly to tenant company_id"
    - "Soft-deleting customers or suppliers sets deleted_at and status = INACTIVE while preserving historical orders and preventing selection on new transactions"
    - "All customer and supplier mutations record audit logs and enforce customers.customer.* and suppliers.supplier.* permissions"
  artifacts:
    - "apps/api/src/modules/businessflow/partners/partners.module.ts exports CustomersService and SuppliersService"
    - "apps/api/src/test/integration/partners.spec.ts verifies CRUD, pagination, search, soft-delete preservation, and tenant scoping"
  key_links:
    - "DatabaseService.runInTenantTransaction enforces RLS on customers and suppliers"
    - "AuditLogsService records customer.* and supplier.* events inside the mutating transaction"
---

# Plan 2.6: Partners (`Customers` & `Suppliers` CRUD + Integration Tests) (`apps/api`)

## Objective
Implement BusinessFlow Partners (`CustomersController`/`Service` at `/api/v1/businessflow/customers` and `SuppliersController`/`Service` at `/api/v1/businessflow/suppliers`) with paginated search/filtering, soft-delete preservation, and audit logging, verified by PostgreSQL integration tests.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-003`, `DECISION-008`)
- `docs/01-product/BUSINESS_RULES.md` (§7, §8)
- `docs/02-architecture/API.md` (§5.5, §5.6, §9)
- `docs/07-quality/TESTING_STRATEGY.md` (§4)

## Tasks

<task type="auto">
  <name>Implement PartnersModule (CustomersController/Service & SuppliersController/Service)</name>
  <files>
    apps/api/src/modules/businessflow/partners/customers.dto.ts
    apps/api/src/modules/businessflow/partners/customers.service.ts
    apps/api/src/modules/businessflow/partners/customers.controller.ts
    apps/api/src/modules/businessflow/partners/suppliers.dto.ts
    apps/api/src/modules/businessflow/partners/suppliers.service.ts
    apps/api/src/modules/businessflow/partners/suppliers.controller.ts
    apps/api/src/modules/businessflow/partners/partners.module.ts
  </files>
  <action>
    Implement Customers and Suppliers CRUD endpoints (`API.md` §5.5–5.6, `BUSINESS_RULES.md` §7–8).

    Steps:
    1. Create `customers.dto.ts` and `suppliers.dto.ts` wrapping `@workspace/shared` schemas via `createZodDto`.
    2. Implement `CustomersService` and `CustomersController` (`/api/v1/businessflow/customers`):
       - `GET /` (`customers.customer.view`): paginated/searchable list (`deletedAt IS NULL`, optional `status`, `search` matching `name`/`email`/`phone`, allowlisted `sortBy`: `name`, `created_at`, `status`).
       - `POST /` (`customers.customer.create`), `GET /:id` (`customers.customer.view`), `PATCH /:id` (`customers.customer.update`), `DELETE /:id` (`customers.customer.delete` — sets `deletedAt = now()`, `status = 'INACTIVE'`, preserving historical sales orders).
       - Record `customer.created/updated/deleted` in `AuditLogsService`.
    3. Implement `SuppliersService` and `SuppliersController` (`/api/v1/businessflow/suppliers`):
       - `GET /` (`suppliers.supplier.view`), `POST /` (`suppliers.supplier.create`), `GET /:id` (`suppliers.supplier.view`), `PATCH /:id` (`suppliers.supplier.update`), `DELETE /:id` (`suppliers.supplier.delete` — sets `deletedAt = now()`, `status = 'INACTIVE'`, preserving historical purchase orders).
       - Record `supplier.created/updated/deleted` in `AuditLogsService`.
    4. Export both services from `PartnersModule`.

    AVOID: Hard-deleting customers or suppliers referenced by historical orders.
    USE: Soft-delete (`deletedAt`) inside `DatabaseService.runInTenantTransaction` + `AuditLogsService`.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`PartnersModule` (`CustomersController` & `SuppliersController`) compiles cleanly.</done>
</task>

<task type="auto">
  <name>Write integration tests for Customers and Suppliers CRUD, search, and soft-delete isolation</name>
  <files>
    apps/api/src/test/integration/partners.spec.ts
  </files>
  <action>
    Test `CustomersService` and `SuppliersService` against real PostgreSQL (`app_runtime`) (`TESTING_STRATEGY.md` §4).

    Steps:
    1. Verify creating, listing (pagination, status filter, search query), fetching by ID, updating, and soft-deleting both customers and suppliers.
    2. Verify soft-deleted records disappear from default `list()` and `getById()` (`404 RESOURCE_NOT_FOUND`), while the underlying row remains in PostgreSQL with `deleted_at IS NOT NULL` to preserve historical order foreign keys.
    3. Verify Company A cannot read or update Company B customers or suppliers through service methods (`404`).

    AVOID: Skipping audit log verification or soft-delete `deleted_at` assertions.
    USE: Real `DatabaseService` (`app_runtime`) assertions.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/partners.spec.ts
  </verify>
  <done>`partners.spec.ts` passes all customer and supplier CRUD, soft-delete, and isolation tests.</done>
</task>

## Must-Haves
- [ ] `CustomersController` and `SuppliersController` implement all Partner endpoints, permissions, and audit logging
- [ ] Soft-delete sets `deletedAt` while keeping historical FK integrity intact
- [ ] `partners.spec.ts` passes cleanly under Vitest

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
