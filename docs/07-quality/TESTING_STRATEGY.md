# TESTING_STRATEGY.md
# BusinessFlow + RoutePulse — Testing & Quality Strategy

**Status:** Approved (MVP)  
**Toolchain:** Vitest (unit and integration), Supertest (HTTP API and security), Playwright (E2E).

---

## 1. Testing Pyramid

| Layer | Tool | Scope | Target |
|---|---|---|---|
| Unit Tests | Vitest | Domain state machines, price/tax/stock calculations, default-variant rules, Zod schemas | Fast, isolated, no database |
| Integration Tests | Vitest + PostgreSQL | Drizzle repositories, RLS, transactions, locks, outbox processing | Real PostgreSQL test instance |
| API & Security Tests | Vitest + Supertest | NestJS controllers, authentication, RBAC, idempotency, tenant isolation | Full HTTP pipeline |
| End-to-End Tests | Playwright | Complete multi-module user journeys | Web + API + PostgreSQL + required infrastructure |

### Testing principles

1. Test business behavior rather than implementation details.
2. Test successful, unsuccessful, and boundary scenarios.
3. Enforce critical business rules through backend tests.
4. Use real PostgreSQL for database-specific behavior.
5. Keep tests deterministic and independent.
6. Never use production data in automated tests.
7. Test concurrency, retries, and failure recovery.
8. Run relevant tests before merging changes.

---

## 2. Mandatory Multi-Tenancy & Security Test Matrix

Every tenant-owned module must include automated API and database tests.

### 2.1 Cross-Company Access Protection

Company A users must not access Company B resources.

Test unauthorized GET, PATCH, PUT, and DELETE operations against:

- Products and variants.
- Categories.
- Warehouses and inventory.
- Customers and suppliers.
- Purchase orders.
- Sales orders.
- Drivers and vehicles.
- Deliveries and routes.
- Files and attachments.
- Notifications.

Verify that:

- No unauthorized data is returned.
- No unauthorized modification or deletion occurs.
- Cross-company references are rejected.
- Responses follow the application's documented `403` or `404` resource-hiding policy.

### 2.2 Header and Body Spoofing Protection

Test attempts to override tenant context using:

- `company_id` in request bodies.
- `company_id` in query parameters.
- Company identifiers in custom headers.
- Another company's resource identifiers.
- Modified active-company selections.

The backend must derive authorization from authenticated membership, not untrusted client-supplied tenant identifiers.

### 2.3 Membership and Role Enforcement

Test:

- Suspended memberships lose access.
- Revoked memberships lose access.
- Users without required permissions receive `403 PERMISSION_DENIED`.
- Users cannot grant themselves permissions.
- Company-specific roles cannot grant access to another company.
- Drivers cannot view unassigned deliveries.
- Drivers cannot access BusinessFlow financial or supplier endpoints without permission.
- The last active Owner cannot be demoted or removed.

### 2.4 PostgreSQL RLS Verification

When RLS is enabled, verify:

1. Queries without `app.current_company_id` fail closed.
2. Missing tenant context returns no tenant-owned rows or rejects writes.
3. Company A context cannot read or modify Company B records.
4. Switching tenant context does not expose records from a previous transaction.
5. Pooled database connections do not retain stale tenant context.
6. Background jobs establish and validate tenant context correctly.

Use transaction-scoped tenant settings, such as `SET LOCAL`, where appropriate.

Test using the application's actual database role, not only a PostgreSQL superuser or table owner that may bypass RLS.

### 2.5 Authentication Security

Test:

- Invalid access tokens.
- Expired access tokens.
- Invalid refresh tokens.
- Refresh token rotation.
- Previous refresh token invalidation.
- Refresh token reuse detection.
- Session-family revocation after reuse detection.
- Logout and session revocation.
- Unauthorized access after membership revocation.

---

## 3. Critical Concurrency & Business Rule Tests

### 3.1 Default Variant Atomicity

Concurrent requests to change, deactivate, or delete the default variant must never leave a product with:

- Zero active default variants.
- Multiple active default variants.

