# Authentication and Security Architecture

## 1. Overview

BusinessFlow + RoutePulse uses a centralized authentication system to securely manage user identities and access to the platform.

Both BusinessFlow and RoutePulse share the same authentication infrastructure.

The authentication system must support:

- User registration.
- User login and logout.
- Password hashing.
- Access and refresh tokens.
- Email verification.
- Password recovery.
- Session management.
- Multi-tenant authentication.
- Role-based authorization.
- Account security.
- Secure API access.

Authentication and authorization are separate responsibilities.

Authentication identifies the user.

Authorization determines what the authenticated user can access and perform.

## 2. Authentication Strategy

The initial implementation will use:

- Email and password authentication.
- JWT-based access tokens.
- Rotating refresh tokens.
- Secure password hashing using Argon2id.
- Email verification.
- Refresh token session management.
- Backend authorization middleware.

Authentication must be centralized and shared across all platform modules.

## 3. User Registration

Registration flow:

1. User provides name, email, and password.
2. Backend validates the submitted information.
3. Backend checks email uniqueness.
4. Password is securely hashed using Argon2id.
5. User account is created.
6. Email verification is initiated.
7. User verifies their email address.
8. User can create a company or accept an invitation to an existing company.

A user account and a tenant must be separate entities.

Creating an account must not automatically grant access to an existing tenant.

## 4. User Login

Login flow:

1. User submits email and password.
2. Backend validates the credentials.
3. Backend checks account status.
4. Backend verifies email status according to authentication policy.
5. Backend creates an authenticated session.
6. Backend issues an access token.
7. Backend issues a refresh token.
8. User accesses authorized platform resources.

Invalid credentials must return a generic error without revealing whether an email address exists.

## 5. Password Security

Passwords must:

- Be hashed using Argon2id.
- Never be stored as plaintext.
- Never be logged.
- Never be returned in API responses.
- Be validated against password security requirements.

Additional protections:

- Enforce reasonable password length.
- Prevent commonly compromised passwords.
- Rate-limit login attempts.
- Support secure password changes.
- Invalidate existing sessions when required.

Password hashing parameters must be configurable and periodically reviewed.

## 6. Access Tokens

Access tokens are short-lived JWTs.

They contain:

- User ID (sub).
- Session ID (sid).
- Issuer (iss).
- Audience (aud).
- Issued-at timestamp (iat).
- Expiration timestamp (exp).
- Token identifier (jti).

Access tokens must not contain sensitive personal information or unnecessary tenant data.

Initial expiration target: 10–15 minutes.

The backend must validate:

- Token signature.
- Token expiration.
- Issuer.
- Audience.
- Required claims.
- Session validity where applicable.

## 7. Refresh Tokens

Refresh tokens are used to obtain new access tokens without requiring repeated login.

Requirements:

- Refresh tokens must be cryptographically random.
- Refresh tokens must be stored securely.
- Store only a hash of the refresh token in the database.
- Rotate refresh tokens after successful use.
- Detect refresh token reuse.
- Revoke compromised token families.
- Support logout and session revocation.

Refresh tokens must never be exposed through URLs.

## 8. Token Storage

For a browser-based application:

- Keep access tokens in memory where practical.
- Store refresh tokens in Secure, HttpOnly, SameSite cookies.
- Use HTTPS in production.
- Apply CSRF protection where cookie-based authentication requires it.
- Never store long-lived refresh tokens in localStorage.

For mobile applications, use platform-provided secure storage.

## 9. Session Management

Each authenticated device or browser session must be tracked.

### User Sessions

Important fields:

- id
- user_id
- refresh_token_hash
- device_name
- ip_address (optional)
- user_agent (optional)
- expires_at
- last_used_at
- revoked_at
- created_at

Users should be able to:

- View active sessions.
- Log out of the current session.
- Revoke individual sessions.
- Log out of all sessions.

Sensitive account changes may require reauthentication.

## 10. Multi-Tenant Authentication

Authentication identifies a global user account.

Tenant membership determines which companies the user can access.

Flow:

1. User logs in.
2. Backend identifies the authenticated user.
3. Backend retrieves active tenant memberships.
4. User selects an authorized company.
5. Backend validates the selected membership.
6. Tenant context is established for the request.
7. Tenant-scoped authorization is performed.
8. User accesses authorized modules.

Important rules:

