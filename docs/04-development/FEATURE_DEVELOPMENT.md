# FEATURE_DEVELOPMENT.md
# BusinessFlow + RoutePulse — Feature Development Guidelines

## 1. Purpose

This document defines the development standards, feature implementation workflow, coding conventions, module organization, and quality requirements for BusinessFlow + RoutePulse.

All new features, bug fixes, and enhancements must follow these guidelines.

The goal is to maintain:

- Clean and maintainable code.
- Consistent architecture.
- Reusable components.
- Clear separation of responsibilities.
- Secure tenant isolation.
- Consistent API integration.
- Reliable business workflows.
- Testable and scalable modules.

Antigravity must follow these guidelines when generating or modifying project code.

## 2. Development Principles

1. Follow the approved project architecture.
2. Keep modules independent but allow controlled integration.
3. Reuse shared components and utilities.
4. Avoid unnecessary code duplication.
5. Keep business logic separate from presentation logic.
6. Enforce tenant isolation in every tenant-owned operation.
7. Validate inputs on the backend.
8. Handle errors consistently.
9. Write tests for important business logic.
10. Avoid introducing unnecessary dependencies.
11. Prefer simple solutions over premature abstractions.
12. Update relevant documentation when architectural decisions change.

## 3. Project Architecture & Tech Stack

The platform uses a **modular monolith** architecture built with **TypeScript** in a **`pnpm` workspace**:

- **Backend (`apps/api`):** NestJS + Drizzle ORM + PostgreSQL 16 + `pg-boss` + S3/MinIO
- **Frontend (`apps/web`, `packages/ui`):** Next.js (App Router) + React + Tailwind CSS + shadcn/ui + TanStack Query + React Hook Form + Zod
- **Workflow:** GSD (`PROJECT_RULES.md`, `.gsd/SPEC.md`, `.gsd/ROADMAP.md`, `.gsd/STATE.md`)

Main application areas:

- Core Platform
- BusinessFlow
- RoutePulse

Core Platform provides shared infrastructure.

BusinessFlow handles business management operations.

RoutePulse handles delivery and route management operations.

Both modules share:

- Authentication.
- Tenant management.
- Memberships.
- Roles and permissions.
- Shared database infrastructure.
- Common UI components.
- API infrastructure.
- Logging and auditing utilities.

Module-specific business logic must remain within its respective module.

## 4. Feature Development Workflow

Every feature must follow this workflow.

### Step 1: Understand Requirements

Before implementation:

- Verify `.gsd/SPEC.md` is `FINALIZED` and check `.gsd/ROADMAP.md` / `.gsd/STATE.md`.
- Read the relevant PRD section.
- Read the relevant architecture documentation.
- Identify business rules.
- Identify affected modules.
- Identify tenant ownership requirements.
- Identify permissions required.
- Identify dependencies.

Do not begin implementation when important requirements are unclear.

### Step 2: Plan the Implementation

Identify:

- Database changes.
- Backend services.
- API endpoints.
- Frontend components.
- Authorization requirements.
- Validation rules.
- Error scenarios.
- Test cases.

For significant features, prepare an implementation plan before modifying files.

### Step 3: Database Implementation

When database changes are required:

- Follow DATABASE.md.
- Use migrations.
- Add appropriate indexes.
- Add foreign key constraints.
- Add tenant-aware constraints.
- Avoid destructive migrations without explicit justification.
- Preserve existing data where required.

Every tenant-owned entity must follow MULTI_TENANCY.md.

### Step 4: Backend Implementation

Backend implementation should follow this separation:

- Routes: Define API endpoints.
- Controllers: Handle HTTP requests and responses.
- Services: Contain business logic.
- Repositories or data-access layer: Handle database operations where the architecture uses this pattern.
- Validators: Validate incoming requests.
- Middleware: Handle authentication, tenant context, and authorization.
- Policies: Handle resource-level authorization where applicable.

Avoid putting complex business logic inside controllers.

### Step 5: Frontend Implementation

Frontend implementation should:

- Follow DESIGN.md.
- Reuse shared UI components.
- Use consistent page layouts.
- Handle loading states.
- Handle empty states.
- Handle errors.
- Validate user input.
- Respect permission-aware navigation.
- Avoid duplicating backend business rules.

Frontend permission checks must never replace backend authorization.