Test transaction rollback and database constraints.

For products requiring variants, exactly one active default must remain.

### 3.2 Inventory Over-Reservation Prevention

Create two different sales orders competing for the same limited stock.

Run concurrent:

`POST /sales-orders/:id/confirm`

Expected result:

- Only the order with sufficient available inventory succeeds.
- The competing order receives `409 INSUFFICIENT_STOCK`.
- Available quantity never becomes negative.
- Stock reservations remain consistent.
- Failed transactions do not leave partial reservations.

Test both sequential and concurrent requests.

### 3.3 Idempotency

Test requests using the same `Idempotency-Key` for:

- `POST /sales-orders/:id/confirm`
- `POST /purchase-orders/:id/receive`
- `POST /routepulse/deliveries`

Expected behavior:

- Replaying the same request returns the original result.
- No duplicate stock movements are created.
- No duplicate deliveries are created.
- No duplicate purchase receipts are recorded.
- Concurrent requests using the same key do not execute the business operation twice.

Also verify that reusing an idempotency key with a different request payload is rejected.

Idempotency records must be scoped appropriately, including tenant and operation identity.

### 3.4 Conflicting Driver and Vehicle Assignments

Test concurrent assignments involving:

- The same driver.
- The same vehicle.
- Overlapping delivery schedules.
- Inactive drivers or vehicles.
- Assignments belonging to different companies.

Expected result:

- Conflicting assignments are rejected.
- Invalid assignments return the documented conflict response, such as `409 CONFLICTING_ASSIGNMENT`.
- No duplicate active assignment is created.

Apply the scheduling rules defined in `BUSINESS_RULES.md`.

---

## 4. BusinessFlow Testing

### Products and Variants

Test:

- Product creation and updates.
- Duplicate SKU handling.
- Product deactivation.
- Variant creation and updates.
- Default variant selection.
- Default replacement.
- Deactivation of default variants.
- Historical variant references.
- Invalid cross-company references.

### Inventory

Test:

- Stock increases and decreases.
- Stock adjustments with reasons.
- Available quantity calculations.
- Stock reservations and releases.
- Insufficient inventory.
- Warehouse transfers, if implemented.
- Concurrent stock updates.
- Duplicate stock movement prevention.

### Sales Orders

Test:

- Order creation and updates.
- Item validation.
- Price and tax calculations.
- Historical price snapshots.
- Order confirmation.
- Invalid lifecycle transitions.
- Stock reservation.
- Cancellation and reservation release.
- Duplicate confirmation requests.

### Purchase Orders

Test:

- Purchase creation.
- Purchase confirmation.
- Full receiving.
- Partial receiving, if supported.
- Excess receiving prevention.
- Stock movement creation.
- Duplicate receipt prevention.
- Purchase cancellation.

---

## 5. RoutePulse Testing

### Deliveries

Test:

- Delivery creation.
- Delivery creation from eligible sales orders.
- Invalid sales order references.
- Duplicate delivery prevention.
- Delivery item allocation.
- Partial delivery allocation, if supported.
- Valid and invalid status transitions.
- Delivery cancellation.
- Successful delivery.
- Failed delivery with mandatory failure reason.
- Delivery rescheduling or reassignment, if supported.

### Drivers and Vehicles

Test:

- Creation and updates.
- Deactivation.
- Assignment eligibility.
- Conflicting assignments.
- Cross-company assignment attempts.
- Assignment history preservation.

### Proof of Delivery

Test:

- Required completion fields.
- Proof image upload.
- File type and size validation.
- Unauthorized file access.
- Cross-company file access.
- Missing mandatory delivery evidence.
- Failed uploads and cleanup.

---

## 6. Cross-Module Integration Testing

### Sales Order to Delivery

Verify:

1. Eligible sales orders can generate deliveries.
2. Ineligible sales orders cannot generate deliveries.
3. Delivery references the correct sales order.
4. Delivery items reference the correct order items.
5. Tenant ownership is consistent.
6. Allocated quantities do not exceed eligible quantities.
7. Duplicate delivery creation is prevented.

### Delivery Status Synchronization

