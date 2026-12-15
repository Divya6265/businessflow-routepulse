# ARCHITECTURE.md

# BusinessFlow + RoutePulse – System Architecture

| Property | Value |
|---|---|
| Project | BusinessFlow + RoutePulse |
| Architecture Style | Modular Monolith (`pnpm` workspace) |
| Application Type | Multi-tenant SaaS |
| Backend Stack | NestJS + TypeScript + Drizzle ORM |
| Frontend Stack | Next.js (App Router) + Tailwind CSS + shadcn/ui |
| Database Strategy | PostgreSQL 16 (Shared Database, Shared Schema) |
| Tenant Isolation | `company_id` + Composite FKs + PostgreSQL RLS |
| API Architecture | REST API (`/api/v1`) + OpenAPI/Swagger |
| Document Version | 1.1 |
| Status | Approved (MVP Architecture) |

---

# 1. Architecture Overview

BusinessFlow + RoutePulse is a unified, multi-tenant SaaS platform combining business management and delivery management capabilities.

The platform consists of three major architectural areas:

1. Core Platform – Shared functionality used across the application.
2. BusinessFlow – Business management and operational workflows.
3. RoutePulse – Delivery and logistics management.

Both business modules operate within a single application and share common infrastructure.

The initial architecture will follow a Modular Monolith approach.

## 1.1 Architecture Goals

- Maintain clear boundaries between business modules.
- Support multiple independent companies.
- Ensure strict tenant data isolation.
- Avoid unnecessary duplication of functionality.
- Support reliable business transactions.
- Maintain consistent authentication and authorization.
- Allow modules to evolve independently.
- Keep the architecture simple enough for a personal project.
- Allow future expansion without requiring a complete rewrite.

# 2. High-Level System Architecture

The application will follow a layered architecture.

## 2.1 Architectural Layers

### Presentation Layer
Responsible for user interaction.

Components:
- Web application.
- Company dashboard.
- BusinessFlow interface.
- RoutePulse interface.
- Administrative interface.
- Driver interface.

### API Layer
Responsible for handling client requests.

Components:
- API controllers.
- Request validation.
- Authentication middleware.
- Authorization guards.
- Tenant context resolution.
- Error handling.

### Application Layer
Responsible for executing application use cases.

Components:
- Application services.
- Use case orchestration.
- Module communication.
- Transaction coordination.

### Domain Layer
Responsible for business rules.

Components:
- Domain entities.
- Business validations.
- Domain services.
- Business state transitions.
- Domain events where required.

### Infrastructure Layer
Responsible for external and technical dependencies.

Components:
- Database access.
- File storage.
- Notifications.
- Background jobs.
- Logging.
- External integrations.

# 3. Core Platform Architecture

The Core Platform provides functionality shared by BusinessFlow and RoutePulse.

## 3.1 Core Modules

### Authentication
- User registration.
- User login.
- Logout.
- Password management.
- Session management.
- Authentication verification.

### Company Management
- Company registration.
- Company profile.
- Company settings.
- Company status.
- Company switching.

### User Management
- User profiles.
- User invitations.
- Company membership.
- Membership status.
- User management.

### Role and Permission Management
- Role creation.
- Permission definitions.
- Role-permission mapping.
- User role assignments.
- Permission verification.

### Tenant Context
- Resolve the active company.
- Validate company membership.
- Provide tenant context to application modules.
- Prevent unauthorized cross-company access.

### Audit Logging
- Record important business operations.
- Track user actions.
- Record relevant changes.
- Associate actions with company and user context.

### Notifications
- Shared notification infrastructure.
- In-app notifications.
- Email notifications when configured.
- Background notification processing.

# 4. BusinessFlow Architecture

BusinessFlow owns business management functionality.

Its internal modules should remain logically independent.

## 4.1 Product Management
Responsibilities:
- Product creation and editing.
- Product categories.
- Product variants.
- SKU management.
- Default variant management.
- Product status.

## 4.2 Inventory Management
Responsibilities:
- Warehouse management.
- Stock tracking.
- Stock movements.
- Stock adjustments.
- Inventory transfers.
- Stock availability.
- Low-stock monitoring.

