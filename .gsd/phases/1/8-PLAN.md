---
phase: 1
plan: 8
wave: 6
depends_on: ["07"]
files_modified:
  - apps/api/src/common/decorators/public.decorator.ts
  - apps/api/src/common/decorators/current-user.decorator.ts
  - apps/api/src/common/guards/jwt-auth.guard.ts
  - apps/api/src/common/guards/csrf-origin.guard.ts
  - apps/api/src/modules/audit-logs/audit-logs.module.ts
  - apps/api/src/modules/audit-logs/audit-logs.service.ts
  - apps/api/src/modules/auth/auth.module.ts
  - apps/api/src/modules/auth/auth.service.ts
  - apps/api/src/modules/auth/auth.controller.ts
  - apps/api/src/modules/users/users.module.ts
  - apps/api/src/modules/users/users.service.ts
  - apps/api/src/modules/users/users.controller.ts
  - apps/api/src/app.module.ts
  - apps/api/src/test/security/auth-security.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Unverified users cannot authenticate (POST /api/v1/auth/login rejects unverified email after Argon2id check)"
    - "Access tokens are 15m JWTs carrying sub, sid, iss, aud, and jti; refresh tokens are opaque random secrets stored hashed in HttpOnly SameSite=Lax cookies"
    - "Refresh rotation uses conditional atomic DB updates; replaying an already-rotated refresh token revokes the entire token family immediately"
    - "Cookie-backed auth endpoints (/auth/refresh, /auth/logout) enforce Origin/Referer validation against CSRF"
    - "Password reset revokes all active user_sessions and writes sanitized audit_logs without secrets"
  artifacts:
    - "apps/api/src/modules/auth/auth.service.ts and auth.controller.ts implement register, verify-email, resend-verification, login, refresh, logout, me, forgot-password, reset-password"
    - "apps/api/src/modules/users/users.controller.ts implements GET /me, PATCH /me, PATCH /me/password, GET /me/sessions, DELETE /me/sessions/:sessionId"
    - "apps/api/src/modules/audit-logs/audit-logs.service.ts records global and tenant audit events safely"
    - "apps/api/src/test/security/auth-security.spec.ts passes all auth, rotation/reuse, CSRF, session, and rate-limit Supertest checks"
  key_links:
    - "AuthService enqueues verification and password-reset emails via OutboxService inside the same DB transaction"
    - "JwtAuthGuard validates JWT claims, active non-revoked session, and ACTIVE user status on every protected endpoint"
---

# Plan 1.8: Authentication, Rotating Sessions, User Self-Service & Audit Logger (`apps/api`)

