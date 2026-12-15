# DECISIONS.md — Architecture Decision Records

> **Purpose:** Record significant technical, architectural, and product decisions, including their context, rationale, consequences, and alternatives.
>
> **Rule:** Accepted decisions are authoritative. If an accepted decision changes, update its status and record a new decision rather than silently rewriting architectural history.

---

## Decisions

## [DECISION-001] Modular Monolith Architecture

**Date:** 2026-12-11  
**Status:** Accepted

### Context

BusinessFlow and RoutePulse share core platform infrastructure, including authentication, companies, memberships, RBAC, and audit logging.

They also require reliable coordination between business operations and delivery workflows, including transactional order-to-delivery handoffs.

Microservices would introduce unnecessary deployment, networking, and operational complexity for the MVP.

### Decision

Build a single deployable modular monolith in `apps/api`, with clearly separated modules:

- Core Platform
- BusinessFlow
- RoutePulse

Use a shared PostgreSQL 16 database.

### Architectural Rules

- Each module owns its domain logic, application services, and database access.
- Modules must not directly query another module's internal tables or repositories.
- Cross-module synchronous communication must use explicitly exported application services or interfaces.
- Cross-module asynchronous communication must use integration events and the transactional outbox where appropriate.
- Shared infrastructure must not become a place for unrelated business logic.

### Rationale

This architecture supports solo development and AI-assisted implementation while preserving transactional consistency and clear domain boundaries.

It also allows individual modules to be extracted into services later if actual scaling or organizational needs justify that complexity.

### Consequences

- Module boundaries must be enforced through project structure and code review.
- Cross-module dependencies must remain explicit.
- Future service extraction must not require untangling widespread direct database access.

### Alternatives Considered

- **Microservices with Kafka or HTTP RPC:** Rejected for MVP due to premature operational complexity.
- **Unstructured monolith:** Rejected because it would create tightly coupled modules.

---

## [DECISION-002] Finalized Technology Stack

**Date:** 2026-12-11  
**Status:** Accepted

### Context

The platform requires a consistent TypeScript-based stack that supports modular backend development, tenant isolation, transactional workflows, and a modern web application.

### Decision

Use a `pnpm` monorepo with the following structure:

- `apps/api`
- `apps/web`
- `packages/ui`
- `packages/shared`

Standardize on the following technology stack.

**Backend**

- NestJS
- TypeScript
- Drizzle ORM
- PostgreSQL 16
- pg-boss
- S3-compatible object storage (MinIO locally)

**Frontend**

- Next.js App Router
- React
- Tailwind CSS
- shadcn/ui
- TanStack Query
- React Hook Form
- Zod

**Testing**

- Vitest
- Supertest
- Playwright

### Rationale

- NestJS provides dependency injection, guards, modules, and OpenAPI integration.
- Drizzle provides explicit SQL control and supports the database constraints required by the platform.
- PostgreSQL provides transactions, composite foreign keys, partial unique indexes, row-level security, and row locking.
- Next.js provides a structured React application.
- The shared TypeScript ecosystem reduces context switching and duplicated type definitions.

### Consequences

- Drizzle schemas and migrations must explicitly define database constraints.
- PostgreSQL-specific features, including RLS policies and partial indexes, may require SQL migrations.
- Package versions must be pinned and maintained through the monorepo.
- Shared packages must contain genuinely reusable code rather than domain-specific logic from unrelated modules.

### Alternatives Considered

- **NestJS + Prisma:** Rejected because the project requires extensive explicit PostgreSQL-specific database behavior.
- **Fastify + Drizzle:** Rejected in favor of NestJS's module, dependency injection, guard, and OpenAPI conventions.

---

## [DECISION-003] Multi-Tenancy Isolation Using `company_id`, Composite Foreign Keys, and PostgreSQL RLS

**Date:** 2026-12-11  
**Status:** Accepted

### Context

BusinessFlow and RoutePulse operate as modules of a multi-tenant platform.

Earlier documentation used inconsistent tenant identifiers, including `tenant_id` and `company_id`.

The platform requires strong isolation between companies sharing the same PostgreSQL database.

### Decision