## 4.3 Customer Management
Responsibilities:
- Customer profiles.
- Customer contact details.
- Customer addresses.
- Customer history.

## 4.4 Supplier Management
Responsibilities:
- Supplier profiles.
- Supplier contact details.
- Supplier history.

## 4.5 Purchase Management
Responsibilities:
- Purchase orders (with optional `default_warehouse_id`).
- Purchase order items (`NUMERIC(12, 2)` costs and integer MVP quantities).
- Purchase status lifecycle (`DRAFT`, `CONFIRMED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELLED`).
- Receiving goods with per-receipt `warehouse_id` specification/override and `Idempotency-Key` safety.
- Inventory updates resulting from purchases inside the same transaction.

## 4.6 Sales Management
Responsibilities:
- Sales orders (with required company-owned `warehouse_id`).
- Sales order items (`NUMERIC(12, 2)` decimal-safe pricing and integer MVP quantities).
- Order status (`DRAFT`, `CONFIRMED`, `PROCESSING`, `PARTIALLY_DELIVERED`, `DELIVERED`, `CANCELLED`).
- Order confirmation (transactional stock reservation with deterministic sorted UUID locking and `Idempotency-Key` safety).
- Order cancellation (atomic reservation release).
- Sales history.
- Delivery eligibility.

## 4.7 Reporting & Shared Cross-Cutting Guarantees
Responsibilities:
- Operational BusinessFlow KPI summaries (Phase 4; Finance/Invoicing deferred post-MVP).
- REST endpoints exposed under `/api/v1/businessflow/...` with `X-Company-Id` tenant resolution + session fallback (`DECISION-008`).
- Shared RLS-protected `idempotency_keys` persistence for critical mutating operations.

# 5. RoutePulse Architecture

RoutePulse owns delivery and logistics functionality.

## 5.1 Driver Management
Responsibilities:
- Driver profiles.
- Driver contact information.
- Driver availability.
- Driver status.

## 5.2 Vehicle Management
Responsibilities:
- Vehicle registration.
- Vehicle information.
- Vehicle availability.
- Vehicle status.

## 5.3 Route Management
Responsibilities:
- Route creation.
- Route stops.
- Stop sequencing.
- Route assignment.
- Route status.

## 5.4 Delivery Management
Responsibilities:
- Delivery creation.
- Sales order references.
- Delivery items.
- Delivery scheduling.
- Delivery status.
- Delivery history.

## 5.5 Assignment Management
Responsibilities:
- Driver assignments.
- Vehicle assignments.
- Assignment status.
- Assignment conflict validation.

## 5.6 Delivery Tracking
Responsibilities:
- Delivery progress.
- Successful deliveries.
- Failed deliveries.
- Partial deliveries.
- Delivery exceptions.

## 5.7 Proof of Delivery
Responsibilities:
- Delivery confirmation.
- Recipient details.
- Delivery notes.
- Supporting images or documents.
- Delivery completion records.

## 5.8 Reporting
Responsibilities:
- Delivery reports.
- Driver performance.
- Delivery completion reports.
- Failed delivery reports.

# 6. Module Boundaries and Communication

BusinessFlow and RoutePulse must maintain separate business responsibilities.

A module must not directly manipulate another module's internal business logic or repositories.

## 6.1 Module Ownership

BusinessFlow owns:
- Products.
- Product variants.
- Customers.
- Suppliers.
- Sales orders.
- Purchase orders.
- Inventory.

RoutePulse owns:
- Drivers.
- Vehicles.
- Routes.
- Deliveries.
- Delivery assignments.
- Proof of delivery.

Core Platform owns:
- Users.
- Companies.
- Memberships.
- Roles.
- Permissions.
- Shared platform services.

## 6.2 Module Communication Rules

- Use defined application interfaces for cross-module operations.
- Avoid direct access to another module's internal repositories.
- Avoid duplicating business entities.
- Use database transactions for operations within a module.
- Use reliable event handling for cross-module workflows when necessary.
- Make event processing idempotent.
- Document cross-module dependencies.

