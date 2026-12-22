---
phase: 3
plan: 5
wave: 2
depends_on:
  - 3.1
  - 3.2
files_modified:
  - apps/api/src/modules/routepulse/fleet/fleet.dto.ts
  - apps/api/src/modules/routepulse/fleet/drivers.service.ts
  - apps/api/src/modules/routepulse/fleet/drivers.controller.ts
  - apps/api/src/modules/routepulse/fleet/vehicles.service.ts
  - apps/api/src/modules/routepulse/fleet/vehicles.controller.ts
  - apps/api/src/modules/routepulse/fleet/fleet.module.ts
  - apps/api/src/test/integration/routepulse-fleet.spec.ts
autonomous: true

must_haves:
  truths:
    - "Drivers and Vehicles CRUD endpoints are mounted under /api/v1/routepulse/drivers and /api/v1/routepulse/vehicles"
    - "Every operation enforces active company RLS scoping and RBAC permissions (routepulse.driver.view/manage, routepulse.vehicle.view/manage)"
    - "Deleting a driver or vehicle performs soft deactivation (deletedAt + status = INACTIVE) preserving assignment history"
    - "Duplicate active vehicle registration_number or driver license_number within the same company returns 409"
  artifacts:
    - "apps/api/src/modules/routepulse/fleet/drivers.controller.ts"
    - "apps/api/src/modules/routepulse/fleet/vehicles.controller.ts"
    - "apps/api/src/modules/routepulse/fleet/fleet.module.ts"
    - "apps/api/src/test/integration/routepulse-fleet.spec.ts"
---

# Plan 3.5: RoutePulse Fleet Module (Drivers & Vehicles CRUD)

<objective>
Implement RoutePulse's Drivers and Vehicles CRUD APIs with pagination, filtering, unique constraint conflict mapping, soft deactivation, and audit logging.

Purpose: Provide active drivers and vehicles required for delivery assignments while preserving historical records.
Output: `FleetModule` (`DriversController`, `DriversService`, `VehiclesController`, `VehiclesService`) and `routepulse-fleet.spec.ts`.
</objective>

<context>
Load for context:
- docs/01-product/BUSINESS_RULES.md
- docs/02-architecture/API.md
- apps/api/src/infrastructure/database/schema/routepulse.schema.ts
- apps/api/src/modules/businessflow/partners/customers.service.ts
- apps/api/src/modules/businessflow/partners/customers.controller.ts
</context>

<tasks>

<task type="auto">
  <name>Implement Drivers and Vehicles DTOs and services</name>
  <files>apps/api/src/modules/routepulse/fleet/fleet.dto.ts, apps/api/src/modules/routepulse/fleet/drivers.service.ts, apps/api/src/modules/routepulse/fleet/vehicles.service.ts</files>
  <action>
    1. Create `fleet.dto.ts` wrapping `@workspace/shared` schemas with `createZodDto`.
    2. Create `DriversService`:
       - `list(companyId, query)`: paginated list filtering `isNull(drivers.deletedAt)`, optional `search` (ilike name/email/phone/licenseNumber), `status`, `availabilityStatus`, allowlisted `sortBy`.
       - `getById(companyId, id)`: scoped by `company_id`, throws `404 RESOURCE_NOT_FOUND`.
       - `create(companyId, userId, input, ip)`: if `userId` provided, verify user has an active membership in `companyId` (`company_memberships`); insert driver; audit log `driver.created`; map PG unique violation (`23505`) to `409`.
       - `update(companyId, userId, id, input, ip)`: updates fields, validates `userId` membership if changed, audit logs `driver.updated`.
       - `remove(companyId, userId, id, ip)`: soft-deactivates (`status: 'INACTIVE'`, `availabilityStatus: 'UNAVAILABLE'`, `deletedAt: new Date()`), blocks if driver currently has an `IN_TRANSIT` assignment (`409 CONFLICTING_ASSIGNMENT`), audit logs `driver.deactivated`.
    3. Create `VehiclesService`:
       - `list`, `getById`, `create`, `update`, `remove` following the exact same pattern; normalizes `registrationNumber` (trimmed uppercase); blocks soft-deactivation if vehicle currently has an `IN_TRANSIT` assignment (`409 CONFLICTING_ASSIGNMENT`); maps duplicate active `registrationNumber` to `409`.
    AVOID: Hard-deleting drivers or vehicles; assignment history must always remain readable.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>DriversService and VehiclesService compile cleanly with proper validation and conflict handling.</done>
</task>

<task type="auto">
  <name>Implement Fleet controllers and module</name>
  <files>apps/api/src/modules/routepulse/fleet/drivers.controller.ts, apps/api/src/modules/routepulse/fleet/vehicles.controller.ts, apps/api/src/modules/routepulse/fleet/fleet.module.ts</files>
  <action>
    1. `DriversController` at `@Controller('routepulse/drivers')`:
       - `GET /` (`routepulse.driver.view`), `POST /` (`routepulse.driver.manage`), `GET /:id` (`routepulse.driver.view`), `PATCH /:id` (`routepulse.driver.manage`), `DELETE /:id` (`routepulse.driver.manage`, 200 or 204 consistent with `customers.controller.ts`).
    2. `VehiclesController` at `@Controller('routepulse/vehicles')`:
       - `GET /` (`routepulse.vehicle.view`), `POST /` (`routepulse.vehicle.manage`), `GET /:id` (`routepulse.vehicle.view`), `PATCH /:id` (`routepulse.vehicle.manage`), `DELETE /:id` (`routepulse.vehicle.manage`).
    3. Export `DriversService` and `VehiclesService` from `FleetModule`.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>Fleet controllers and module compile cleanly.</done>
</task>

<task type="auto">
  <name>Add Fleet integration tests</name>
  <files>apps/api/src/test/integration/routepulse-fleet.spec.ts</files>
  <action>
    Test Drivers & Vehicles service logic against live PostgreSQL (`app_runtime`):
    - CRUD, pagination, search, status filtering
    - Duplicate `registrationNumber` (case-insensitive via uppercase normalization) and duplicate `licenseNumber` in same company return `409`
    - Same `registrationNumber` / `licenseNumber` allowed in a different company
    - Soft deactivation marks `INACTIVE` + `deletedAt` and removes from active list while preserving row.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/routepulse-fleet.spec.ts</verify>
  <done>All Fleet integration tests pass.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/api typecheck` passes
- [ ] `routepulse-fleet.spec.ts` passes
</verification>

<success_criteria>
- RoutePulse Drivers & Vehicles APIs are complete, audited, tenant-isolated, and tested.
</success_criteria>
