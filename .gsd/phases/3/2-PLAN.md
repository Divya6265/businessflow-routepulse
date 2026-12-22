---
phase: 3
plan: 2
wave: 1
depends_on: []
files_modified:
  - apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts
  - apps/api/src/infrastructure/database/schema/files.schema.ts
  - apps/api/src/infrastructure/database/schema/routepulse.schema.ts
  - apps/api/src/infrastructure/database/schema/index.ts
  - apps/api/drizzle/0004_routepulse_files_schema.sql
  - apps/api/drizzle/0005_routepulse_rls_grants.sql
  - apps/api/drizzle/meta/_journal.json
  - apps/api/src/test/helpers/test-db.ts
  - apps/api/src/test/integration/routepulse-rls.spec.ts
autonomous: true

must_haves:
  truths:
    - "All 9 new tenant-owned tables (files, processed_events, drivers, vehicles, deliveries, delivery_items, delivery_assignments, proof_of_delivery, delivery_attachments) have ENABLE + FORCE ROW LEVEL SECURITY"
    - "Composite FKs enforce same-company ownership between deliveries, sales_orders, sales_order_items, drivers, vehicles, and files"
    - "Partial unique indexes prevent overlapping IN_TRANSIT assignments for the same driver or vehicle within a company"
    - "processed_events enforces UNIQUE (company_id, event_id, consumer_name) and is append-only for app_runtime"
  artifacts:
    - "apps/api/src/infrastructure/database/schema/files.schema.ts"
    - "apps/api/src/infrastructure/database/schema/routepulse.schema.ts"
    - "apps/api/drizzle/0004_routepulse_files_schema.sql"
    - "apps/api/drizzle/0005_routepulse_rls_grants.sql"
    - "apps/api/src/test/integration/routepulse-rls.spec.ts"
---

# Plan 3.2: Phase 3 Drizzle Schema, Inline RLS Migrations & DB Isolation Tests

<objective>
Add the Drizzle schemas and raw SQL migrations for RoutePulse (`drivers`, `vehicles`, `deliveries`, `delivery_items`, `delivery_assignments`, `proof_of_delivery`, `delivery_attachments`) and shared integration tables (`files`, `processed_events`), plus composite FKs, partial unique indexes, and PostgreSQL RLS policies for `app_runtime`.

Purpose: Enforce multi-tenant isolation, cross-tenant FK protection, and concurrent `IN_TRANSIT` assignment safety at the PostgreSQL layer.
Output: Schema files, migrations `0004` & `0005`, updated `resetTestDb()`, and passing `routepulse-rls.spec.ts` integration tests.
</objective>

<context>
Load for context:
- docs/02-architecture/DATABASE.md
- apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts
- apps/api/src/infrastructure/database/schema/index.ts
- apps/api/drizzle/0003_businessflow_rls_grants.sql
- apps/api/drizzle/meta/_journal.json
- apps/api/src/test/helpers/test-db.ts
- apps/api/src/test/integration/businessflow-rls.spec.ts
</context>

<tasks>

<task type="auto">
  <name>Define files, processed_events, and RoutePulse Drizzle schemas</name>
  <files>apps/api/src/infrastructure/database/schema/businessflow-orders.schema.ts, apps/api/src/infrastructure/database/schema/files.schema.ts, apps/api/src/infrastructure/database/schema/routepulse.schema.ts, apps/api/src/infrastructure/database/schema/index.ts</files>
  <action>
    1. In `businessflow-orders.schema.ts`, add `unique('sales_order_items_company_id_id_uq').on(table.companyId, table.id)` to `salesOrderItems`.
    2. Create `files.schema.ts`:
       - `files`: id (uuid PK), companyId (uuid FK->companies cascade), uploadedBy (uuid FK->users restrict), storageProvider (varchar 32 default 's3'), bucket (varchar 120), storageKey (varchar 512 unique), originalName (varchar 255), mimeType (varchar 120), fileSize (integer check > 0), createdAt, deletedAt. Add `UNIQUE (company_id, id)`.
       - `processedEvents`: id (uuid PK), companyId (uuid FK->companies cascade), eventId (uuid not null), consumerName (varchar 120 not null), processedAt (timestamptz defaultNow). Add `UNIQUE (company_id, event_id, consumer_name)`.
    3. Create `routepulse.schema.ts`:
       - `drivers`: id, companyId, userId (nullable FK->users set null), name, email, phone, licenseNumber, status (default 'ACTIVE'), availabilityStatus (default 'AVAILABLE'), createdAt, updatedAt, deletedAt. `UNIQUE (company_id, id)`. Partial unique index `(company_id, license_number) WHERE deleted_at IS NULL AND license_number IS NOT NULL`.
       - `vehicles`: id, companyId, registrationNumber, vehicleType, capacity, status (default 'ACTIVE'), createdAt, updatedAt, deletedAt. `UNIQUE (company_id, id)`. Partial unique index `(company_id, registration_number) WHERE deleted_at IS NULL`.
       - `deliveries`: id, companyId, salesOrderId, deliveryNumber, deliveryDate (date string), status (default 'PENDING'), deliveryAddressSnapshot (text), recipientName, recipientPhone, notes, failureReason, dispatchedAt, deliveredAt, returnedAt, createdBy, createdAt, updatedAt. `UNIQUE (company_id, id)`, `UNIQUE (company_id, delivery_number)`, composite FK `(company_id, sales_order_id) REFERENCES sales_orders(company_id, id)`.
       - `deliveryItems`: id, companyId, deliveryId, salesOrderItemId, productVariantId, productNameSnapshot, skuSnapshot, quantity (check > 0), createdAt, updatedAt. Composite FKs to `deliveries`, `sales_order_items`, `product_variants`.
       - `deliveryAssignments`: id, companyId, deliveryId, driverId, vehicleId, assignedAt, startedAt, completedAt, status (default 'ASSIGNED'), createdBy, createdAt, updatedAt. Composite FKs to `deliveries`, `drivers`, `vehicles`. Partial unique indexes:
         - `delivery_assignments_active_driver_uq` ON `(company_id, driver_id) WHERE status = 'IN_TRANSIT'`
         - `delivery_assignments_active_vehicle_uq` ON `(company_id, vehicle_id) WHERE status = 'IN_TRANSIT'`
       - `proofOfDelivery`: id, companyId, deliveryId, receivedBy, recipientSignatureFileId (nullable), notes, deliveredAt, createdBy, createdAt. `UNIQUE (company_id, delivery_id)`, composite FK to `deliveries`, optional composite FK `(company_id, recipient_signature_file_id) REFERENCES files(company_id, id)`.
       - `deliveryAttachments`: id, companyId, deliveryId, fileId, attachmentType, createdAt. Composite FKs to `deliveries` and `files`.
    4. Export `files.schema` and `routepulse.schema` from `schema/index.ts`.
    AVOID: Omitting `company_id` from any composite FK; every cross-table link must prevent cross-tenant references in Postgres itself.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>All Phase 3 Drizzle schemas compile cleanly.</done>