# 7. BusinessFlow and RoutePulse Integration

The primary integration workflow is Sales Order to Delivery.

## 7.1 Expected Workflow

1. A customer places an order.
2. BusinessFlow creates a sales order.
3. The sales order is confirmed.
4. BusinessFlow determines delivery eligibility.
5. RoutePulse receives a request to create a delivery.
6. RoutePulse creates a delivery referencing the original sales order.
7. Delivery items reference the relevant sales order items.
8. A delivery manager assigns a driver and vehicle.
9. The driver receives the assignment.
10. The driver updates delivery progress.
11. The driver records proof of delivery.
12. RoutePulse records the delivery outcome.
13. BusinessFlow receives the relevant delivery status.

## 7.2 Integration Rules

- A delivery must reference a valid sales order.
- Sales order and delivery must belong to the same company.
- Delivery creation must not duplicate existing deliveries unintentionally.
- Partial deliveries must be supported according to business rules.
- Delivery cancellation must follow defined rules.
- Delivery status updates must be reliable.
- Historical sales order information must be preserved.
- Failed integration operations must be recoverable.

## 7.3 Integration Mechanism

Modules communicate through **typed internal NestJS application services** (calling across module boundaries inside a shared database transaction when immediate consistency is required, such as checking sales order eligibility before creating a delivery).

For asynchronous side effects and reliable cross-module updates (such as notifications or status synchronization), use a **PostgreSQL transactional outbox** table processed by **`pg-boss`** with idempotent handlers.

Do not introduce a distributed message broker (e.g., Kafka, RabbitMQ) or Redis for MVP.

Detailed cross-module workflows are maintained in [INTEGRATION_FLOWS.md](../06-integrations/INTEGRATION_FLOWS.md).

# 8. Multi-Tenant Architecture

The application will use a shared PostgreSQL database and shared schema.

Each company will have logically isolated data.

## 8.1 Tenant Identification

Every tenant-owned record must be associated with a company using company_id.

Example:

Company A:
- Products.
- Inventory.
- Customers.
- Suppliers.
- Sales orders.
- Deliveries.

Company B:
- Products.
- Inventory.
- Customers.
- Suppliers.
- Sales orders.
- Deliveries.

Both companies use the same database infrastructure but must never access each other's records.

## 8.2 Tenant Isolation Rules

1. Resolve tenant context from authenticated user membership.
2. Never trust company_id supplied by the frontend.
3. Validate company membership before processing requests.
4. Apply tenant filtering in the backend data access layer.
5. Enforce company consistency in database relationships.
6. Use appropriate composite foreign keys and unique constraints.
7. Evaluate PostgreSQL Row-Level Security as additional protection.
8. Test cross-tenant access attempts.
9. Ensure background jobs preserve tenant context.
10. Ensure file access is tenant-aware.

Detailed rules will be maintained in MULTI_TENANCY.md.

# 9. Authentication and Authorization Architecture

Authentication and authorization will be handled by the Core Platform.

## 9.1 Authentication

- Users authenticate using the selected authentication mechanism.
- Authenticated users receive access to authorized application resources.
- Sessions must be managed securely.
- Sensitive authentication operations must be protected.

## 9.2 Authorization

Authorization will use company membership, roles and permissions.

The authorization process must consider:

- Authenticated user.
- Active company.
- Company membership.
- Assigned role.
- Required permission.
- Resource ownership.

Frontend permissions are only for user experience. Backend authorization is mandatory.

Detailed security rules will be maintained in AUTHENTICATION_SECURITY.md.

# 10. Frontend Architecture

The frontend will follow a modular feature-based structure.

Conceptual structure (`apps/web` + `packages/ui`):

```text
apps/web/src/
├── app/
├── modules/
│   ├── core/
│   ├── businessflow/
│   │   ├── products/
│   │   ├── inventory/
│   │   ├── customers/
│   │   ├── suppliers/
│   │   ├── sales/
│   │   └── purchases/
│   └── routepulse/
│       ├── drivers/
│       ├── vehicles/
│       ├── deliveries/
│       └── assignments/
├── components/
├── hooks/
├── services/
└── lib/

packages/ui/                 # Shared Tailwind + shadcn/ui components & tokens
```