### Step 6: API Integration

Frontend and backend communication must follow API.md.

Requirements:

- Use the centralized API client.
- Handle authentication consistently.
- Handle API errors consistently.
- Validate response data where appropriate.
- Avoid duplicate API requests.
- Handle expired sessions.
- Refresh authentication securely.
- Preserve tenant context.

### Step 7: Testing

Every feature must have appropriate tests.

Depending on the feature, include:

- Unit tests.
- Integration tests.
- API tests.
- Authorization tests.
- Tenant isolation tests.
- Frontend component tests.
- End-to-end tests.

### Step 8: Review and Documentation

Before completing a feature:

- Review changed files.
- Check for duplicated logic.
- Check security requirements.
- Check tenant isolation.
- Check permissions.
- Run relevant tests.
- Update documentation where necessary.

## 5. Module Organization

Use feature-based organization.

Suggested structure:

```text
apps/
├── api/                         # NestJS modular monolith
│   └── src/
│       ├── modules/
│       │   ├── auth/
│       │   ├── companies/
│       │   ├── users/
│       │   ├── memberships/
│       │   ├── roles/
│       │   ├── products/
│       │   ├── inventory/
│       │   ├── sales/
│       │   ├── purchases/
│       │   ├── customers/
│       │   ├── suppliers/
│       │   └── routepulse/      # drivers, vehicles, deliveries, assignments, routes (Phase 2)
│       ├── common/              # guards, decorators, middleware, filters, tenant context
│       └── infrastructure/      # drizzle/db, pg-boss, s3-storage, mail, outbox
│
└── web/                         # Next.js App Router
    └── src/
        ├── app/
        ├── modules/
        │   ├── core/
        │   ├── businessflow/
        │   └── routepulse/
        ├── components/
        ├── hooks/
        ├── services/
        └── lib/

packages/
├── ui/                          # Shared Tailwind + shadcn/ui design system
└── shared/                      # Shared Zod schemas, DTO types, enums
```
*(Note: `finance/` is deferred to Phase 2 per `PRD.md`.)*

The exact folder structure must remain consistent with the approved technology stack and architecture.

Do not create additional architectural layers without a clear requirement.

## 6. Coding Standards

### General

- Use descriptive names.
- Keep functions focused.
- Avoid unnecessarily large files.
- Avoid deeply nested conditions.
- Remove unused imports and variables.
- Avoid duplicated business logic.
- Use consistent formatting.
- Prefer explicit types over unnecessary use of any.
- Follow the project's configured linting and formatting rules.

### Naming Conventions

| Element | Convention |
|---|---|
| Components | PascalCase |
| Variables | camelCase |
| Functions | camelCase |
| Classes | PascalCase |
| Constants | UPPER_SNAKE_CASE |
| Database Tables | snake_case |
| Database Columns | snake_case |
| API Endpoints | kebab-case |
| Types and Interfaces | PascalCase |

Follow existing framework conventions where they differ.

## 7. Multi-Tenancy Requirements

Tenant isolation is mandatory.

Every tenant-owned operation must:

- Establish an authorized tenant context.
- Verify active membership.
- Enforce tenant ownership.
- Scope database queries to the current tenant.
- Validate relationships between tenant-owned records.
- Prevent cross-tenant access.

Never trust tenant IDs supplied by frontend requests without backend authorization.

All background jobs must receive an explicit tenant context.

Refer to MULTI_TENANCY.md.

## 8. Authorization Requirements

Every protected operation must enforce backend authorization.

Requirements:

- Check required permissions.
- Check resource ownership.
- Check tenant membership.
- Check resource assignment where applicable.
- Deny access by default.
- Prevent privilege escalation.

Frontend permission checks should only control UI visibility and available actions.

Refer to RBAC_AND_PERMISSIONS.md.

## 9. Database Development Standards

- Use database migrations.
- Use appropriate primary keys and foreign keys.
- Use tenant-aware unique constraints.
- Use composite foreign keys where required.
- Add indexes for frequently queried columns.
- Avoid unnecessary indexes.
- Use transactions for multi-step business operations.
- Maintain data consistency.
- Avoid deleting historical financial or inventory records without an approved business rule.
- Use audit records for important operations.

Refer to DATABASE.md.

## 10. API Development Standards

