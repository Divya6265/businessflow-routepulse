---
status: FINALIZED
created: 2026-12-11T23:20:00+05:30
finalized: 2026-12-26T23:25:00+05:30
milestone: MVP v2.0
---

# SPEC.md — Project Specification

> **Status**: `FINALIZED`
>
> ⚠️ **Planning Lock**: Satisfied — MVP scope, business rules, multi-tenancy (`company_id`), and tech stack (`NestJS + Drizzle + PostgreSQL 16 + Next.js`) are approved.

## Vision

Build **BusinessFlow + RoutePulse**, a secure, multi-tenant modular monolith SaaS platform that lets independent companies manage products, variants, warehouses, inventory, customers, suppliers, purchases, and sales orders (**BusinessFlow**) seamlessly connected to delivery operations, driver/vehicle assignments, and proof of delivery (**RoutePulse**), with strict `company_id` data isolation.

## Goals

1. **Core Multi-Tenant Platform** — Email/password auth (Argon2id, 15m JWT + rotating HttpOnly refresh cookies), company registration/switching, memberships, and `module.resource.action` RBAC with `company_id` + PostgreSQL RLS isolation.
2. **BusinessFlow MVP** — Categories, products & variants (auto-internal default for simple products; atomic manual replacement for multi-variant defaults), warehouses, auditable inventory movements & transfers (no negative stock), customers, suppliers, purchase orders (partial receiving), and sales orders (stock reservation on confirmation).
3. **RoutePulse MVP & Integration** — Drivers, vehicles, multi-delivery allocation from eligible sales orders, conflict-checked driver/vehicle assignments, delivery lifecycle (`PENDING → ASSIGNED → IN_TRANSIT → DELIVERED / FAILED / RETURNED`), proof of delivery (`delivered_at`, `received_by`, optional attachments via MinIO/S3), and outbox-backed sales order status sync.
4. **Finance & Accounting (MVP v2.0 — Phase 5)** — Dedicated sibling `FinanceModule` (`/api/v1/finance/...`, `/finance/...`) with Customer Invoices (AR, standalone or generated from eligible Sales Orders with partial/remaining support), Invoice Payments (`PARTIALLY_PAID`/`PAID`, `Idempotency-Key`), Expenses with tenant-scoped expense categories and optional S3/MinIO receipts, `Accountant` system role, exact `NUMERIC(12,2)` `bigint` minor-unit arithmetic in single company currency, and P&L / AR summary dashboard (no double-entry GL yet).

## Non-Goals (Out of Scope for MVP v2.0 Phase 5)

- Double-entry general ledger (Chart of Accounts, Journal Entries, Trial Balance) — Deferred
- Supplier Bills / Accounts Payable (AP) and multi-currency FX conversion — Deferred
- Route optimization, multi-stop route sequencing, and live GPS tracking — Future v2.0 phases
- Full customer RMA return portal & automated accounting refunds — Future v2.0 phase
- Subscription billing (Stripe) & Platform Admin — Future v2.0 phase
- Microservices or distributed message brokers (Kafka/RabbitMQ)

## Constraints

- **Architecture:** Single `pnpm` workspace modular monolith (`apps/api`, `apps/web`, `packages/ui`, `packages/shared`); modules interact only via exported services or PostgreSQL outbox.
- **Database & Security:** PostgreSQL 16 + Drizzle ORM; `company_id` on every tenant-owned table, composite FKs `(company_id, id)`, PostgreSQL RLS (`SET LOCAL app.current_company_id`), backend-only authorization.
- **Stack & Infra:** NestJS + Drizzle + `pg-boss` + S3/MinIO + Next.js (App Router) + Tailwind CSS + shadcn/ui; Vitest + Supertest + Playwright.
- **Workflow:** GSD (`PROJECT_RULES.md`) + `AGENTS.md` security & documentation rules; every tenant feature requires automated cross-company isolation tests.

## Success Criteria

- [ ] Two companies (Company A & Company B) operate concurrently with 100% verified tenant & RLS isolation across all APIs, files, and `pg-boss` jobs.
- [ ] Users can belong to multiple companies with distinct RBAC roles and switch active company context safely.
- [ ] Product default-variant invariants and non-negative inventory reservations hold under concurrent requests.
- [ ] End-to-end MVP workflow passes in Playwright: Register → Create Company → Product & Variants → Warehouse & Stock → Customer & Sales Order Confirm → Delivery Create & Assign → Complete with POD → Sales Order reflects `DELIVERED`.
- [ ] Typecheck, lint, unit/integration, Supertest security, and build checks pass cleanly.

## Technical Requirements

| Requirement | Priority | Notes |
|---|---|---|
| `company_id` + Composite FK + PostgreSQL RLS | Must-have | Enforced via Drizzle transaction helper |
| Argon2id + 15m JWT + Rotating Refresh Cookie | Must-have | Reuse detection revokes session family |
| `Idempotency-Key` on confirm/receive/delivery | Must-have | Scoped by `(company_id, endpoint, key)` |
| `pg-boss` transactional outbox & email jobs | Must-have | Mailpit locally, SMTP in prod |
| S3/MinIO signed URLs for POD & product files | Must-have | Company-scoped object keys |
| Light & Dark theme tokens (`packages/ui`) | Should-have | Tailwind + shadcn/ui |

## MVP v2.0 Phase 5 — Finalized Finance & Accounting Decisions

| Area | Finalized Decision |
|---|---|
| Module boundary | Dedicated top-level `FinanceModule` (`apps/api/src/modules/finance`, `/api/v1/finance/...`, `/finance/...`) reading Sales/Customer snapshots via exported BusinessFlow service interfaces. |
| Accounting scope | Customer Invoices (AR) + Payments + Expenses + P&L / AR summary report (no double-entry GL / AP bills in Phase 5). |
| Invoice creation | Both standalone invoices AND invoices generated from eligible Sales Orders (supporting partial/remaining allocation per order line). |
| Invoice lifecycle | `DRAFT → ISSUED → PARTIALLY_PAID → PAID`, `VOID` (only when no payments exist), and computed `OVERDUE` when past `due_date` and unpaid/partially paid. |
| Currency & math | Single company currency, exact `NUMERIC(12,2)` scaled `bigint` minor-unit arithmetic via `@workspace/shared`. |
| Expenses | Tenant-scoped `expense_categories` table, status `DRAFT → RECORDED → VOIDED`, optional receipt upload via existing S3/MinIO `FilesModule`. |
| RBAC & `Accountant` | Add `Accountant` system role (full `finance.*`, read-only sales/purchases/customers/suppliers/dashboard). `Owner` & `Admin` get full `finance.*`; `Manager` gets `finance.*.view` + `finance.report.view`. |

---

*Last updated: 2026-12-26*
