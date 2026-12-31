# BusinessFlow + RoutePulse

Multi-tenant SaaS platform combining **Core Platform** (auth, companies, RBAC, audit logs, SaaS billing & quotas), **BusinessFlow** (products, variants, inventory, warehouses, customers, suppliers, purchases, sales, RMA returns), **RoutePulse** (drivers, vehicles, route planning, deliveries, live GPS tracking, proof of delivery), and **Finance & Accounting** (invoices, payments, expenses, P&L) inside a modular monolith architecture.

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
├── apps/
│   ├── api/                # NestJS backend modular monolith, Drizzle schema & migrations
│   └── web/                # Next.js (App Router) frontend application
├── docs/
│   ├── 01-product/         # PRD.md, BUSINESS_RULES.md
│   ├── 02-architecture/    # ARCHITECTURE.md, DATABASE.md, API.md, MULTI_TENANCY.md, RBAC_AND_PERMISSIONS.md
│   ├── 03-design/          # DESIGN.md
│   ├── 04-development/     # SETUP.md, FEATURE_DEVELOPMENT.md
│   ├── 05-security/        # AUTHENTICATION_SECURITY.md
│   ├── 06-integrations/    # INTEGRATION_FLOWS.md
│   └── 07-quality/         # TESTING_STRATEGY.md
├── packages/
│   ├── shared/             # Shared Zod schemas, enums, and domain types
│   └── ui/                 # Shared design tokens, themes, and shadcn/ui components
├── scripts/                # Validation and search utilities
├── tests/
│   └── e2e/                # Playwright end-to-end suites (Phases 1–9) and Mailpit helpers
├── AGENTS.md               # Domain, multi-tenancy, and security rules
├── DECISIONS.md            # Architecture Decision Records (ADRs)
├── GSD-STYLE.md            # GSD authoring style guide
├── PROJECT_RULES.md        # Canonical GSD methodology rules
├── model_capabilities.yaml # Model capability matrix
└── VERSION
```

## Implemented Modules (Phases 1–9)

| Phase | Module | Highlights |
|---|---|---|
| 1 | Core Platform | Auth (Argon2id + JWT + rotating refresh), companies, memberships, RBAC, RLS, audit logs |
| 2 | BusinessFlow MVP | Categories, products/variants, warehouses, inventory/transfers, customers, suppliers, PO/SO |
| 3 | RoutePulse MVP | Drivers, vehicles, multi-delivery allocation, POD + MinIO/S3, `pg-boss` outbox sync |
| 4 | Dashboards & Hardening | Operational KPI dashboards, security headers, full MVP smoke suite |
| 5 | Finance & Accounting | AR invoices (standalone & SO-linked), payments, expenses/receipts, P&L & AR aging |
| 6 | Route Planning & Stops | `routes` & `route_stops`, stop ordering/re-sequencing, active driver/vehicle conflict guards |
| 7 | RMA Returns & Refunds | `sales_returns`, approve/reject/cancel/receive (`SALE_RETURN` restock), partial refunds |
| 8 | Live GPS Tracking | Append-only `location_pings`, live driver polling dashboard, OpenStreetMap links |
| 9 | SaaS Billing & Quotas | `billing_plans`, `company_subscriptions` (RLS), live usage bars, enforced plan limits |

## Quick Links

- [SPEC.md](.gsd/SPEC.md) — Finalized project specification & planning lock
- [DECISIONS.md](DECISIONS.md) — Architecture Decision Records
- [PRD.md](docs/01-product/PRD.md) & [BUSINESS_RULES.md](docs/01-product/BUSINESS_RULES.md)
- [ARCHITECTURE.md](docs/02-architecture/ARCHITECTURE.md) & [DATABASE.md](docs/02-architecture/DATABASE.md)
- [MULTI_TENANCY.md](docs/02-architecture/MULTI_TENANCY.md) & [RBAC_AND_PERMISSIONS.md](docs/02-architecture/RBAC_AND_PERMISSIONS.md)
- [API.md](docs/02-architecture/API.md) & [DESIGN.md](docs/03-design/DESIGN.md)
- [SETUP.md](docs/04-development/SETUP.md), [DEPLOYMENT.md](docs/04-development/DEPLOYMENT.md) & [FEATURE_DEVELOPMENT.md](docs/04-development/FEATURE_DEVELOPMENT.md)
- [AUTHENTICATION_SECURITY.md](docs/05-security/AUTHENTICATION_SECURITY.md)
- [INTEGRATION_FLOWS.md](docs/06-integrations/INTEGRATION_FLOWS.md) & [TESTING_STRATEGY.md](docs/07-quality/TESTING_STRATEGY.md)