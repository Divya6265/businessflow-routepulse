# SETUP.md
# BusinessFlow + RoutePulse — Development Setup Guide

## 1. Purpose

This document explains how to set up the BusinessFlow + RoutePulse development environment.

It covers:

- Development prerequisites.
- Repository setup.
- Environment configuration.
- Database setup.
- Database migrations.
- Seed data.
- Running the application.
- Running tests.
- Common troubleshooting steps.

All developers and AI coding agents must follow this guide when setting up the project.

---

## 2. Project Overview

BusinessFlow + RoutePulse is a modular, multi-tenant business management and delivery operations platform.

The application consists of three main areas:

### Core Platform
- Authentication.
- Company management.
- User memberships.
- Roles and permissions.
- Tenant context.
- Notifications.
- Audit logs.

### BusinessFlow
- Products and variants.
- Categories.
- Inventory.
- Warehouses.
- Customers.
- Suppliers.
- Sales.
- Purchases.
- Reports.

### RoutePulse
- Drivers.
- Vehicles.
- Deliveries.
- Routes.
- Assignments.
- Delivery tracking.
- Proof of delivery.

### Architecture

The project follows a modular monolith architecture with:

- A shared application codebase.
- A shared PostgreSQL database.
- Shared database schema with company-based tenant isolation.
- Clearly separated application modules.
- Internal interfaces for communication between modules.

---

## 3. Development Prerequisites

Install the following tools before starting development.

| Tool | Purpose |
|---|---|
| Git | Version control |
| Node.js (v20 LTS+) | JavaScript/TypeScript runtime |
| pnpm | Monorepo package manager (`pnpm` workspaces) |
| PostgreSQL 16 (or Docker) | Primary application database |
| MinIO (or S3/R2) | S3-compatible object storage for files and POD evidence |
| Code editor | Development environment |
| API testing tool | API development and testing |

Additional tools may be required depending on the finalized technology stack.

Use the versions specified by the project configuration files.

---

## 4. Repository Setup

Clone the repository:

```bash
git clone <REPOSITORY_URL>
```

Navigate into the project:

```bash
cd <PROJECT_DIRECTORY>
```

Install the dependencies using the package manager configured by the project.

Do not mix package managers or generate multiple lockfiles.

---

## 5. Environment Configuration

Create the local environment file using the project's example environment file.

Example:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Configure the required environment variables.

### Environment Variables

Exact variable names match `.env.example` and `apps/api/src/common/config/env.config.ts`:

#### Application

```env
NODE_ENV=development
PORT=4000
APP_URL=http://localhost:3000
API_URL=http://localhost:4000
CORS_ORIGIN=http://localhost:3000
SWAGGER_ENABLED=true # Optional ('true' | 'false'); defaults to false when NODE_ENV=production
```

> Note on production hardening: When `NODE_ENV=production`, wildcard `CORS_ORIGIN=*` is forbidden at startup (because credentialed cookies are enabled — specify explicit allowed origin(s)), `Strict-Transport-Security` is enabled on API responses, and OpenAPI/Swagger at `/api/docs` is disabled by default unless `SWAGGER_ENABLED=true` is explicitly configured.

#### Database (Owner / Migration Role vs `NOBYPASSRLS` Runtime Role)

```env
POSTGRES_PORT=5432
MIGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/businessflow_routepulse
DATABASE_URL=postgresql://app_runtime:app_runtime_dev@localhost:5432/businessflow_routepulse
TEST_MIGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/businessflow_routepulse_test
TEST_DATABASE_URL=postgresql://app_runtime:app_runtime_dev@localhost:5432/businessflow_routepulse_test
```

> Note: `docker-compose.yml` binds `${POSTGRES_PORT:-5432}:5432`. If native PostgreSQL already occupies port `5432` on your machine, set `POSTGRES_PORT=5433` in `.env` and update the ports in those four URLs to `5433`.

#### Authentication & Session Secrets

```env
JWT_ACCESS_SECRET=change-me-dev-jwt-access-secret-at-least-32-chars
COOKIE_SECRET=change-me-dev-cookie-secret-at-least-32-chars
```

#### Email / SMTP (Mailpit) & Object Storage (MinIO)

```env
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_FROM=no-reply@businessflow.local

S3_ENDPOINT=http://localhost:9000
S3_BUCKET=businessflow-dev
S3_ACCESS_KEY=minioadmin
S3_SECRET_KEY=minioadmin
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
```

