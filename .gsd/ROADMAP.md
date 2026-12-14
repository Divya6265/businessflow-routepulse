---
milestone: MVP v1.0
version: 0.1.0
updated: 2026-12-14T22:50:00+05:30
---

# Roadmap

> **Current Phase:** 2 - BusinessFlow Core Operations (Phase 1 Verified & Complete)
> **Status:** phase_1_complete

## Must-Haves (from SPEC)

- [x] `pnpm` monorepo (`apps/api`, `apps/web`, `packages/ui`, `packages/shared`) + Docker Compose (PostgreSQL 16, MinIO, Mailpit)
- [x] Core Platform: Auth (Argon2id + JWT + rotating refresh cookie), Companies, Memberships, Company Switching, RBAC (`module.resource.action`), `company_id` + RLS isolation
- [ ] BusinessFlow MVP: Categories, Products & Variants, Warehouses, Inventory & Transfers, Customers, Suppliers, Purchase Orders, Sales Orders
- [ ] RoutePulse MVP & Integration: Drivers, Vehicles, Deliveries (multi-delivery allocation), Assignments, POD + S3/MinIO files, `pg-boss` outbox sync
- [ ] Automated Unit, Integration, Cross-Company Security, and Playwright E2E test suites

---

## Phases

### Phase 1: Workspace Foundation, Database & Core Platform
**Status:** ✅ Complete and Verified (`13/13` must-haves)
**Objective:** Bootstrap the `pnpm` monorepo, Docker Compose, NestJS + Drizzle + PostgreSQL RLS foundation, authentication, company management/switching, RBAC, audit logs, and shared UI shell (`packages/ui`).
**Plans:**
- [x] `1-PLAN.md` (Wave 1): Git init, pnpm enablement, root workspace config, and Docker Compose
- [x] `2-PLAN.md` (Wave 2): Workspace package manifests, strict TS configs, and `pnpm-lock.yaml`
- [x] `3-PLAN.md` (Wave 3): Zod-first shared contracts, error envelopes, and RBAC catalog in `packages/shared`
- [x] `4-PLAN.md` (Wave 3): Light/dark design tokens, ThemeProvider, and Radix primitives in `packages/ui`
- [x] `5-PLAN.md` (Wave 4): Shared UI operational composites, shell layouts, and RTL tests in `packages/ui`
- [x] `6-PLAN.md` (Wave 4): Drizzle 13-table Core schema, inline RLS/trigger/`pg-boss` migrations, seed, and RLS tests
- [x] `7-PLAN.md` (Wave 5): NestJS bootstrap, `nestjs-zod`/OpenAPI, `pg-boss` (`migrate: false`), Mailpit, Outbox worker
- [x] `8-PLAN.md` (Wave 6): Auth (Argon2id, strict email verification, 15m JWT, rotating refresh), Users, AuditLogsService
- [x] `9-PLAN.md` (Wave 7): `TenantContextGuard`, `PermissionsGuard`, `CompaniesModule`, `AuditLogsController`, isolation tests
- [x] `10-PLAN.md` (Wave 8): `MembershipsModule`, Outbox invitations, Roles/Permissions API, RBAC security tests
- [x] `11-PLAN.md` (Wave 8): Next.js `@workspace/ui` wiring, single-flight refresh API client, `AuthProvider`, Auth pages
- [x] `12-PLAN.md` (Wave 9): Authenticated Core App Shell, onboarding, Dashboard, Company/Team/Roles/Audit Logs/Settings
- [x] `13-PLAN.md` (Wave 10): Playwright Phase 1 E2E suite, `SETUP.md` sync, and full workspace CI verification gate
- [x] `14-PLAN.md` (Gap Closure): Fix Vitest `testTimeout` in `apps/api/vitest.config.ts` for `memberships-rbac.spec.ts`
- [x] `15-PLAN.md` (Gap Closure): Isolate Playwright `webServer` / `.next` build output so `pnpm test:e2e` does not fail on stale reused `next dev` assets

---

### Phase 2: BusinessFlow Core Operations
**Status:** ⬜ Not Started
**Objective:** Implement Categories, Products & Variants (internal default + atomic replacement), Warehouses, Stock Movements & Transfers, Customers, Suppliers, Purchase Orders (partial receipts), and Sales Orders (stock reservation).
**Depends on:** Phase 1

---

### Phase 3: RoutePulse & Sales-to-Delivery Integration
**Status:** ⬜ Not Started
**Objective:** Implement Drivers, Vehicles, Deliveries from eligible Sales Orders, conflict-checked assignments, POD uploads (MinIO/S3), failed-delivery handling, and `pg-boss` transactional outbox sync back to BusinessFlow.
**Depends on:** Phase 2

---

### Phase 4: Dashboards, Hardening & E2E Verification
**Status:** ⬜ Not Started
**Objective:** Build BusinessFlow/RoutePulse KPI dashboards, complete cross-company security & concurrency test coverage, run Playwright E2E smoke suite, and verify production build & docs.
**Depends on:** Phase 3

---

## Progress Summary

| Phase | Status | Plans | Complete |
|-------|--------|-------|----------|
| 1 | ✅ | 15 | 100% |
| 2 | ⬜ | TBD | 0% |
| 3 | ⬜ | TBD | 0% |
| 4 | ⬜ | TBD | 0% |