Use a shared PostgreSQL database and shared schema with `company_id` as the canonical tenant identifier.

Apply the following isolation mechanisms:

1. `company_id` on every company-owned record.
2. Composite foreign keys to enforce tenant-consistent relationships.
3. Backend authentication and active-company membership authorization.
4. Company-scoped database access.
5. PostgreSQL Row-Level Security (RLS) as defense in depth.

Use the PostgreSQL session setting:

`app.current_company_id`

### Architectural Rules

- Never trust a `company_id` supplied by the frontend as proof of authorization.
- Resolve the active company through the authenticated user's valid membership.
- Every company-owned operation must be scoped to the authorized company.
- Use composite foreign keys wherever necessary to prevent cross-company relationships.
- Set RLS context transaction-locally using `SET LOCAL app.current_company_id`.
- Tenant context must be established within the transaction that performs the database operations.
- Connection pooling must not allow tenant context to leak between requests.
- Application queries and authorization checks remain mandatory even when RLS is enabled.
- Database roles used by the application must not unintentionally bypass RLS.

### Rationale

This approach provides strong tenant isolation without the operational overhead of separate databases or schemas for every company.

### Consequences

- All company-owned tables must include `company_id`.
- Drizzle repositories must enforce company scoping.
- Tenant-aware transactions must establish the correct RLS context.
- Automated tests must verify cross-company access prevention, missing tenant context, and connection-pool isolation.

### Alternatives Considered

- **Separate database per company:** Rejected for MVP due to migration, connection-pooling, and operational overhead.
- **Separate schema per company:** Rejected for MVP due to schema-management complexity.
- **Application-only tenant filtering:** Rejected because it lacks database-level defense in depth.

---

## [DECISION-004] Internal Default Variant for Simple Products

**Date:** 2026-12-11  
**Status:** Accepted

### Context

Inventory, stock movements, purchase order items, and sales order items require a `product_variant_id`.

Allowing simple products to exist without a variant would introduce nullable foreign keys and additional conditional logic throughout inventory and order workflows.

### Decision

Every product must have at least one `product_variants` record.

For products where `has_variants = false`, the backend automatically creates and maintains one internal default variant.

For products where `has_variants = true`, users can manage multiple variants.

Every active product must have exactly one active default variant.

Use a partial unique index to enforce at most one active default variant:

`(product_id) WHERE is_default = true AND status = 'ACTIVE' AND deleted_at IS NULL`

### Architectural Rules

- Product creation and initial variant creation must happen atomically.
- Simple products must have exactly one internal default variant.
- Multi-variant products must have exactly one active default variant.
- The database unique index enforces at most one active default; application-level transactional logic must also enforce at least one.
- The default variant cannot be deleted or deactivated while it is the only active default.
- Replacing a default must happen atomically.
- Concurrent default changes must be protected through transactions and appropriate row locking.
- Historical order and inventory references must not be silently reassigned or deleted.

### Rationale

This keeps inventory, purchasing, and sales schemas consistent.

It also avoids nullable variant references and duplicated business logic for simple and multi-variant products.

### Consequences

- `POST /products` creates the product and its initial variant atomically.
- Product and variant management must enforce the default-variant invariant.
- Default replacement requires transactional handling.
- Product deletion and variant deletion must account for historical references.

### Alternatives Considered

- **Nullable `product_variant_id`:** Rejected because it would introduce conditional logic across inventory, purchasing, and sales.
- **Separate inventory implementation for simple products:** Rejected because it would duplicate business logic.

---

## [DECISION-005] PostgreSQL-Backed Background Jobs and Transactional Outbox

**Date:** 2026-12-11  
**Status:** Accepted

### Context

The platform requires reliable background processing for notifications, integration events, and asynchronous workflows.

Adding Redis as another infrastructure dependency is unnecessary for the MVP.

### Decision

Use PostgreSQL-backed `pg-boss` for background job processing.

Use a transactional `outbox_events` table to persist events that must be published or processed asynchronously.

Do not introduce Redis or BullMQ for the MVP.

### Architectural Rules