> Note: `S3_REGION` defaults to `us-east-1` and `S3_FORCE_PATH_STYLE` defaults to `true` in `apps/api/src/common/config/env.config.ts` (required for path-style MinIO URLs; set `S3_FORCE_PATH_STYLE=false` for virtual-hosted-style AWS S3/R2 endpoints if needed).

### Environment Security Rules

- Never commit `.env` files.
- Never commit passwords, API keys, or authentication secrets.
- Maintain `.env.example` with placeholder values.
- Use separate credentials for development, testing, and production.
- Do not reuse production credentials locally.
- Validate required environment variables when the application starts.

---

## 6. Database Setup

The application uses PostgreSQL with a shared database and shared schema.

All company-owned records must follow the tenant isolation rules documented in:

`docs/02-architecture/MULTI_TENANCY.md`

### Create the Database & Roles

Start the local Docker infrastructure (`PostgreSQL 16`, `MinIO`, and `Mailpit`):

```bash
docker compose up -d
```

On startup, `postgres/init/01-roles.sql` automatically creates:
- `businessflow_routepulse` and `businessflow_routepulse_test` databases
- `app_runtime` (`NOBYPASSRLS`) non-superuser runtime role
- `pgboss` schema with `USAGE` privileges for `app_runtime`

### Database Migrations

Apply migrations cleanly to both development and test databases:

```bash
pnpm db:migrate
pnpm db:migrate:test
```

Migrations:
- Create required tables, primary/foreign keys, indexes, and unique constraints
- Enable & force PostgreSQL Row-Level Security (`ENABLE` / `FORCE ROW LEVEL SECURITY`)
- Install `app_user_has_membership` (`SECURITY DEFINER`) and trigger safeguards
- Provision `pg-boss` tables (`migrate: false` at API runtime)

Never modify the production database manually to bypass migrations.

### Database Reset

Database reset commands must be used carefully.

They may permanently delete local data.

Never execute destructive reset commands against production or an environment containing data that must be preserved.

---

## 7. Seed Data

Seed data should make local development and testing easier.

Recommended development seed data:

### Core Platform
- Development company.
- Development users.
- Company memberships.
- Roles.
- Permissions.

### BusinessFlow
- Product categories.
- Sample products.
- Sample product variants.
- Warehouses.
- Customers.
- Suppliers.
- Sample sales and purchase records.

### RoutePulse
- Sample drivers.
- Sample vehicles.
- Sample deliveries.
- Sample routes.
- Sample assignments.

### Multi-Tenancy Testing

Create at least two separate companies:

- Company A.
- Company B.

Create users and records belonging to each company.

Use these records to verify that users cannot access another company's data without authorization.

Seed data must be clearly identified as development data.

Do not create hardcoded production credentials or default administrator passwords.

---

## 8. Running the Application

Start the infrastructure and applications:

```bash
docker compose up -d
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Once running:
- Web app (`Next.js`): `http://localhost:3000`
- REST API (`NestJS`): `http://localhost:4000/api/v1` (Swagger UI: `http://localhost:4000/api/docs`)
- Mailpit Inbox UI: `http://localhost:8025`
- MinIO Console: `http://localhost:9001`

---

## 9. Running Tests

Tests should be executed before merging changes.

### Unit Tests

Test individual functions, services, and business rules.

Examples:

- Product validation.
- Variant default selection.
- Inventory calculations.
- Permission checks.
- Delivery status transitions.

### Integration Tests

Test interactions between application modules and the database.

Examples:

- Product creation.
- Stock adjustments.
- Sales order confirmation.
- Purchase receiving.
- Delivery creation.
- Driver assignment.

### Multi-Tenancy Tests

Verify that:

- Company A cannot access Company B's products.
- Company A cannot access Company B's customers.
- Company A cannot access Company B's inventory.
- Company A cannot access Company B's sales orders.
- Company A cannot access Company B's deliveries.
- Users cannot modify another company's records.
- Changing a request's company identifier does not bypass tenant authorization.

### End-to-End Tests

Test important user workflows:

1. Register or sign in.
2. Create or select a company.
3. Create a product.
4. Configure product variants.
5. Add inventory.
6. Create a customer.
7. Create a sales order.
8. Confirm the order.
9. Create a delivery.
10. Assign a driver and vehicle.
11. Complete the delivery.
12. Verify the delivery status in BusinessFlow.

Use the configured workspace commands for full MVP release verification (one command per invocation — do **not** chain with `&&` in PowerShell):

**PowerShell:**

