---
phase: 1
plan: 11
wave: 8
depends_on: ["03", "05", "09"]
files_modified:
  - apps/web/postcss.config.mjs
  - apps/web/src/app/globals.css
  - apps/web/src/app/layout.tsx
  - apps/web/src/lib/api-client.ts
  - apps/web/src/providers/auth-provider.tsx
  - apps/web/src/app/(auth)/layout.tsx
  - apps/web/src/app/(auth)/login/page.tsx
  - apps/web/src/app/(auth)/register/page.tsx
  - apps/web/src/app/(auth)/verify-email/page.tsx
  - apps/web/src/app/(auth)/forgot-password/page.tsx
  - apps/web/src/app/(auth)/reset-password/page.tsx
  - apps/web/src/app/invitations/accept/page.tsx
  - apps/web/vitest.config.ts
  - apps/web/src/test/auth-client.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Access tokens are stored exclusively in memory (never localStorage), while refresh uses HttpOnly cookies"
    - "Concurrent 401 responses trigger exactly one single-flight POST /api/v1/auth/refresh call"
    - "Company switching clears TanStack Query cache (queryClient.clear()) and updates X-Company-Id header"
    - "Auth pages (/login, /register, /verify-email, /forgot-password, /reset-password, /invitations/accept) validate via @workspace/shared Zod schemas and react-hook-form"
  artifacts:
    - "apps/web/src/app/globals.css imports @workspace/ui/styles/globals.css and configures @source for Tailwind v4 scanning"
    - "apps/web/src/lib/api-client.ts implements centralized fetch wrapper, single-flight refresh, and X-Company-Id injection"
    - "apps/web/src/providers/auth-provider.tsx exports AppProviders, AuthProvider, and useAuth"
    - "apps/web/src/test/auth-client.test.tsx passes Vitest tests for single-flight refresh, cache clearing, and auth form validation"
  key_links:
    - "API client sends credentials: 'include' for HttpOnly cookie endpoints and Authorization: Bearer for protected routes"
    - "Login page surfaces resend-verification control when backend returns EMAIL_NOT_VERIFIED"
---

# Plan 1.11: Next.js Foundation, Single-Flight Auth Client & Public Auth Pages (`apps/web`)

## Objective
Wire Next.js App Router (`apps/web`) with Tailwind v4 + `@workspace/ui` theme tokens, TanStack Query, an in-memory + single-flight refreshing API client (`X-Company-Id` injection + `queryClient.clear()` on tenant switch), `AuthProvider`, and all Phase 1 public Auth & Invitation pages (`/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/invitations/accept`).

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-007`)
- `.gsd/phases/1/RESEARCH.md` (§2, §4)
- `docs/03-design/DESIGN.md` (§3.3, §11, §13)
- `docs/05-security/AUTHENTICATION_SECURITY.md` (§8, §11, §12)

## Tasks

<task type="auto">
  <name>Configure Tailwind v4 @workspace/ui styling, centralized API client (single-flight refresh), and AppProviders</name>
  <files>
    apps/web/postcss.config.mjs
    apps/web/src/app/globals.css
    apps/web/src/app/layout.tsx
    apps/web/src/lib/api-client.ts
    apps/web/src/providers/auth-provider.tsx
  </files>
  <action>
    Implement Next.js styling, in-memory token store + API transport, and auth/tenant session management.

    Steps:
    1. Create `postcss.config.mjs` (`@tailwindcss/postcss`) and `apps/web/src/app/globals.css` importing `@workspace/ui/styles/globals.css` and adding `@source "../../../../packages/ui/src";` for Tailwind v4 utility scanning (`RESEARCH.md` §2).
    2. Create `api-client.ts` managing in-memory `accessToken` and `activeCompanyId` (never stored in `localStorage`):
       - Targets `NEXT_PUBLIC_API_URL` (default `http://localhost:4000/api/v1`).
       - Sends `Authorization: Bearer <accessToken>` and `X-Company-Id: <activeCompanyId>` when set; uses `credentials: 'include'` on auth cookie requests.
       - Implements single-flight `refreshAccessToken()` coalescing concurrent refreshes via shared Promise (plus `navigator.locks.request('bf-auth-refresh', ...)` + `BroadcastChannel('bf-auth')` when available in browser to prevent multi-tab concurrent refresh races).
       - On `401 UNAUTHENTICATED` (excluding `/auth/login` and `/auth/refresh`), awaits `refreshAccessToken()`, retries the failed request once, or clears auth state if refresh fails.
       - Throws typed `ApiClientError` carrying `{ status, code, message, details }`.
    3. Create `auth-provider.tsx` exporting `AppProviders` (`ThemeProvider`, `QueryClientProvider`, `ToastProvider`, `AuthProvider`) and `useAuth` (bootstraps via silent `POST /auth/refresh` -> `GET /auth/me`, exposes `login`, `logout`, `refreshSession`, and `switchCompany(companyId)` calling `PATCH /companies/current`, updating `activeCompanyId`, and executing `queryClient.clear()` per `DESIGN.md` §3.3).
    4. Update `app/layout.tsx` loading `Inter` font and wrapping `{children}` with `AppProviders`.

    AVOID: Persisting access/refresh tokens in `localStorage`, or retaining cached TanStack Query data across company switches (`AUTHENTICATION_SECURITY.md` §8, `DESIGN.md` §3.3).
    USE: In-memory token closure + single-flight `/auth/refresh` + `queryClient.clear()`.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>Tailwind v4 `@workspace/ui` CSS wiring, centralized single-flight API client, and `AuthProvider` compile cleanly.</done>