- Business data changes and corresponding outbox events must be committed in the same database transaction.
- Outbox events must contain the necessary event identity and processing metadata.
- Workers must be retryable and idempotent.
- Company-related events must carry the appropriate `company_id`.
- Event consumers must validate the event and its tenant context.
- Failed events must support retry and operational investigation.
- Duplicate delivery or processing must not produce duplicate business effects.
- A successful job enqueue must not be treated as proof that the business operation has completed.

### Rationale

This minimizes infrastructure dependencies while preserving reliable event creation alongside business transactions.

PostgreSQL already provides the persistence required for both business records and background job coordination.

### Consequences

- Outbox processing and job execution require monitoring.
- Consumers must implement idempotency.
- Retry and failure handling must be documented.
- Redis/BullMQ may be introduced later if measured workload requirements justify it.

### Alternatives Considered

- **Redis + BullMQ:** Deferred until operational or performance metrics justify the additional infrastructure.
- **Direct asynchronous calls without an outbox:** Rejected because a process failure could lose an event after the business transaction commits.

---

## [DECISION-006] GSD as the Single Active Development Workflow

**Date:** 2026-12-11  
**Status:** Accepted

### Context

The project uses AI-assisted development and requires a consistent workflow for planning, implementation, verification, and commits.

Earlier documentation contained overlapping instructions in `PROJECT_RULES.md`, `SETUP.md`, and `AGENTS.md`.

### Decision

Adopt GSD as the single active development workflow, documented in `PROJECT_RULES.md`.

Use the following workflow:

`SPEC → PLAN → EXECUTE → VERIFY → COMMIT`

Maintain project execution state in:

- `.gsd/SPEC.md`
- `.gsd/ROADMAP.md`
- `.gsd/STATE.md`

Maintain architectural decisions in:

- `DECISIONS.md`

Use phase-scoped commits following:

`type(phase-N): description`

### Architectural Rules

- Implementation must not begin until `.gsd/SPEC.md` reaches `FINALIZED` status.
- Plans must be reviewed before execution.
- Verification must include actual command and test results.
- Failed verification must be resolved or explicitly documented before completion.
- Commits must represent verified, coherent implementation phases.
- `AGENTS.md` and `SETUP.md` must reference the canonical GSD workflow rather than define competing workflows.
- Architecture decisions must be recorded in `DECISIONS.md`, not hidden in temporary planning notes.

### Rationale

GSD provides a repeatable development process, reduces context loss, and makes AI-assisted implementation more predictable.

### Consequences

- Every implementation phase must have a defined scope and verification criteria.
- Project state must be updated as work progresses.
- Verification evidence must be based on actual command output, not assumptions.

### Alternatives Considered

- **Generic GitFlow:** Rejected as the primary development workflow because it does not provide the same explicit specification, planning, and verification gates.

---

## [DECISION-007] Phase 1 Scope and Implementation Choices

**Date:** 2026-12-13  
**Status:** Accepted

### Context

Before decomposing Phase 1 (Foundation & Core Platform) into executable `PLAN.md` files, several Phase 1 scope boundaries, database migration mechanics, tenant-context transport details, validation sharing, and security hardening rules required explicit decisions.

### Decision

Adopt the following Phase 1 scope, architecture, and security controls:

#### Scope
- **Strict Email Verification Gate:** Users must verify their email address before authenticating (`POST /auth/login` rejects unverified accounts). Phase 1 implements registration verification, password reset, and company invitation emails via `pg-boss` + Mailpit locally.
- **Minimal Phase 1 RBAC UI:** Seed all 10 system roles and allow Owners/Admins to assign roles to team members in the UI. Custom-role CRUD may be supported at the API level (`/companies/:companyId/roles`), while the custom-role editor UI is deferred beyond Phase 1.
- **Phase 1 Web Shell:** Deliver Auth flows, Company Onboarding & Switcher, Team Memberships & Role Assignment, Audit Log viewer, and the Core Dashboard shell in `packages/ui` / `apps/web` (with Phase 2/3 BusinessFlow and RoutePulse modules gated/deferred).