Verify:

1. RoutePulse validates and updates delivery status.
2. The outbox event is inserted in the same database transaction.
3. The event is dispatched successfully.
4. BusinessFlow processes the event.
5. The correct sales order fulfillment information is updated.
6. Duplicate events do not repeat business effects.
7. Failed events can be retried.
8. Events cannot update another company's sales order.

### Failure Scenarios

Test:

- Transaction rollback.
- Outbox insertion failure.
- Dispatcher crash.
- Worker crash.
- Duplicate event delivery.
- Consumer failure.
- Retry exhaustion.
- Invalid event payload.
- Unsupported event version.
- Recovery of pending outbox events.

The outbox is the durable event record. pg-boss is the job processing mechanism. Test both independently and together.

---

## 7. Infrastructure Testing

### PostgreSQL and Drizzle

Test:

- Database migrations.
- Unique constraints.
- Foreign key constraints.
- Composite tenant constraints.
- RLS policies.
- Transaction rollback.
- Concurrent updates.
- Row-level locking using `FOR UPDATE`.
- Important database indexes.

### pg-boss and Transactional Outbox

Test:

- Job creation.
- Job execution.
- Retry behavior.
- Duplicate job execution.
- Failed jobs.
- Pending event recovery.
- Idempotent event consumers.

### Object Storage

Test:

- Upload.
- Download.
- File validation.
- Unauthorized access.
- Tenant isolation.
- Temporary URL expiration.
- Failed upload cleanup.
- Deletion retry behavior.

### Notifications

Test:

- Notification creation.
- Correct recipient selection.
- Read and unread state.
- Tenant isolation.
- Duplicate notification prevention where required.
- Provider failure and retry behavior.

---

## 8. API and Contract Testing

Test all important HTTP endpoints for:

- Request validation.
- Authentication.
- Authorization.
- Tenant context.
- Response schema.
- HTTP status codes.
- Error response format.
- Pagination.
- Filtering.
- Sorting.
- Invalid identifiers.
- Invalid state transitions.
- Idempotency behavior.

Validate API responses against the documented API contracts.

Do not expose database errors, stack traces, or internal implementation details in API responses.

---

## 9. Frontend Component Testing

Use Vitest and React Testing Library.

Test:

- Form validation.
- Data table sorting and filtering.
- Pagination.
- Confirmation dialogs.
- Status badges.
- Permission-based navigation.
- Loading states.
- Empty states.
- Error states.
- Toast notifications.
- Responsive navigation.
- Keyboard accessibility.

Frontend permission checks must be tested for correct presentation, but backend authorization remains the security boundary.

---

## 10. MVP End-to-End Smoke Flow

Use Playwright to verify the following complete workflow.

1. Register a user.
2. Verify email using the test email mechanism.
3. Create Company A.
4. Create Company B with a separate user and membership.
5. Create a product with variants in Company A.
6. Verify default variant rules.
7. Create a warehouse.
8. Record a stock adjustment or receive a purchase order.
9. Create a customer.
10. Create and confirm a sales order.
11. Verify stock reservation.
12. Create a delivery from the sales order.
13. Assign a driver and vehicle.
14. Start delivery.
15. Complete delivery with required proof of delivery.
16. Verify delivery outcome synchronization.
17. Verify the sales order fulfillment status.
18. Authenticate as Company B and verify that Company A records are inaccessible.
19. Authenticate as Company A and verify that Company B records are inaccessible.

Asynchronous workflows must be verified by observing their actual completed state, not by assuming that enqueueing a job means processing has finished.

---

## 11. Test Data Management

Rules:

- Never use production data.
- Use reusable factories or fixtures.
- Generate unique identifiers where required.
- Keep test data independent between tests.
- Clean up after execution.
- Avoid test execution order dependencies.
- Include multiple companies in tenant isolation tests.
- Apply the actual database migrations to test databases.
- Reset or isolate database state between test runs.

Create reusable factories for:

- Users.
- Companies.
- Memberships.
- Roles.
- Products.
- Variants.
- Warehouses.
- Customers.
- Sales orders.
- Purchase orders.
- Drivers.
- Vehicles.
- Deliveries.

