---
phase: 1
plan: 2
wave: 2
depends_on: ["01"]
files_modified:
  - packages/shared/package.json
  - packages/shared/tsconfig.json
  - packages/shared/src/index.ts
  - packages/ui/package.json
  - packages/ui/tsconfig.json
  - packages/ui/src/index.ts
  - apps/api/package.json
  - apps/api/tsconfig.json
  - apps/api/src/main.ts
  - apps/web/package.json
  - apps/web/tsconfig.json
  - apps/web/next.config.ts
  - apps/web/src/app/layout.tsx
  - pnpm-lock.yaml
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "All 4 workspace packages (@workspace/shared, @workspace/ui, @workspace/api, @workspace/web) resolve and lock dependencies cleanly via pnpm-lock.yaml"
    - "Non-interactive test scripts (vitest run) are configured across all packages"
    - "pnpm -r typecheck and pnpm -r lint pass cleanly on the scaffolded monorepo"
  artifacts:
    - "packages/shared/package.json, packages/ui/package.json, apps/api/package.json, apps/web/package.json exist with pinned dependencies and scripts"
    - "pnpm-lock.yaml locks all Phase 1 dependencies prior to parallel Wave 3+ execution"
  key_links:
    - "apps/web/next.config.ts configures transpilePackages for @workspace/shared and @workspace/ui"
    - "apps/api/tsconfig.json enables experimentalDecorators and emitDecoratorMetadata for NestJS"
---

# Plan 1.2: Workspace Package Scaffolds & Dependency Lock (`pnpm install`)