## 10.1 Frontend Rules

- Organize features by business domain.
- Keep reusable UI components separate.
- Avoid duplicating shared functionality.
- Keep API communication inside appropriate services.
- Maintain consistent form validation.
- Handle loading, success and error states.
- Enforce permissions in the UI for appropriate navigation and actions.
- Never rely on frontend checks for security.

# 11. Backend Architecture

The backend will follow a modular, layered structure.

Conceptual structure (`apps/api`, NestJS modular monolith):

```text
apps/api/src/
├── modules/
│   ├── auth/
│   ├── companies/
│   ├── users/
│   ├── memberships/
│   ├── roles/
│   ├── businessflow/
│   └── routepulse/
├── common/
│   ├── guards/
│   ├── middleware/
│   ├── decorators/
│   ├── exceptions/
│   └── utilities/
└── infrastructure/
    ├── database/           # Drizzle client, schema, migrations, RLS helpers
    ├── storage/            # S3/MinIO signed URL & file adapter
    ├── notifications/
    └── background-jobs/    # pg-boss workers & transactional outbox
```

## 11.1 Backend Responsibilities

Controllers:
- Handle HTTP requests.
- Validate request contracts.
- Return appropriate responses.

Application Services:
- Execute application use cases.
- Coordinate business operations.
- Manage module interactions.

Domain:
- Maintain business rules.
- Validate state transitions.
- Protect domain invariants.

Repositories:
- Handle data access.
- Apply tenant-scoped queries.
- Persist domain data.

Infrastructure:
- Handle external dependencies.
- Manage database connections.
- Manage file storage.
- Process background jobs.

## 11.2 Backend Rules

- Keep controllers thin.
- Keep business logic outside controllers.
- Validate all external inputs.
- Enforce tenant isolation.
- Use transactions where necessary.
- Use consistent error responses.
- Avoid unnecessary abstractions.

# 12. Database Architecture

PostgreSQL will be the primary database.

## 12.1 Database Principles

- Shared database.
- Shared schema.
- company_id-based tenant isolation.
- Foreign key constraints.
- Appropriate indexes.
- Composite constraints where necessary.
- Version-controlled migrations.
- Decimal types for financial values.
- UTC timestamps.
- Transactional consistency.
- Historical record preservation.

## 12.2 Data Ownership

Core Platform:
- Users.
- Companies.
- Memberships.
- Roles.
- Permissions.

BusinessFlow:
- Products.
- Variants.
- Categories.
- Warehouses.
- Inventory.
- Customers.
- Suppliers.
- Sales orders.
- Purchase orders.

RoutePulse:
- Drivers.
- Vehicles.
- Routes.
- Deliveries.
- Assignments.
- Proof of delivery.

Detailed entity relationships will be maintained in DATABASE.md.

# 13. Shared Infrastructure

The platform will provide shared infrastructure services.

## 13.1 Database
Centralized PostgreSQL persistence.

## 13.2 File Storage
Used for:
- Product images.
- Company documents.
- Delivery evidence.
- Proof of delivery.

## 13.3 Notifications
Used for:
- Order notifications.
- Delivery updates.
- Assignment notifications.
- System notifications.

## 13.4 Background Jobs
Used for:
- Notification processing.
- Asynchronous integrations.
- Report generation.
- Retryable operations.

## 13.5 Logging and Monitoring
Used for:
- Application errors.
- Operational logs.
- Performance monitoring.
- Security events.

# 14. API Architecture

The application will expose REST APIs.

## 14.1 API Principles

- Use consistent endpoint naming.
- Use appropriate HTTP methods.
- Validate requests.
- Apply authentication and authorization.
- Enforce tenant isolation.
- Use consistent response structures.
- Implement pagination and filtering.
- Handle errors consistently.
- Version APIs when necessary.

Example endpoint organization:

/api/v1/auth/
/api/v1/companies/
/api/v1/users/
/api/v1/businessflow/products/
/api/v1/businessflow/inventory/
/api/v1/businessflow/sales/
/api/v1/routepulse/drivers/
/api/v1/routepulse/vehicles/
/api/v1/routepulse/deliveries/

Detailed endpoint definitions will be maintained in API.md.

# 15. Deployment Architecture

The initial application will use a simple deployment architecture.

Components:
- Frontend application.
- Backend API.
- PostgreSQL database.
- File storage.
- Background job processor.

The application should initially be deployable without requiring microservices or complex infrastructure.

Future infrastructure expansion may include:
- Dedicated background workers.
- Separate caching infrastructure.
- Independent scaling of application components.
- External integration services.

# 16. Testing Architecture

Testing must cover individual modules and cross-module workflows.

Unit Tests:
- Business rules.
- Service logic.
- Domain validations.

Integration Tests:
- Database operations.
- Repository behavior.
- Tenant isolation.
- Module communication.

End-to-End Tests:
- Authentication.
- Company switching.
- Product management.
- Sales workflows.
- Delivery workflows.
- Sales-to-delivery integration.

Security Tests:
- Cross-company access attempts.
- Unauthorized operations.
- Permission enforcement.
- Resource ownership validation.

# 17. Architectural Constraints

The following constraints must be respected throughout development:

1. Use a modular monolith for the initial implementation.
2. Keep Core Platform, BusinessFlow and RoutePulse responsibilities separate.
3. Do not introduce microservices unnecessarily.
4. Do not duplicate shared business entities.
5. Do not bypass tenant isolation.
6. Do not trust frontend-provided tenant identifiers.
7. Do not place business logic inside controllers.
8. Do not allow uncontrolled cross-module database access.
9. Use database constraints to protect data integrity.
10. Use transactions for critical business operations.
11. Maintain consistent API contracts.
12. Maintain automated test coverage for critical workflows.
13. Document significant architectural changes.

# 18. Future Extensibility

The architecture should allow future features without requiring major structural changes.

Potential extensions:
- Advanced route optimization.
- Real-time GPS tracking.
- Mobile driver application.
- Advanced analytics.
- Accounting integration.
- External payment integration.
- Subscription management.
- Third-party logistics integrations.
- Advanced notification channels.

These features are not mandatory for the initial MVP.

# 19. Resolved Architectural Decisions (MVP)

| Area | Finalized MVP Decision |
|---|---|
| Monorepo & Tooling | `pnpm` workspaces, TypeScript (`strict: true`) |
| Frontend Stack | Next.js (App Router) + React + Tailwind CSS + shadcn/ui + TanStack Query + React Hook Form + Zod |
| Backend Stack | NestJS + Drizzle ORM + Zod / class-validator + OpenAPI/Swagger |
| Database | PostgreSQL 16 (Shared DB, Shared Schema, `company_id`) |
| Auth & Sessions | Email/Password + Argon2id + 15m JWT access token (memory) + rotating opaque refresh token (`HttpOnly` cookie) |
| Tenant Isolation | NestJS tenant context + Drizzle query scoping + Composite FKs + PostgreSQL RLS (`SET LOCAL app.current_company_id`) |
| Cross-Module Comms | Internal NestJS application services + PostgreSQL transactional outbox |
| File Storage | S3-compatible object storage (MinIO locally, S3/R2 in prod) via backend-authorized signed URLs |
| Background Jobs | `pg-boss` (PostgreSQL-backed queue) |
| Caching | None for MVP (evaluate Redis only when metrics require it) |
| Deployment | Docker Compose locally; single-deployable backend API + Next.js web app + managed PostgreSQL |

# 20. Architecture Change Management

Significant architectural changes must be documented.

For each major decision:
- Describe the problem.
- Document the considered alternatives.
- Explain the chosen approach.
- Record the reasoning.
- Identify affected modules.
- Update relevant architecture documentation.

Use DECISIONS.md to maintain important Architecture Decision Records (ADRs).