- A user may belong to multiple tenants.
- A user may have different roles in different tenants.
- Tenant selection is not authorization.
- Every tenant switch must validate membership.
- Every tenant-scoped API request must establish an authorized tenant context.
- Switching tenants must not expose data from the previous tenant.

## 11. Email Verification

Email verification is required for newly registered accounts.

Requirements:

- Generate cryptographically secure verification tokens.
- Store token hashes rather than raw tokens.
- Set expiration times.
- Support token regeneration.
- Invalidate tokens after successful verification.
- Prevent token reuse.

Email verification must not automatically grant membership in another tenant.

## 12. Forgot Password and Reset Password

Password recovery flow:

1. User requests password recovery.
2. Backend returns a generic response.
3. Backend generates a secure reset token.
4. Reset instructions are sent to the registered email.
5. User submits the token and a new password.
6. Backend validates the token and expiration.
7. New password is securely hashed.
8. Reset token is invalidated.
9. Existing sessions are revoked according to the security policy.
10. User logs in using the new password.

Reset tokens must be single-use and securely stored.

## 13. Logout

Logout must:

- Revoke the current session.
- Invalidate the associated refresh token.
- Clear authentication cookies.
- Prevent further token refresh using that session.

Logout from one device should not automatically log out other devices unless explicitly requested.

## 14. Account Security

The platform must implement:

- Login rate limiting.
- Password reset rate limiting.
- Secure cookie configuration.
- HTTPS enforcement.
- Input validation.
- Protection against brute-force attacks.
- Protection against credential stuffing.
- Secure error handling.
- Security event logging.
- Session revocation.
- Account suspension handling.

Consider temporary login throttling and additional verification for suspicious activity.

## 15. API Security

All protected API endpoints must:

- Require valid authentication.
- Validate access tokens.
- Verify active user status.
- Establish authorized tenant context when tenant-scoped.
- Enforce RBAC permissions.
- Validate resource ownership.
- Return appropriate HTTP status codes.

Never rely on frontend authentication checks.

## 16. Database Entities

Required entities:

### users

- id
- name
- email
- password_hash
- email_verified_at
- status
- created_at
- updated_at

### user_sessions

- id
- user_id
- refresh_token_hash
- device_name
- user_agent
- ip_address
- expires_at
- last_used_at
- revoked_at
- created_at

### email_verification_tokens

- id
- user_id
- token_hash
- expires_at
- used_at
- created_at

### password_reset_tokens

- id
- user_id
- token_hash
- expires_at
- used_at
- created_at

Memberships, roles, and permissions must remain separate entities as defined in the multi-tenancy and RBAC architecture.

## 17. Security Auditing

The platform should record important security events.

Examples:

- Successful login.
- Failed login.
- Logout.
- Password change.
- Password reset.
- Email verification.
- Session revocation.
- Tenant switching.
- Account suspension.
- Role and permission changes.

Audit records must not contain passwords, raw tokens, or other authentication secrets.

## 18. Authentication Testing

Automated tests must cover:

- Successful registration.
- Duplicate email registration.
- Successful login.
- Invalid credentials.
- Expired access tokens.
- Invalid token signatures.
- Refresh token rotation.
- Refresh token reuse detection.
- Logout and session revocation.
- Password reset expiration.
- Email verification expiration.
- Suspended accounts.
- Unauthorized tenant switching.
- Inactive tenant memberships.
- Cross-tenant access attempts.
- CSRF protection where applicable.
- Login rate limiting.

## 19. Architectural Decisions

| Decision | Selected Approach |
|---|---|
| Authentication | Email + Password |
| Password Hashing | Argon2id |
| Access Token | JWT |
| Access Token Lifetime | 10–15 minutes |
| Refresh Token | Rotating opaque token |
| Refresh Token Storage | Hashed in database |
| Browser Refresh Storage | Secure HttpOnly Cookie |
| Email Verification | Required |
| Password Recovery | Single-use token |
| Session Management | Database-backed |
| Tenant Context | Membership validation |
| Authorization | RBAC |
| Transport Security | HTTPS |

## 20. Non-Negotiable Security Principles

- Never store plaintext passwords.
- Never expose authentication secrets.
- Never trust frontend-provided tenant identifiers.
- Never bypass tenant membership validation.
- Never allow unauthorized token refresh.
- Never reuse refresh tokens.
- Always validate token expiration and signature.
- Always enforce backend authorization.
- Always protect sensitive authentication operations.
- Always revoke compromised sessions.
- Authentication and tenant authorization must remain separate.