## Objective
Implement global identity, authentication, session security, and audit logging in `apps/api`: Argon2id hashing, strict email-verified login gate, 15m JWT access tokens, rotating HttpOnly refresh cookies with atomic single-use rotation and reuse-family revocation, CSRF Origin/Referer protection on cookie endpoints, password reset/change with session revocation, user session management, and `AuditLogsService`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-007`)
- `.gsd/phases/1/RESEARCH.md` (§4)
- `docs/02-architecture/API.md` (§3, §4.3)
- `docs/05-security/AUTHENTICATION_SECURITY.md`
- `docs/07-quality/TESTING_STRATEGY.md` (§2.5)

## Tasks

<task type="auto">
  <name>Implement AuditLogsService, JwtAuthGuard, registration, email verification, and strict verified login</name>
  <files>
    apps/api/src/common/decorators/public.decorator.ts
    apps/api/src/common/decorators/current-user.decorator.ts
    apps/api/src/common/guards/jwt-auth.guard.ts
    apps/api/src/modules/audit-logs/audit-logs.module.ts
    apps/api/src/modules/audit-logs/audit-logs.service.ts
    apps/api/src/modules/auth/auth.module.ts
    apps/api/src/modules/auth/auth.service.ts
    apps/api/src/modules/auth/auth.controller.ts
  </files>
  <action>
    Build `AuditLogsService`, global `JwtAuthGuard`, and registration/verification/login endpoints.

    Steps:
    1. Create `AuditLogsService.record(tx, entry)` writing to `audit_logs` (`companyId` nullable, `userId`, `action`, `entityType`, `entityId`, `oldValues`, `newValues`, `ipAddress`) with recursive redaction stripping sensitive keys (`password`, `passwordHash`, `token`, `refreshToken`, `secret`) (`AUTHENTICATION_SECURITY.md` §17).
    2. Create `@Public()`, `@CurrentUser()`, and global `JwtAuthGuard` validating Bearer JWT (`sub`, `sid`, `iss`, `aud`, `jti`), confirming `users.status === 'ACTIVE'` and `user_sessions.revoked_at IS NULL AND expires_at > NOW()`, and attaching `{ userId, sessionId, email, name }` to `request.user`.
    3. Implement in `AuthService` & `AuthController` (`/api/v1/auth`):
       - `POST /register` (`@Public()`): normalize email, return `409 CONFLICT` on duplicate email, hash password with `argon2.hash(password, { type: argon2.argon2id })`, insert user (`ACTIVE`, `email_verified_at = null`), generate 32-byte token (store SHA-256 hash in `email_verification_tokens` with 24h TTL), enqueue `core.auth.verification_email.v1` via `OutboxService`, log `auth.register`.
       - `POST /verify-email` (`@Public()`): validate unused unexpired token hash, mark `used_at = NOW()` + `users.email_verified_at = NOW()`, log `auth.email_verified`.
       - `POST /resend-verification` (`@Public()`, rate-limited): always return generic 200 `{ message }`; if user exists & unverified, invalidate prior unused tokens and enqueue new outbox verification email.
       - `POST /login` (`@Public()`, rate-limited): verify email + Argon2id password (`401 UNAUTHENTICATED` generic error on mismatch); check `status !== 'ACTIVE'` -> `403 ACCOUNT_SUSPENDED`; check `email_verified_at === null` -> `403 EMAIL_NOT_VERIFIED` (`DECISION-007`); create `user_sessions` (`token_family_id`, hashed 32-byte refresh token, `active_company_id` if user has exactly 1 active membership else `null`), issue 15m JWT + `HttpOnly; SameSite=Lax; Path=/api/v1/auth` refresh cookie, log `auth.login`.
       - `GET /me`: return `{ user, activeCompanyId, memberships: [], permissions: [] }` (populated with active memberships & permissions in Plan 1.9).

    AVOID: Returning `passwordHash` or raw tokens in API responses, or allowing unverified users to log in (`DECISION-007`, `AUTHENTICATION_SECURITY.md` §20).
    USE: Argon2id (`type: argon2.argon2id`) and SHA-256 hashed opaque tokens.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>Registration, email verification, strict login, `JwtAuthGuard`, and `AuditLogsService` compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement CSRF Origin guard, atomic refresh rotation with reuse detection, logout, and password recovery</name>
  <files>
    apps/api/src/common/guards/csrf-origin.guard.ts
    apps/api/src/modules/auth/auth.service.ts
    apps/api/src/modules/auth/auth.controller.ts
  </files>
  <action>
    Implement cookie-backed refresh rotation security, logout, and password recovery flows (`AUTHENTICATION_SECURITY.md` §7-13, `API.md` §3, `DECISION-007`).

    Steps:
    1. Create `CsrfOriginGuard` on `POST /auth/refresh` and `POST /auth/logout`: validates `Origin` (or `Referer` origin fallback) against configured `CORS_ORIGIN` / `APP_URL`, rejecting mismatched origins with `403 TENANT_ACCESS_DENIED` (allowing absent Origin header only for non-browser CLI/Supertest requests without an Origin header, while strictly rejecting spoofed origins).
    2. Implement `POST /auth/refresh` (`@Public()`, `@UseGuards(CsrfOriginGuard)`):
       - Hash presented cookie token `presentedHash`.
       - Query `user_sessions` matching `refresh_token_hash = presentedHash` OR `previous_refresh_token_hash = presentedHash`.
       - If missing, expired, or `revoked_at IS NOT NULL`, clear cookie and return `401 UNAUTHENTICATED`.
       - If `refresh_token_hash !== presentedHash` (replayed rotated token!), revoke ALL sessions sharing `token_family_id` (`revoked_at = NOW()`), record `auth.refresh_reuse_detected` in `audit_logs`, clear cookie, and return `401 UNAUTHENTICATED`.
       - Execute atomic conditional update `UPDATE user_sessions SET previous_refresh_token_hash = $presentedHash, refresh_token_hash = $newHash, rotated_at = NOW(), last_used_at = NOW(), expires_at = $newExp WHERE id = $sid AND refresh_token_hash = $presentedHash AND revoked_at IS NULL RETURNING *`. If 0 rows updated (concurrent race loser), return `401` without issuing a duplicate token.
       - Return fresh 15m JWT + rotated HttpOnly cookie.
    3. Implement `POST /auth/logout` (`@Public()`, `@UseGuards(CsrfOriginGuard)`): revokes session if cookie/JWT present, clears cookie, logs `auth.logout`.
    4. Implement `POST /auth/forgot-password` (`@Public()`, rate-limited, generic 200 response, 1h hashed token + outbox) and `POST /auth/reset-password` (`@Public()`, validates token, Argon2id hash update, marks token `used_at`, revokes ALL active `user_sessions` for user, logs `auth.password_reset`).

    AVOID: Accepting a previously rotated refresh token in sequential replay (`TESTING_STRATEGY.md` §2.5) or leaving sessions alive after password reset (`AUTHENTICATION_SECURITY.md` §12).
    USE: Atomic conditional `UPDATE ... WHERE refresh_token_hash = $old` + family-wide revocation on reuse detection.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>Atomic refresh rotation, reuse detection, CSRF Origin guard, logout, and password reset compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement UsersModule self-service & sessions API and Supertest auth security test suite</name>
  <files>
    apps/api/src/modules/users/users.module.ts
    apps/api/src/modules/users/users.service.ts
    apps/api/src/modules/users/users.controller.ts
    apps/api/src/app.module.ts
    apps/api/src/test/security/auth-security.spec.ts
  </files>
  <action>
    Implement `UsersModule` (`API.md` §4.3, `AUTHENTICATION_SECURITY.md` §9) and verify all auth/session security guarantees via Supertest.

    Steps:
    1. Implement `UsersService` and `UsersController` (`/api/v1/users`):
       - `GET /me`: return current user profile.
       - `PATCH /me`: update user `name` (`UpdateProfileSchema`), log `user.profile_updated`.
       - `PATCH /me/password`: verify `currentPassword` with Argon2id (`401` on mismatch), update hash, revoke all OTHER active sessions for user, log `user.password_changed`.
       - `GET /me/sessions`: list user's sessions (`isCurrent` boolean, never exposing `refreshTokenHash`).
       - `DELETE /me/sessions/:sessionId`: scope delete/revoke strictly to `(id = sessionId AND user_id = currentUser.userId)` (`404` otherwise), set `revoked_at = NOW()`, log `user.session_revoked`.
    2. Register `AuthModule`, `UsersModule`, `AuditLogsModule`, and global `APP_GUARD` `JwtAuthGuard` in `AppModule`.
    3. Write `apps/api/src/test/security/auth-security.spec.ts` using Supertest + `resetTestDb()` (`TEST_DATABASE_URL`) covering:
       - Register -> duplicate email `409` -> unverified login `403 EMAIL_NOT_VERIFIED` -> verify email -> login returns JWT + HttpOnly `SameSite=Lax` cookie.
       - Bad credentials return generic `401`; suspended user rejected (`403`).
       - Tampered/expired JWT rejected (`401`).
       - Refresh rotates token; replaying old refresh token returns `401` AND revokes session family (new token rejected too).
       - Concurrent refresh requests (`Promise.all`) yield at most 1 successful rotation.
       - Malicious `Origin: https://evil.example` on `/auth/refresh` and `/auth/logout` returns `403`.
       - `/auth/logout` and `/auth/reset-password` revoke sessions; User A cannot revoke User B's session (`404`).
       - Rate limiter returns `429` after repeated login attempts.

    AVOID: Allowing User A to view or revoke User B's sessions, or leaving public auth endpoints unthrottled (`AUTHENTICATION_SECURITY.md` §14, §18).
    USE: Global `JwtAuthGuard` + opt-in `@Public()` + full Supertest HTTP assertions.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/auth-security.spec.ts
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
  </verify>
  <done>`UsersModule` works and all Supertest authentication, refresh rotation/reuse, CSRF, session isolation, and rate-limit tests pass.</done>
</task>

## Must-Haves
- [ ] Strict email verification gate blocks unverified logins while preserving generic bad-credential errors
- [ ] Atomic refresh rotation invalidates old token immediately and revokes the entire token family on reuse
- [ ] CSRF `Origin`/`Referer` guard protects cookie-backed `/auth/refresh` and `/auth/logout`
- [ ] Users can update profile, change password (revoking other sessions), and view/revoke own sessions

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
