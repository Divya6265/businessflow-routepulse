---
updated: 2026-12-14T12:07:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 1 - Foundation & Core Platform
**Status:** in_progress (Wave 1 complete, Wave 2 next)
**Plan:** `1-PLAN.md` complete (1/13); next is `2-PLAN.md` (Wave 2)

## Last Action

Completed Phase 1 Wave 1 (`1-PLAN.md`): initialized Git + `pnpm` workspace configs, started Docker Compose (`bf_rp_postgres` on port `5433` to avoid native `postgresql-x64-19` on `5432`, `bf_rp_minio` + `businessflow-dev` bucket, `bf_rp_mailpit`), and verified `app_runtime` (`rolsuper = f`, `rolbypassrls = f`, `pgboss_usage = t`).

## Next Steps

1. Execute Wave 2 (`2-PLAN.md`: workspace package manifests, strict TS configs, and `pnpm-lock.yaml`).
2. Continue interactive execution through Waves 3–10, then run `/verify 1`.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| Architecture | Modular Monolith (`pnpm` workspace) | 2026-12-11 | All phases |
| Backend & ORM | NestJS + Drizzle ORM + PostgreSQL 16 | 2026-12-11 | All phases |
| Frontend & UI | Next.js (App Router) + Tailwind + shadcn/ui | 2026-12-11 | All phases |
| Tenant Key | `company_id` + Composite FKs + PostgreSQL RLS | 2026-12-11 | All phases |
| Async & Storage | `pg-boss` (transactional outbox) + S3/MinIO | 2026-12-11 | Phases 1–4 |
| Workflow | GSD (`PROJECT_RULES.md`, `.gsd/SPEC.md` finalized) | 2026-12-11 | All phases |
| Phase 1 Choices | Strict email verify, `X-Company-Id` + session fallback, inline Drizzle SQL, `nestjs-zod`, `NOBYPASSRLS` role | 2026-12-13 | Phase 1+ |

## Blockers

None.

## Concerns

- Ensure Drizzle migrations include raw SQL for PostgreSQL RLS policies, composite FKs `(company_id, id)`, and partial unique indexes (`is_default`, soft-deleted `sku`).

## Session Context

All core docs in `docs/01` through `docs/07` are synchronized and conflict-free. `.gsd/SPEC.md` is `FINALIZED`, so planning and implementation can begin immediately.
 