- Follow REST conventions.
- Use consistent response structures.
- Use appropriate HTTP status codes.
- Validate all incoming data.
- Apply authentication middleware.
- Apply tenant context middleware.
- Apply authorization middleware.
- Handle errors centrally.
- Document new endpoints.
- Avoid exposing internal implementation details.

Refer to API.md.

## 11. Business Logic Requirements

Business rules must be implemented in the backend.

Examples:

### Products

- Validate product information.
- Validate SKU uniqueness within the tenant.
- Validate product variants.
- Maintain valid default variant rules.
- Prevent invalid variant operations.

### Inventory

- Track stock movements.
- Validate stock adjustments.
- Maintain warehouse ownership.
- Use transactions for stock operations.

### Sales

- Validate order items.
- Validate product availability where required.
- Calculate totals on the backend.
- Maintain valid order status transitions.

### Purchases

- Validate supplier relationships.
- Maintain purchase item consistency.
- Record goods received.
- Update inventory through approved workflows.

### RoutePulse

- Validate delivery eligibility.
- Validate driver assignments.
- Validate vehicle availability.
- Maintain delivery status transitions.
- Record delivery history.
- Validate proof-of-delivery submissions.

Business rules must not be duplicated inconsistently across frontend and backend.

## 12. Error Handling

Use centralized error handling.

Requirements:

- Return consistent API errors.
- Use meaningful messages.
- Avoid exposing stack traces in production.
- Handle validation errors separately.
- Handle authentication failures.
- Handle authorization failures.
- Handle missing resources.
- Log unexpected server errors.

The frontend must display understandable feedback.

## 13. Logging and Auditing

Use structured logging.

Important events should include:

- Authentication events.
- Tenant membership changes.
- Role and permission changes.
- Product changes.
- Inventory adjustments.
- Sales operations.
- Purchase operations.
- Financial operations.
- Delivery assignments.
- Delivery status changes.

Do not log passwords, access tokens, refresh tokens, or sensitive credentials.

Audit records must preserve the required actor, tenant, action, resource, and timestamp information.

## 14. Testing Requirements

### Unit Tests

Test isolated business logic and utilities.

### Integration Tests

Test interactions between services and the database.

### API Tests

Test request validation, responses, authentication, and authorization.

### Tenant Isolation Tests

Verify that one tenant cannot access another tenant's records.

### Frontend Tests

Test important components, forms, navigation, and permission-aware UI.

### End-to-End Tests

Test important user workflows from beginning to end.

Critical business and security rules must have automated tests.

## 15. Dependency Management

- Use established libraries where practical.
- Avoid unnecessary dependencies.
- Check compatibility before installing packages.
- Keep dependency versions controlled.
- Avoid introducing multiple libraries for the same responsibility.
- Document important architectural dependencies.

## 16. Antigravity Implementation Rules

When implementing features, Antigravity must:

1. Read AGENTS.md before starting work.
2. Read the relevant project documentation.
3. Inspect the existing code before modifying it.
4. Follow the approved architecture.
5. Reuse existing components and utilities.
6. Avoid replacing working implementations unnecessarily.
7. Never invent undocumented business rules.
8. Ask for clarification when important requirements are ambiguous.
9. Implement backend validation and authorization.
10. Enforce tenant isolation.
11. Add or update tests.
12. Run relevant checks after implementation.
13. Report changed files and implementation details.
14. Report tests executed and any remaining issues.
15. Update documentation when required.

Do not claim a feature is complete if required tests or validations have not been performed.

## 17. Definition of Done

A feature is complete only when:

- Requirements are implemented.
- Business rules are enforced.
- Database changes are migrated successfully.
- APIs are implemented and documented.
- UI follows the design system.
- Authentication and authorization are enforced.
- Tenant isolation is maintained.
- Appropriate tests pass.
- Loading, empty, and error states are handled.
- No known critical security issue remains.
- Relevant documentation is updated.

## 18. Non-Negotiable Principles

- Follow the approved architecture.
- Maintain modular boundaries.
- Keep business logic in the backend.
- Never bypass tenant isolation.
- Never rely exclusively on frontend authorization.
- Use database migrations.
- Write tests for critical functionality.
- Avoid unnecessary complexity.
- Maintain consistent coding standards.
- Keep documentation synchronized with implementation.