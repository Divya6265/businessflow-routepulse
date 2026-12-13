# AGENTS.md
# BusinessFlow + RoutePulse — AI Agent Instructions

## 1. Project Overview

You are working on BusinessFlow + RoutePulse, a multi-tenant SaaS platform combining business management and delivery operations.

The application follows a **modular monolith architecture** with a shared PostgreSQL database and shared schema.

The application contains three major areas:

1. Core Platform
2. BusinessFlow
3. RoutePulse

Your responsibility is to implement features while preserving architecture, security, data integrity, and maintainability.

Do not introduce architectural changes without discussing and documenting the reason.

---

## 2. Mandatory Documentation

Before implementing any feature, read the relevant documentation.

| Document | Purpose |
|---|---|
| `README.md` | Project overview and navigation |
| `PROJECT_RULES.md` | Canonical GSD workflow and commit rules |
| `docs/04-development/SETUP.md` | Development environment setup |
| `docs/01-product/PRD.md` | Product requirements |
| `docs/01-product/BUSINESS_RULES.md` | Business behavior and constraints |
| `docs/02-architecture/ARCHITECTURE.md` | System architecture |
| `docs/02-architecture/DATABASE.md` | Database design |
| `docs/02-architecture/API.md` | API conventions |
| `docs/02-architecture/MULTI_TENANCY.md` | Tenant isolation (`company_id`) |
| `docs/02-architecture/RBAC_AND_PERMISSIONS.md` | Roles and permissions |
| `docs/03-design/DESIGN.md` | UI/UX standards and design tokens |
| `docs/04-development/FEATURE_DEVELOPMENT.md` | Feature implementation standards |
| `docs/05-security/AUTHENTICATION_SECURITY.md` | Auth, sessions, and token security |
| `docs/06-integrations/INTEGRATION_FLOWS.md` | Cross-module and storage/notification workflows |
| `docs/07-quality/TESTING_STRATEGY.md` | Testing pyramid and mandatory security checks |
| `.gsd/SPEC.md` | Active specification (must be `FINALIZED` before coding) |

If a referenced document does not exist yet, do not assume its contents. Continue only when the missing information is not essential to the task.

If requirements conflict, identify the conflict and ask for clarification rather than silently choosing an interpretation.

---

## 3. Architecture Rules

### Modular Monolith

- Keep the application in a single deployable codebase unless explicitly approved otherwise.
- Organize code by business domain and module.
- Maintain clear boundaries between Core Platform, BusinessFlow, and RoutePulse.
- Avoid unnecessary microservices.
- Avoid circular module dependencies.
- Do not access another module's internal implementation directly when a defined interface is available.

### Module Responsibilities

**Core Platform**
- Authentication.
- Companies.
- Memberships.
- Roles and permissions.
- Tenant context.
- Audit logs.
- Notifications.

**BusinessFlow**
- Products.
- Product variants.
- Categories.
- Inventory.
- Warehouses.
- Customers.
- Suppliers.
- Sales.
- Purchases.

**RoutePulse**
- Drivers.
- Vehicles.
- Deliveries.
- Routes.
- Assignments.
- Tracking.
- Proof of delivery.

### Cross-Module Communication

- Use explicit application services or module interfaces.
- Keep cross-module workflows consistent.
- Do not duplicate business records unnecessarily.
- Use transactions and idempotency for operations that may be retried.
- Use an outbox pattern if reliable asynchronous event delivery is introduced.

---

## 4. Multi-Tenancy and Security — Highest Priority

The platform uses shared-database, shared-schema multi-tenancy.

**Every company-owned record must be isolated by `company_id`.**

Follow these mandatory rules:

1. Never trust a company ID supplied by the frontend.
2. Resolve the active company from the authenticated user's authorized membership.
3. Enforce tenant authorization in the backend.
4. Scope every company-owned data query to the authorized tenant.
5. Validate tenant ownership when connecting related records.
6. Prevent cross-tenant foreign-key relationships.
7. Do not expose another company's records through APIs, search, exports, reports, or background jobs.
8. Treat uploaded files and object storage paths as tenant-owned resources where applicable.
9. Apply tenant context to background jobs and scheduled tasks.
10. Write tests for cross-tenant access attempts.

If PostgreSQL Row-Level Security is enabled, ensure tenant context is established safely within database transactions and is compatible with connection pooling.

Never disable tenant checks to make a feature work.

---

## 5. Database Rules

- Follow `DATABASE.md`.
- Use migrations for all schema changes.
- Define appropriate primary keys and foreign keys.
- Add indexes for important query patterns.
- Add unique constraints where required.
- Use database transactions for multi-record business operations.
- Prevent invalid states through database constraints wherever practical.
- Avoid N+1 queries.
- Do not perform destructive schema changes without reviewing their impact.
- Preserve historical transaction data.

All company-owned tables must follow the documented tenant ownership strategy.

Never use a migration as a workaround for broken business logic.

---

## 6. Business Logic Rules

- Follow `BUSINESS_RULES.md`.
- Keep business logic out of UI components.
- Validate all business operations on the backend.
- Do not trust frontend validation.
- Enforce valid status transitions.
- Preserve transaction snapshots where historical accuracy matters.
- Make important operations auditable.
- Handle duplicate submissions and retries safely.

### Product Variant Rules

For products that require variants:

- Exactly one active variant must be the default.
- An inactive variant cannot be the default.
- Deleting or deactivating the current default requires a valid replacement in the same operation.
- The database and backend must protect against concurrent changes that could produce invalid default states.

Never allow a product to end up without a valid default variant.

### Inventory Rules