#### Approach
- **Active Company Context (`X-Company-Id` + Session Fallback):** Support an explicit `X-Company-Id` header on tenant-scoped API requests (always validated against active membership), falling back to `user_sessions.active_company_id` updated by `PATCH /api/v1/companies/current`.
- **Inline Custom SQL in Drizzle Migrations:** Keep `drizzle-kit migrate` as the single migration runner by embedding custom SQL (`ENABLE/FORCE ROW LEVEL SECURITY`, RLS policies, composite FKs, and partial unique indexes) directly inside versioned Drizzle migration files.
- **Zod-First Validation (`packages/shared` + `nestjs-zod`):** Define request/response schemas and enums once in `packages/shared`, wire them into NestJS via `nestjs-zod` (with OpenAPI generation), and reuse them directly in `apps/web` (`react-hook-form`).

#### Security & Reliability Hardening
- **Dedicated Non-Superuser DB Role:** Provision a `NOBYPASSRLS` runtime role for `apps/api` (`DATABASE_URL`), separate from the schema/migration owner role, so PostgreSQL RLS is never silently bypassed.
- **RLS Table Classification:** Explicitly classify tables into **global** (e.g., `users`, `user_sessions`, tokens, `permissions`), **hybrid** (e.g., `companies`, `company_memberships`, `roles` where pre-selection lookups and company-scoped queries both apply), and **strict tenant-owned** (`company_id` RLS enforced via `SET LOCAL app.current_company_id`).
- **Refresh Rotation Protection:** Pair frontend single-flight `/auth/refresh` deduplication with backend atomic token rotation and multi-tab protection so concurrent requests do not trigger false reuse revocation.

### Consequences

- Docker init SQL / migration setup must create and grant privileges to the `NOBYPASSRLS` runtime role.
- Hybrid tables (`companies`, `company_memberships`, `roles`) require careful policy design and automated tests covering both pre-tenant auth flows and post-tenant isolation.
- End-to-end and integration tests for login must include email verification token creation/consumption (Mailpit or test helper reading token/DB in integration tests).

---

## [DECISION-008] Phase 2 Scope and Implementation Choices (BusinessFlow Core Operations)

**Date:** 2026-12-15  
**Status:** Accepted

### Context

Before planning and implementing Phase 2 (BusinessFlow Core Operations: Categories, Products & Variants, Warehouses, Inventory & Transfers, Customers, Suppliers, Purchase Orders, and Sales Orders), several design gaps and doc contradictions were identified between `DATABASE.md`, `API.md`, `BUSINESS_RULES.md`, `RBAC_AND_PERMISSIONS.md`, and `DESIGN.md` — notably warehouse allocation on orders, API path prefixing, `Idempotency-Key` storage, numeric types for money vs stock quantities, and BusinessFlow UI navigation structure.

### Decision

Adopt the following Phase 2 scope, schema, API, and concurrency specifications while preserving all Phase 1 architectural guarantees (`DECISION-001` through `DECISION-007`):

#### 1. Warehouse Allocation
- **Sales Orders (`sales_orders.warehouse_id`):** Required (`NOT NULL`) foreign key with composite constraint `(company_id, warehouse_id) REFERENCES warehouses(company_id, id)`. Stock reservation on `POST /confirm` and release on `POST /cancel` operate against that single order warehouse in MVP.
- **Purchase Orders (`purchase_orders.default_warehouse_id`):** Optional (`NULLABLE`) composite FK to `warehouses(company_id, id)`. `POST /purchase-orders/:id/receive` accepts an explicit `warehouse_id` per partial receipt (falling back to `default_warehouse_id` if omitted; failing with `422` if neither is set).
- **MVP Scope Boundary:** Validate same-company ownership for all warehouses. Do not implement per-line warehouse allocation on `sales_order_items` or `purchase_order_items` in MVP.

#### 2. API Prefix & Tenant Resolution
- Mount all Phase 2 BusinessFlow endpoints under `/api/v1/businessflow/...` (symmetric with `/api/v1/routepulse/...` in Phase 3).
- Resolve active tenant context via `X-Company-Id` header with authenticated session fallback (`TenantContextGuard`), always enforcing active membership and `module.resource.action` RBAC permissions (`DECISION-007`).

