# BusinessFlow + RoutePulse

Multi-tenant SaaS platform combining **BusinessFlow** (products, variants, inventory, warehouses, customers, suppliers, purchases, sales) and **RoutePulse** (drivers, vehicles, routes, deliveries, assignments, proof of delivery) inside a modular monolith architecture.

## Technology Stack

- **Monorepo & Package Manager:** `pnpm` workspaces (`apps/api`, `apps/web`, `packages/ui`, `packages/shared`)
- **Language:** TypeScript (`strict: true`)
- **Backend (`apps/api`):** NestJS + REST (`/api/v1`) + OpenAPI/Swagger
- **Database & ORM:** PostgreSQL 16 + Drizzle ORM (`company_id` multi-tenancy + RLS)
- **Frontend (`apps/web`, `packages/ui`):** Next.js (App Router) + React + Tailwind CSS + shadcn/ui + TanStack Query + React Hook Form + Zod
- **Auth & Security:** Argon2id (`argon2`), short-lived JWT access tokens + rotating opaque refresh tokens (`HttpOnly` cookies)
- **Background Jobs & Storage:** `pg-boss` (PostgreSQL-backed queue) + S3-compatible storage (MinIO locally, S3/R2 in prod)
- **Testing:** Vitest, Supertest, Playwright

## Workflow

This repository uses **GSD** ([PROJECT_RULES.md](PROJECT_RULES.md)) as the single active development workflow (`SPEC → PLAN → EXECUTE → VERIFY → COMMIT`), paired with domain & security rules in [AGENTS.md](AGENTS.md).

## Repository Structure

```text
saas project/
├── .agent/                 # GSD slash-command workflows
├── .agents/                # Subagent definitions and skills
├── .gemini/                # Gemini GSD integration
├── .gsd/                   # Active project state (SPEC, ROADMAP, STATE, STACK, templates)
├── adapters/               # Optional model-specific adapters
├── docs/
│   ├── 01-product/         # PRD.md, BUSINESS_RULES.md
│   ├── 02-architecture/    # ARCHITECTURE.md, DATABASE.md, API.md, MULTI_TENANCY.md, RBAC_AND_PERMISSIONS.md
│   ├── 03-design/          # DESIGN.md
│   ├── 04-development/     # SETUP.md, FEATURE_DEVELOPMENT.md
│   ├── 05-security/        # AUTHENTICATION_SECURITY.md
│   ├── 06-integrations/    # INTEGRATION_FLOWS.md
│   └── 07-quality/         # TESTING_STRATEGY.md
├── scripts/                # Validation and search utilities
├── AGENTS.md               # Domain, multi-tenancy, and security rules
├── DECISIONS.md            # Architecture Decision Records (ADRs)
├── GSD-STYLE.md            # GSD authoring style guide
├── PROJECT_RULES.md        # Canonical GSD methodology rules
├── model_capabilities.yaml # Model capability matrix
└── VERSION
```

## Quick Links

- [SPEC.md](.gsd/SPEC.md) — Finalized project specification & planning lock
- [DECISIONS.md](DECISIONS.md) — Architecture Decision Records
- [PRD.md](docs/01-product/PRD.md) & [BUSINESS_RULES.md](docs/01-product/BUSINESS_RULES.md)
- [ARCHITECTURE.md](docs/02-architecture/ARCHITECTURE.md) & [DATABASE.md](docs/02-architecture/DATABASE.md)
- [MULTI_TENANCY.md](docs/02-architecture/MULTI_TENANCY.md) & [RBAC_AND_PERMISSIONS.md](docs/02-architecture/RBAC_AND_PERMISSIONS.md)
- [API.md](docs/02-architecture/API.md) & [DESIGN.md](docs/03-design/DESIGN.md)
- [SETUP.md](docs/04-development/SETUP.md) & [FEATURE_DEVELOPMENT.md](docs/04-development/FEATURE_DEVELOPMENT.md)
- [AUTHENTICATION_SECURITY.md](docs/05-security/AUTHENTICATION_SECURITY.md)
- [INTEGRATION_FLOWS.md](docs/06-integrations/INTEGRATION_FLOWS.md) & [TESTING_STRATEGY.md](docs/07-quality/TESTING_STRATEGY.md)

```

## Quick Links

- [SPEC.md](.gsd/SPEC.md) — Finalized project specification & planning lock
- [DECISIONS.md](DECISIONS.md) — Architecture Decision Records
- [PRD.md](docs/01-product/PRD.md) & [BUSINESS_RULES.md](docs/01-product/BUSINESS_RULES.md)
- [ARCHITECTURE.md](docs/02-architecture/ARCHITECTURE.md) & [DATABASE.md](docs/02-architecture/DATABASE.md)
- [MULTI_TENANCY.md](docs/02-architecture/MULTI_TENANCY.md) & [RBAC_AND_PERMISSIONS.md](docs/02-architecture/RBAC_AND_PERMISSIONS.md)
- [API.md](docs/02-architecture/API.md) & [DESIGN.md](docs/03-design/DESIGN.md)
- [SETUP.md](docs/04-development/SETUP.md) & [FEATURE_DEVELOPMENT.md](docs/04-development/FEATURE_DEVELOPMENT.md)
- [AUTHENTICATION_SECURITY.md](docs/05-security/AUTHENTICATION_SECURITY.md)
- [INTEGRATION_FLOWS.md](docs/06-integrations/INTEGRATION_FLOWS.md) & [TESTING_STRATEGY.md](docs/07-quality/TESTING_STRATEGY.md)