## Objective
Create the `package.json`, `tsconfig.json`, and minimal placeholder entrypoints for `packages/shared`, `packages/ui`, `apps/api`, and `apps/web`, and generate `pnpm-lock.yaml` in a single install pass so all downstream parallel waves operate without lockfile merge conflicts.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-002`)
- `.gsd/phases/1/RESEARCH.md` (§2)

## Tasks

<task type="auto">
  <name>Create manifests, TypeScript configs, and minimal entrypoints for all 4 workspace packages</name>
  <files>
    packages/shared/package.json
    packages/shared/tsconfig.json
    packages/shared/src/index.ts
    packages/ui/package.json
    packages/ui/tsconfig.json
    packages/ui/src/index.ts
    apps/api/package.json
    apps/api/tsconfig.json
    apps/api/src/main.ts
    apps/web/package.json
    apps/web/tsconfig.json
    apps/web/next.config.ts
    apps/web/src/app/layout.tsx
  </files>
  <action>
    Scaffold the 4 workspace packages with exact Phase 1 dependencies and scripts.

    Steps:
    1. `packages/shared` (`@workspace/shared`): `package.json` (`main: "./dist/index.js"`, `types: "./dist/index.d.ts"`, deps: `zod`, devDeps: `typescript`, `vitest`, scripts: `build: "tsc"`, `typecheck: "tsc --noEmit"`, `lint: "eslint src"`, `test: "vitest run"`); `tsconfig.json` (`outDir: "dist"`, `rootDir: "src"`, `declaration: true`); placeholder `src/index.ts`.
    2. `packages/ui` (`@workspace/ui`): `package.json` (`exports` exposing `"."` and `"./styles/globals.css"`, deps: `clsx`, `tailwind-merge`, `class-variance-authority`, `lucide-react`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-select`, `@radix-ui/react-slot`, `@radix-ui/react-toast`, peerDeps/devDeps: `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `vitest`, `@vitejs/plugin-react`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `jsdom`, `@types/react`, `@types/react-dom`, scripts: `typecheck`, `lint`, `test: "vitest run"`); `tsconfig.json` (`jsx: "react-jsx"`); placeholder `src/index.ts`.
    3. `apps/api` (`@workspace/api`): `package.json` (deps: `@workspace/shared: workspace:*`, `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/swagger`, `@nestjs/jwt`, `@nestjs/throttler`, `nestjs-zod`, `drizzle-orm`, `pg`, `pg-boss`, `argon2`, `nodemailer`, `cookie-parser`, `reflect-metadata`, `rxjs`, `zod`, devDeps: `drizzle-kit`, `tsx`, `@types/pg`, `@types/nodemailer`, `@types/cookie-parser`, `vitest`, `unplugin-swc`, `@swc/core`, `vite-tsconfig-paths`, `supertest`, `@types/supertest`, `@nestjs/testing`, `@nestjs/cli`, scripts: `build: "nest build"`, `typecheck: "tsc --noEmit"`, `lint: "eslint src"`, `test: "vitest run"`, `db:generate`, `db:migrate`, `db:migrate:test`, `db:seed`); `tsconfig.json` (`module: "commonjs"`, `experimentalDecorators: true`, `emitDecoratorMetadata: true`); placeholder `src/main.ts`.
    4. `apps/web` (`@workspace/web`): `package.json` (deps: `@workspace/shared: workspace:*`, `@workspace/ui: workspace:*`, `next`, `react`, `react-dom`, `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers`, `zod`, `lucide-react`, devDeps: `tailwindcss`, `@tailwindcss/postcss`, `vitest`, `@vitejs/plugin-react`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `jsdom`, `@types/node`, `@types/react`, `@types/react-dom`, scripts: `build: "next build"`, `typecheck: "tsc --noEmit"`, `lint: "eslint src"`, `test: "vitest run"`); `tsconfig.json` (`moduleResolution: "bundler"`, `jsx: "preserve"`); `next.config.ts` (`transpilePackages: ["@workspace/shared", "@workspace/ui"]`, plus `/` -> `/dashboard` redirect); placeholder `src/app/layout.tsx`.

    AVOID: Using watch-mode `"vitest"` without `run` in `"test"` scripts, or omitting `emitDecoratorMetadata` in `apps/api` (`RESEARCH.md` §2).
    USE: `"test": "vitest run"` across all packages and matching Drizzle `0.45.x` + `drizzle-kit` `0.31.x` + `nestjs-zod` `^5.0.0`.
  </action>
  <verify>
    Test-Path packages/shared/package.json
    Test-Path packages/ui/package.json
    Test-Path apps/api/package.json
    Test-Path apps/web/package.json
  </verify>
  <done>All 4 workspace package manifests, TS configs, and placeholder entrypoints exist.</done>
</task>

<task type="auto">
  <name>Install root & workspace dependencies and verify typecheck and lint</name>
  <files>
    package.json
    pnpm-lock.yaml
  </files>
  <action>
    Install root linting/testing tooling and all workspace dependencies, generating a deterministic `pnpm-lock.yaml`.

    Steps:
    1. Ensure root devDependencies include `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-config-prettier`, `prettier`, `typescript`, and `@playwright/test`.
    2. Run `pnpm install` from repository root to resolve all packages and write `pnpm-lock.yaml`.
    3. Build `@workspace/shared` placeholder (`pnpm --filter @workspace/shared build`), then run `pnpm install --frozen-lockfile`, `pnpm -r typecheck`, and `pnpm -r lint`.
    4. Verify zero TypeScript or ESLint errors occur and check `nestjs-zod` + `zod` + `@hookform/resolvers` type compatibility cleanly (using Zod `^4.x` or `^3.25.x` if resolver types conflict per `RESEARCH.md` Decision 1).

    AVOID: Ignoring peer/type incompatibilities between `zod`, `nestjs-zod`, and `@hookform/resolvers` until later waves (`RESEARCH.md` Decision 1).
    USE: `pnpm install --frozen-lockfile` verification immediately after lockfile creation.
  </action>
  <verify>
    pnpm install --frozen-lockfile
    pnpm -r typecheck
    pnpm -r lint
  </verify>
  <done>`pnpm-lock.yaml` is committed cleanly and `pnpm -r typecheck` + `pnpm -r lint` succeed across all 4 packages.</done>
</task>

## Must-Haves
- [ ] All 4 workspace packages declare exact Phase 1 dependencies and `"test": "vitest run"` scripts
- [ ] `pnpm-lock.yaml` is generated and verified with `--frozen-lockfile`
- [ ] `pnpm -r typecheck` and `pnpm -r lint` pass cleanly

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