</task>

<task type="auto">
  <name>Build Auth, Email Verification, Password Recovery, and Invitation Acceptance pages</name>
  <files>
    apps/web/src/app/(auth)/layout.tsx
    apps/web/src/app/(auth)/login/page.tsx
    apps/web/src/app/(auth)/register/page.tsx
    apps/web/src/app/(auth)/verify-email/page.tsx
    apps/web/src/app/(auth)/forgot-password/page.tsx
    apps/web/src/app/(auth)/reset-password/page.tsx
    apps/web/src/app/invitations/accept/page.tsx
  </files>
  <action>
    Implement all Phase 1 public auth and invitation pages using `@workspace/ui` (`Card`, `FormField`, `Input`, `Button`, `Toast`) and `@workspace/shared` Zod schemas with `react-hook-form` (`zodResolver`).

    Steps:
    1. Create `(auth)/layout.tsx` centered auth card container with BusinessFlow + RoutePulse branding.
    2. Build `/login`: `LoginSchema` form; when backend returns `EMAIL_NOT_VERIFIED`, renders an inline alert with "Resend verification email" button (`POST /auth/resend-verification`); redirects authenticated users to `redirect` param, `/onboarding/company` (when `memberships.length === 0`), or `/dashboard`.
    3. Build `/register`: `RegisterSchema` form (`name`, `email`, `password`), submits `POST /auth/register`, displays "Verify your email" confirmation panel.
    4. Build `/verify-email`: consumes `?token=...` via `POST /auth/verify-email` (with manual token fallback), displays loading/success/error state + link to `/login`.
    5. Build `/forgot-password` and `/reset-password`: `ForgotPasswordSchema` generic success message; `ResetPasswordSchema` reading `?token=...` and redirecting to `/login`.
    6. Build `/invitations/accept`: reads `?token=...`; prompts login/register preserving `redirect=/invitations/accept?token=...` if unauthenticated; executes `POST /api/v1/invitations/accept` when authenticated, refreshes `/auth/me`, clears query cache, and routes to `/dashboard`.

    AVOID: Duplicating validation rules in JSX instead of importing `@workspace/shared` schemas, or permitting double form submit (`DESIGN.md` §6.2).
    USE: `react-hook-form` + `zodResolver` + `isSubmitting` disabled states.
  </action>
  <verify>
    pnpm --filter @workspace/web typecheck
  </verify>
  <done>All 6 auth and invitation acceptance pages compile cleanly with shared Zod schemas.</done>
</task>

<task type="auto">
  <name>Configure Vitest and test single-flight refresh, tenant cache reset, and auth forms</name>
  <files>
    apps/web/vitest.config.ts
    apps/web/src/test/auth-client.test.tsx
  </files>
  <action>
    Configure Vitest for `apps/web` (`jsdom`, `@vitejs/plugin-react`, tsconfig paths) and verify client security and form validation behaviors.

    Steps:
    1. Create `apps/web/vitest.config.ts`.
    2. Write `apps/web/src/test/auth-client.test.tsx` verifying:
       - 5 concurrent API calls hitting `401` trigger `POST /api/v1/auth/refresh` **exactly once** (single-flight deduplication) and retry all 5 calls with the new access token.
       - Failed refresh clears in-memory token without infinite loop.
       - `X-Company-Id` header tracks `activeCompanyId`, and `switchCompany` invokes `PATCH /companies/current` and `queryClient.clear()`.
       - `LoginPage` validates inputs with `LoginSchema` and shows "Resend verification email" CTA on `EMAIL_NOT_VERIFIED`.
       - `RegisterPage` enforces `RegisterSchema` password complexity rules.

    AVOID: Testing with `localStorage` tokens or skipping concurrent 401 coalescing assertions (`DECISION-007`).
    USE: `vi.fn()` fetch mocks + `Promise.all` concurrency assertions + RTL user interactions.
  </action>
  <verify>
    pnpm --filter @workspace/web test -- src/test/auth-client.test.tsx
    pnpm --filter @workspace/web typecheck
    pnpm --filter @workspace/web lint
  </verify>
  <done>`apps/web` auth client & form tests, typecheck, and ESLint pass cleanly.</done>
</task>

## Must-Haves
- [ ] Access token stays strictly in memory; concurrent 401s coalesce into a single `/auth/refresh` request
- [ ] Switching companies clears TanStack Query cache and updates `X-Company-Id`
- [ ] `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, and `/invitations/accept` validate via `@workspace/shared` and render with `@workspace/ui`

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