```powershell
docker compose up -d
pnpm db:migrate:test
pnpm -r typecheck
pnpm -r lint
pnpm --filter @workspace/shared build
pnpm --filter @workspace/shared test
pnpm --filter @workspace/ui test
pnpm --filter @workspace/web test
pnpm --filter @workspace/api test
pnpm -r build
pnpm exec playwright install chromium
pnpm test:e2e
```

**Bash:**

```bash
docker compose up -d
pnpm db:migrate:test
pnpm -r typecheck
pnpm -r lint
pnpm --filter @workspace/shared build
pnpm --filter @workspace/shared test
pnpm --filter @workspace/ui test
pnpm --filter @workspace/web test
pnpm --filter @workspace/api test
pnpm -r build
pnpm exec playwright install chromium
pnpm test:e2e
```

---

## 10. Development Guidelines

Follow these guidelines during development:

1. Read `AGENTS.md` before making changes.
2. Follow `ARCHITECTURE.md` when organizing application modules.
3. Follow `DATABASE.md` when creating or modifying database structures.
4. Follow `MULTI_TENANCY.md` when implementing tenant-owned functionality.
5. Follow `API.md` when creating or modifying APIs.
6. Follow `BUSINESS_RULES.md` when implementing business operations.
7. Follow `DESIGN.md` when implementing UI components and pages.
8. Update documentation when architecture or business behavior changes.
9. Add tests for new functionality.
10. Avoid introducing unnecessary dependencies.
11. Keep module boundaries clear.
12. Never bypass backend authorization for convenience.

---

### Git & Commit Workflow

Development follows **GSD (`PROJECT_RULES.md`)**:
- Work in isolated phase/wave branches or worktrees and merge to `main` after wave verification.
- One task = one commit, scoped by phase:

```text
feat(phase-1): add company management
feat(phase-2): implement product variants
feat(phase-2): add inventory adjustments
feat(phase-3): implement delivery assignment
fix(phase-1): prevent cross-tenant data access
test(phase-2): add inventory service tests
docs(phase-0): update database documentation
```

Verify each commit landed with `git log -1 --oneline`.

Before merging:

- Ensure tests pass.
- Review the changes.
- Check tenant isolation.
- Check for accidental secrets.
- Update relevant documentation.

---

## 12. Troubleshooting

### Database Connection Failure

Check:

- PostgreSQL is running.
- Database exists.
- Connection URL is correct.
- Credentials are valid.
- Database port is accessible.

### Migration Failure

Check:

- Database connection.
- Migration history.
- Schema conflicts.
- Previous incomplete migrations.

Do not manually delete migration history to force migrations to run.

### Application Startup Failure

Check:

- Dependencies are installed.
- Environment variables are configured.
- Required services are running.
- Port is available.
- Application logs contain no configuration errors.

### Authentication Failure

Check:

- Authentication configuration.
- Secret configuration.
- Database connectivity.
- User account status.
- Company membership status.

### Tenant Access Failure

Check:

- Authenticated user.
- Active company membership.
- Active tenant context.
- Backend tenant filters.
- Database constraints and RLS configuration, if enabled.

Never resolve tenant access problems by removing authorization checks.

---

## 13. Production Deployment Considerations

Local development configuration must not be reused directly in production.

Before deployment:

- Configure production environment variables.
- Use secure database credentials.
- Enable HTTPS.
- Configure secure authentication settings.
- Apply database migrations through a controlled deployment process.
- Configure backups.
- Configure logging and monitoring.
- Protect uploaded files and storage.
- Review tenant isolation.
- Verify authorization and permission checks.
- Disable development-only seed data.
- Remove debugging configuration.
- Verify recovery procedures.

Production deployment procedures should be documented separately when the deployment platform is selected.

---

## 14. Setup Acceptance Criteria

The development environment is considered ready when:

- Repository can be cloned successfully.
- Dependencies install successfully.
- Environment variables are configured.
- PostgreSQL connection works.
- Database migrations complete successfully.
- Development seed data can be generated.
- Application starts successfully.
- Authentication works.
- Company context can be established.
- Basic module navigation works.
- Automated tests can be executed.
- Multi-tenant isolation tests pass.

---

## 15. Documentation Maintenance

Update this document whenever:

- Development prerequisites change.
- Technology stack changes.
- Environment variables are added or removed.
- Database setup changes.
- Migration commands change.
- Development commands change.
- External services are introduced.
- Deployment requirements change.

This document must remain consistent with the actual project configuration.