</task>

<task type="auto">
  <name>Write inline SQL migrations 0004 & 0005 and update resetTestDb</name>
  <files>apps/api/drizzle/0004_routepulse_files_schema.sql, apps/api/drizzle/0005_routepulse_rls_grants.sql, apps/api/drizzle/meta/_journal.json, apps/api/src/test/helpers/test-db.ts</files>
  <action>
    1. Create `0004_routepulse_files_schema.sql` with exact DDL matching the Drizzle schemas (including `ALTER TABLE public.sales_order_items ADD CONSTRAINT sales_order_items_company_id_id_uq UNIQUE (company_id, id);`, all 9 tables, checks, composite FKs, and partial unique indexes).
    2. Create `0005_routepulse_rls_grants.sql` following `0003_businessflow_rls_grants.sql` exactly:
       - `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on all 9 tables
       - Tenant isolation policy `USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)` and matching `WITH CHECK`
       - Grant `SELECT, INSERT, UPDATE, DELETE` to `app_runtime` on mutable tables, and `SELECT, INSERT` (with `REVOKE UPDATE, DELETE`) on `processed_events` so processed-event markers are append-only.
    3. Register both entries (`idx: 4`, `idx: 5`) in `apps/api/drizzle/meta/_journal.json`.
    4. Add all 9 new tables (in FK-safe order before `sales_order_items`/`companies`) to `TRUNCATE TABLE` in `apps/api/src/test/helpers/test-db.ts`.
    AVOID: Leaving any new table without `FORCE ROW LEVEL SECURITY` (matches `0003` convention).
  </action>
  <verify>pnpm --filter @workspace/api db:migrate; pnpm --filter @workspace/api db:migrate:test</verify>
  <done>Both dev and test databases apply migrations `0004` and `0005` cleanly.</done>
</task>

<task type="auto">
  <name>Create app_runtime RLS and constraint integration tests</name>
  <files>apps/api/src/test/integration/routepulse-rls.spec.ts</files>
  <action>
    Follow `businessflow-rls.spec.ts` to verify against live PostgreSQL as `app_runtime`:
    - Company A cannot read/insert/update Company B rows in `drivers`, `vehicles`, `deliveries`, `delivery_items`, `delivery_assignments`, `proof_of_delivery`, `delivery_attachments`, `files`, `processed_events`
    - Cross-tenant composite FK inserts fail (e.g. Company A delivery referencing Company B sales order)
    - Partial unique index rejects a second `IN_TRANSIT` assignment for the same driver or same vehicle in the same company, while allowing multiple `ASSIGNED` rows
    - `processed_events` rejects duplicate `(company_id, event_id, consumer_name)` and denies `UPDATE`/`DELETE` to `app_runtime`.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/routepulse-rls.spec.ts</verify>
  <done>All RLS, composite FK, partial unique index, and append-only tests pass.</done>
</task>

</tasks>

<verification>
- [ ] Migrations `0004` and `0005` applied cleanly to dev and test DBs
- [ ] `routepulse-rls.spec.ts` passes against `app_runtime`
</verification>

<success_criteria>
- All 9 Phase 3 tables exist with RLS, composite FKs, and concurrency-safe partial unique indexes verified empirically.
</success_criteria>