---

## 12. Test Organization

Suggested structure:

```text
apps/
├── api/
│   └── src/
│       ├── modules/
│       │   ├── businessflow/
│       │   └── routepulse/
│       └── test/
│           ├── integration/
│           ├── security/
│           └── e2e/
│
└── web/
    └── src/
        ├── components/
        └── test/

tests/
└── e2e/
    ├── authentication/
    ├── businessflow/
    ├── routepulse/
    └── multi-tenancy/
```

The exact location may be adjusted to match the repository structure.

---

## 13. Continuous Integration and Verification Gates

Automated checks must run before changes are merged.

Recommended pipeline:

```text
Code Changes
     |
     v
Install Dependencies
     |
     v
Lint
     |
     v
Typecheck
     |
     v
Unit Tests
     |
     v
Integration Tests
     |
     v
API and Security Tests
     |
     v
Build
     |
     v
E2E Smoke Tests
     |
     v
Verification Report
     |
     v
Merge Approval
```

### Required Commands

Use the actual package scripts configured in the repository.

Expected commands include:

```bash
pnpm install --frozen-lockfile

pnpm -r typecheck

pnpm --filter api test

pnpm --filter web test

pnpm -r lint

pnpm -r build
```

Run database integration and E2E tests against isolated test infrastructure.

### GSD Verification

Before marking a task, wave, or phase complete:

- Run the relevant verification commands.
- Capture actual command output.
- Record passed and failed checks.
- Record known limitations.
- Store verification evidence in the relevant GSD report.

Never mark a task complete based only on code generation or visual inspection.

---

## 14. Coverage Expectations

Coverage is a quality indicator, not proof of correctness.

| Test category | Initial target |
|---|---:|
| Critical business logic | 90%+ |
| Backend services | 80%+ |
| Backend overall | 80%+ |
| Frontend components | 70%+ |
| Critical E2E workflows | All defined MVP workflows |

Prioritize coverage for:

- Tenant isolation.
- Authentication and authorization.
- Inventory consistency.
- Product default-variant invariants.
- Sales order lifecycle.
- Delivery lifecycle.
- Cross-module event processing.

Do not write meaningless tests merely to increase coverage percentages.

---

## 15. Definition of Done

A feature is complete only when:

- Business rules are implemented.
- Input validation is implemented.
- Authentication and authorization are enforced.
- Tenant isolation is verified.
- Relevant unit tests are added.
- Relevant integration tests are added.
- API security tests are added where applicable.
- Frontend interactions are tested where applicable.
- Critical E2E workflows are updated where necessary.
- Typecheck passes.
- Lint passes.
- Build succeeds.
- Relevant documentation is updated.
- GSD verification evidence is recorded.

---

## 16. MVP Testing Priorities

### Priority 1 — Security and Data Integrity

- Tenant isolation.
- Authentication.
- Authorization.
- Database constraints.
- RLS.
- Transaction handling.

### Priority 2 — Core Business Rules

- Product and variant rules.
- Inventory operations.
- Sales order lifecycle.
- Purchase receiving.

### Priority 3 — RoutePulse

- Delivery lifecycle.
- Driver and vehicle assignment.
- Delivery outcomes.
- Proof of delivery.

### Priority 4 — Integrations

- Sales order to delivery.
- Transactional outbox.
- pg-boss retries.
- Idempotent event processing.
- Notifications.

### Priority 5 — User Experience

- Frontend component tests.
- Responsive behavior.
- Accessibility.
- End-to-end workflows.

---

## 17. Final Quality Standard

The application must not be considered production-ready merely because the UI works or API endpoints return successful responses.

Production readiness requires evidence that:

- Business rules are enforced.
- Company data is isolated.
- Unauthorized actions are rejected.
- Database transactions preserve consistency.
- Concurrent operations do not corrupt data.
- Background jobs recover from failures.
- Cross-module integrations are reliable.
- Critical workflows are tested end to end.
- The application can be built and deployed reproducibly.