#### 3. Transactional Idempotency (`idempotency_keys`)
- Add a strict tenant-owned, RLS-protected `idempotency_keys` table with columns `id`, `company_id`, `endpoint`, `idempotency_key`, `request_hash`, `response_status`, `response_body`, and `created_at`, plus `UNIQUE (company_id, endpoint, idempotency_key)`.
- Write the idempotency record inside the **same database transaction** as the business state mutation (`POST /sales-orders/:id/confirm`, `POST /purchase-orders/:id/receive`, and future RoutePulse endpoints).
- Returning requests with matching `(company_id, endpoint, idempotency_key)` and identical `request_hash` replay the stored status and response; mismatched `request_hash` returns `409 DUPLICATE_IDEMPOTENCY_KEY`; concurrent duplicate requests synchronize safely via row locking / `ON CONFLICT` handling.

#### 4. Numeric Precision & Frontend Navigation Layout
- Store monetary columns (`selling_price`, `cost_price`, `unit_price`, `unit_cost`, `subtotal`, `tax_amount`, `discount_amount`, `total_amount`) as `NUMERIC(12, 2)`. Perform all monetary calculations in exact decimal / scaled-integer (minor-unit bigint) arithmetic — never raw JavaScript floating-point math.
- Store stock and order quantities as `INTEGER` for MVP stock operations while keeping shared Zod validation and schema migrations cleanly extensible for future fractional quantities.
- Expand the BusinessFlow sidebar into dedicated operational pages (grouped cleanly under BusinessFlow): Categories, Products & Variants, Warehouses & Inventory, Stock Transfers, Customers, Suppliers, Purchase Orders, and Sales Orders.

#### 5. Concurrency & Integrity Controls
- Acquire multiple `inventory` row locks (`SELECT ... FOR UPDATE`) in **deterministic sorted UUID order** (by `(warehouse_id, product_variant_id)` / `id`) during transfers, multi-line order confirmation, and cancellation to prevent deadlocks.
- Enforce `quantity_on_hand >= 0`, `quantity_reserved >= 0`, and `quantity_on_hand >= quantity_reserved` via database `CHECK` constraints, append-only `stock_movements` (`REVOKE UPDATE, DELETE` for `app_runtime`), composite `(company_id, id)` FKs, PostgreSQL `FORCE ROW LEVEL SECURITY`, and `AuditLogsService` recording.

### Reconciled Documentation Gaps & Discrepancies
- Updated `DATABASE.md` §16 (`NUMERIC(12, 3)` quantities -> `INTEGER` MVP quantities), aligned `sales_orders.status` with `BUSINESS_RULES.md` §9 (removing stale `READY_FOR_DELIVERY`), and added `warehouse_id` / `default_warehouse_id` and `idempotency_keys`.
- Reconciled `RBAC_AND_PERMISSIONS.md` with `packages/shared/src/rbac/permissions.ts` (deferring Finance/Invoicing out of MVP, noting `Sales Staff` requires `inventory.warehouse.view` for Sales Order creation, and adding `purchases.order.cancel` alongside `sales.order.cancel`).
- Aligned `DESIGN.md` §4.2 and `ARCHITECTURE.md` §4 with the 8 expanded BusinessFlow pages and `/api/v1/businessflow/...` routing.

### Consequences
- `packages/shared` schemas, `apps/api` Drizzle migration (`0002_businessflow_schema.sql` + inline RLS/triggers/grants), and `seed.ts` (updating `Sales Staff` + `purchases.order.cancel`) must be synchronized before Phase 2 feature implementation.
- Every monetary test and service calculation must verify zero binary floating-point rounding drift.

---

## Decision Management Rules

1. Record significant architecture and product decisions here.
2. Use sequential identifiers: `DECISION-001`, `DECISION-002`, etc.
3. Accepted decisions must be followed by implementation and documentation.
4. If a decision changes, do not silently overwrite its history.
5. Mark the previous decision as `Superseded` and create a new decision referencing it.
6. Keep detailed implementation requirements in their canonical documentation files.
7. This document records *why* a decision was made; it does not replace architecture, database, security, or business-rule specifications.

---

*Last updated: 2026-12-15*