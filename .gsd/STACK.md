# Technology Stack

> Finalized stack specification recorded on 2026-12-11 (pre-implementation baseline).

## Runtime & Tooling

| Technology | Version / Target | Purpose |
|---|---|---|
| Node.js | v20 LTS+ | JavaScript/TypeScript runtime |
| pnpm | v9+ (workspaces) | Monorepo package & workspace manager |
| TypeScript | `strict: true` | End-to-end static typing |
| PostgreSQL | 16 | Shared relational database + RLS + `pg-boss` |

## Core Technologies

### Monorepo Layout (Target)
| Directory | Framework / Tool | Purpose |
|---|---|---|
| `apps/api` | NestJS + Drizzle ORM | Modular monolith REST API (`/api/v1`) + OpenAPI |
| `apps/web` | Next.js (App Router) + React | Multi-tenant SaaS web frontend |
| `packages/ui` | Tailwind CSS + shadcn/ui (Radix) | Shared design tokens (light/dark) & UI primitives |
| `packages/shared` | TypeScript + Zod | Shared validation schemas, enums, DTO contracts |

### Backend Libraries (`apps/api`)
| Package / System | Purpose |
|---|---|
| `@nestjs/*`, `@nestjs/swagger` | Modular controllers, DI, guards, OpenAPI docs |
| `drizzle-orm`, `drizzle-kit`, `pg` | Type-safe SQL queries, migrations, composite FKs, RLS |
| `argon2` | Argon2id password hashing |
| `@nestjs/jwt` / `jose` | Short-lived JWT access tokens + opaque refresh rotation |
| `pg-boss` | PostgreSQL-backed job queue & outbox worker |
| `@aws-sdk/client-s3` | S3-compatible uploads/signed URLs (MinIO / S3 / R2) |
| `zod` / `class-validator` | Request validation |

### Frontend Libraries (`apps/web`, `packages/ui`)
| Package / System | Purpose |
|---|---|
| `next`, `react`, `react-dom` | App Router SSR/client shell |
| `tailwindcss`, `shadcn/ui` | Design system & accessible Radix components |
| `@tanstack/react-query` | Server state, caching, tenant-aware invalidation |
| `react-hook-form`, `@hookform/resolvers`, `zod` | Accessible forms & validation |

### Testing & Local Infrastructure
| Tool | Purpose |
|---|---|
| Vitest | Unit & database integration tests |
| Supertest | HTTP API, RBAC, and cross-company isolation tests |
| Playwright | End-to-end browser workflow tests |
| Docker Compose | Local PostgreSQL 16, MinIO (S3), and Mailpit (SMTP) |

## Configuration

| Variable | Purpose | Location |
|---|---|---|
| `APP_ENV`, `PORT`, `APP_URL` | Runtime environment & API URL | `.env` (gitignored) |
| `DATABASE_URL` | PostgreSQL 16 connection string | `.env` |
| `AUTH_SECRET`, `JWT_SECRET` | Token signing & session secrets | `.env` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | MinIO / S3 storage | `.env` |
| `SMTP_HOST`, `SMTP_PORT` | Mailpit / transactional email | `.env` |

---

*Last updated: 2026-12-11*