- Record stock changes through auditable stock movements.
- Do not silently overwrite stock quantities.
- Apply appropriate transactional and concurrency controls.
- Respect stock reservation and availability rules.
- Do not create or destroy stock through warehouse transfers.

### Sales and Delivery Rules

- Preserve the relationship between sales orders and deliveries.
- Validate order eligibility before creating a delivery.
- Avoid duplicate deliveries from retried requests.
- Validate driver and vehicle ownership.
- Ensure delivery outcomes are reflected consistently in BusinessFlow.

---

## 7. API Development Rules

- Follow `API.md`.
- Use consistent request and response structures.
- Validate incoming data.
- Apply authentication and authorization.
- Apply tenant scoping.
- Return appropriate HTTP status codes.
- Use consistent error responses.
- Avoid exposing internal implementation details.
- Document new or modified endpoints.

Never rely on frontend route protection as the only security layer.

---

## 8. Frontend and UI Rules

- Follow `DESIGN.md`.
- Use shared UI components.
- Maintain consistent spacing, typography, and status indicators.
- Support responsive layouts.
- Provide loading, empty, error, and success states.
- Confirm destructive actions.
- Show only actions the user is authorized to perform.
- Do not expose unauthorized data in client-side state.

Keep presentation components separate from business logic and data access.

---

## 9. Authentication and Authorization

- Authenticate users before accessing protected resources.
- Verify active company membership.
- Enforce role and permission checks on protected operations.
- Handle expired sessions securely.
- Prevent unauthorized company switching.
- Do not expose secrets or sensitive authentication data.
- Avoid logging passwords, tokens, or secrets.

---

## 10. Code Quality Standards

Write code that is:

- Readable.
- Maintainable.
- Modular.
- Testable.
- Consistent with existing project conventions.

Additional requirements:

1. Prefer clear names over abbreviations.
2. Keep functions focused.
3. Avoid unnecessary abstraction.
4. Avoid duplicated business logic.
5. Handle errors explicitly.
6. Avoid unnecessary dependencies.
7. Remove unused code.
8. Avoid unexplained hardcoded values.
9. Follow the configured linting and formatting rules.
10. Use strict typing where supported by the chosen stack.

Follow existing project conventions instead of introducing a different style for every feature.

---

## 11. Testing Requirements

Every new feature must include appropriate tests.

### Unit Tests

Test:
- Business rules.
- Validation.
- Calculations.
- Service logic.
- Status transitions.

### Integration Tests

Test:
- Database operations.
- API behavior.
- Authorization.
- Tenant isolation.
- Module interactions.

### End-to-End Tests

Test important user workflows across modules.

### Mandatory Security Tests

Verify that:

- Company A cannot access Company B's records.
- Company A cannot update Company B's records.
- Company A cannot delete Company B's records.
- Users cannot bypass permissions through direct API calls.
- Changing frontend-supplied identifiers cannot bypass authorization.

Do not consider a feature complete merely because its UI works.

---

## 12. Git and Change Management

- Follow the GSD commit convention in `PROJECT_RULES.md`: one task = one commit using `type(phase-N): description` (verify with `git log -1 --oneline`).
- Make focused changes.
- Avoid unrelated refactoring.
- Do not overwrite user changes without permission.
- Review modified files before completing a task.
- Do not commit secrets, local environment files, or generated artifacts unnecessarily.

---

## 13. Documentation Maintenance

Update documentation whenever implementation changes affect:

- Architecture.
- Database structure.
- API contracts.
- Business rules.
- Module integration.
- Environment setup.
- UI/UX behavior.

Do not leave documentation describing behavior that the implementation no longer supports.

---

## 14. AI Agent Working Process

Development follows **GSD (`PROJECT_RULES.md`)** as the single active workflow (`SPEC → PLAN → EXECUTE → VERIFY → COMMIT`):

- **Planning Lock:** No implementation code until `.gsd/SPEC.md` has `Status: FINALIZED`.
- **State Persistence:** Update `.gsd/STATE.md` and `.gsd/ROADMAP.md` as tasks and waves complete.

For every implementation task, follow these steps:

### Step 1: Understand
Read the relevant documentation and inspect the existing implementation.

### Step 2: Plan
Identify:
- Requirements.
- Affected modules.
- Database changes.
- API changes.
- UI changes.
- Security implications.
- Tests required.

### Step 3: Implement
Make the smallest complete change that satisfies the requirements.

### Step 4: Validate
Run:
- Relevant tests.
- Type checks.
- Linting.
- Build checks.

### Step 5: Review
Check:
- Tenant isolation.
- Authorization.
- Business rule compliance.
- Error handling.
- Regression risks.

### Step 6: Report
Summarize:
- What was implemented.
- Files changed.
- Database or migration changes.
- Tests executed and their results.
- Known limitations.
- Remaining decisions.

Do not claim tests passed unless they were actually executed successfully.

---

## 15. Important Restrictions

Never:

- Bypass tenant isolation.
- Trust frontend authorization.
- Hardcode production secrets.
- Introduce unnecessary microservices.
- Mix module responsibilities without justification.
- Skip database migrations.
- Ignore business rules.
- Silently change API contracts.
- Delete historical business records without an approved policy.
- Implement unresolved business decisions by guessing.
- Mark incomplete work as completed.

When a requirement is unclear or conflicts with existing architecture, explain the issue and request clarification before making a risky decision.

---

## 16. Final Objective

Build BusinessFlow + RoutePulse as a secure, maintainable, modular, multi-tenant SaaS platform.

Every implementation must prioritize:

1. Data isolation.
2. Security.
3. Data integrity.
4. Business rule correctness.
5. Maintainability.
6. Consistent user experience.
7. Testability.

These instructions apply to all AI-assisted development work in this repository.