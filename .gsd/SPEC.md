---
status: FINALIZED
created: 2026-12-11T23:20:00+05:30
finalized: 2026-12-11T23:20:00+05:30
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

## Non-Goals (Out of Scope for MVP)

- Finance / Accounting module (invoices, payments, expenses, tax filings) — Phase 2
- Route optimization, multi-stop route sequencing, and live GPS tracking — Phase 2
- Full customer RMA return portal & automated accounting refunds — Phase 2
- Subscription billing / payment gateways, AI forecasting, and Redis caching — Phase 2+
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

---

*Last updated: 2026-12-11*
