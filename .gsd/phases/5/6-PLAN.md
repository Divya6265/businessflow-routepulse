---
phase: 5
plan: 6
wave: 3
depends_on:
  - 4
files_modified:
  - apps/api/src/modules/finance/payments/payments.dto.ts
  - apps/api/src/modules/finance/payments/payments.service.ts
  - apps/api/src/modules/finance/payments/payments.controller.ts
  - apps/api/src/modules/finance/payments/payments.module.ts
  - apps/api/src/test/integration/finance-payments.spec.ts
autonomous: true

must_haves:
  truths:
    - "Payments can only be recorded against ISSUED or PARTIALLY_PAID invoices, strictly validated against remaining balance using exact bigint minor units"
    - "SELECT ... FOR UPDATE locks the invoice row before checking balance, preventing concurrent overpayment when two payments race for the same invoice"
    - "Recording a payment transitions the invoice to PARTIALLY_PAID or PAID (with paidAt) and supports Idempotency-Key replay & mismatch rejection"
    - "Voiding a payment locks invoice then payment, recomputes amount_paid from remaining ACTIVE payments (zero drift), transitions invoice back to ISSUED or PARTIALLY_PAID, and prevents double-void"
  artifacts:
    - "apps/api/src/modules/finance/payments/payments.service.ts"
    - "apps/api/src/modules/finance/payments/payments.controller.ts"
    - "apps/api/src/modules/finance/payments/payments.module.ts"
    - "apps/api/src/test/integration/finance-payments.spec.ts"
---

# Plan 5.6: Backend Payments Module (Idempotency, Row Locking & Concurrency)

## Objective
Implement the Invoice Payments sub-module inside `apps/api/src/modules/finance/payments/` with `Idempotency-Key` support, `SELECT ... FOR UPDATE` row locking to prevent concurrent overpayment, automatic `PARTIALLY_PAID` / `PAID` status transitions, exact active-sum payment void reversals, audit logs, and live PostgreSQL concurrency tests.

## Context
Load these files for context:
- packages/shared/src/finance/payments.schema.ts
- packages/shared/src/common/money.ts
- apps/api/src/infrastructure/database/schema/finance.schema.ts
- apps/api/src/common/idempotency/idempotency.service.ts
- apps/api/src/modules/audit-logs/audit-logs.service.ts

## Tasks

<task type="auto">
  <name>Implement PaymentsModule (DTOs, Service, Controller)</name>
  <files>
    apps/api/src/modules/finance/payments/payments.dto.ts
    apps/api/src/modules/finance/payments/payments.service.ts
    apps/api/src/modules/finance/payments/payments.controller.ts
    apps/api/src/modules/finance/payments/payments.module.ts
  </files>
  <action>
    1. `payments.dto.ts`: Create `nestjs-zod` DTOs via `createZodDto(...)` for `PaymentQueryDto`, `CreatePaymentDto`, `VoidPaymentDto`.
    2. `payments.service.ts`:
       - `list(companyId, query)`: joins `invoices` (for `invoiceNumber`, `customerId`, `customerNameSnapshot`), filters `invoiceId`, `status`, `paymentMethod`, `from`, `to`, `search` (`paymentNumber`, `reference`, `invoiceNumber`, `customerNameSnapshot`), paginated with `meta`.
       - `getById(companyId, id)`: returns full `PaymentSummary` with invoice number & customer name (`404` if missing or cross-tenant).
       - `record(companyId, userId, input, idempotencyKey, ipAddress)`: wraps in `runInTenantTransaction(companyId)` + `idempotencyService.execute({ tx, companyId, endpoint: 'POST /api/v1/finance/payments', idempotencyKey, requestPayload: input, statusCode: 201, execute })`. Inside `execute`:
         - Lock `invoices` row with `.for('update')` (`404` if missing).
         - Require `invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID'` (reject `DRAFT`, `PAID`, `VOID` with `409 INVALID_STATUS_TRANSITION`).
         - Parse `amountMinor = parseMoneyToMinorUnits(input.amount)`, `totalMinor = parseMoneyToMinorUnits(invoice.totalAmount)`, `paidMinor = parseMoneyToMinorUnits(invoice.amountPaid)`.
         - Verify `amountMinor > 0n` (`422`) and `amountMinor <= totalMinor - paidMinor` (else throw `AppError('CONFLICT', 409, 'Payment amount exceeds the remaining invoice balance.')`).
         - Generate `PAY-YYYYMMDD-XXXXXX` (`randomBytes(3)`), insert into `payments` (`status: 'ACTIVE'`, `recordedBy: userId`).
         - Compute `newPaidMinor = paidMinor + amountMinor`, `newStatus = newPaidMinor === totalMinor ? 'PAID' : 'PARTIALLY_PAID'`, update `invoices` (`amountPaid: formatMinorUnitsToMoney(newPaidMinor)`, `status: newStatus`, `paidAt: newStatus === 'PAID' ? new Date() : null`, `updatedAt`).
         - Record audit log `payment.recorded` with `oldValues: { status: invoice.status, amountPaid: invoice.amountPaid }` and `newValues: { paymentId, paymentNumber, amount, invoiceStatus: newStatus, amountPaid }`.
       - `voidPayment(companyId, userId, id, input, ipAddress)`:
         - First read `payment.invoiceId` scoped to `companyId` (`404` if missing).
         - Lock `invoices` row `FOR UPDATE` FIRST, then lock `payments` row `FOR UPDATE` (strict consistent lock ordering eliminates deadlocks with `record`).
         - Verify `payment.status === 'ACTIVE'` (`409 INVALID_STATUS_TRANSITION` if already `VOIDED`).
         - Update `payments` (`status: 'VOIDED'`, `voidedAt: new Date()`, `voidReason: input.reason ?? null`, `updatedAt`).
         - Recompute `activePaid` directly in SQL: `SELECT COALESCE(SUM(amount), 0)::numeric(12,2)::text AS total FROM payments WHERE company_id = $1 AND invoice_id = $2 AND status = 'ACTIVE'`.
         - Compute `newPaidMinor = parseMoneyToMinorUnits(activePaid)`, `totalMinor = parseMoneyToMinorUnits(invoice.totalAmount)`.
         - `newStatus = newPaidMinor === 0n ? 'ISSUED' : newPaidMinor >= totalMinor ? 'PAID' : 'PARTIALLY_PAID'`.
         - Update `invoices` (`amountPaid: formatMinorUnitsToMoney(newPaidMinor)`, `status: newStatus`, `paidAt: newStatus === 'PAID' ? invoice.paidAt : null`, `updatedAt`).
         - Record audit log `payment.voided` with reversal details.
    3. `payments.controller.ts` (`@Controller('finance/payments')`, `@ApiTags('Finance — Payments')`):
       - `GET /finance/payments` (`finance.payment.view`)
       - `POST /finance/payments` (`finance.payment.create`, `@ApiHeader({ name: 'Idempotency-Key', required: false })`)
       - `GET /finance/payments/:id` (`finance.payment.view`)
       - `POST /finance/payments/:id/void` (`finance.payment.void`, `@HttpCode(200)`)
    4. `payments.module.ts`: imports `IdempotencyModule`, `AuditLogsModule`; exports `PaymentsService`.
    AVOID: Subtracting `payment.amount` blindly on void (recompute from `ACTIVE` rows to prevent drift), or locking `payments` before `invoices` (deadlock risk).
  </action>
  <verify>pnpm --filter @workspace/api typecheck && pnpm --filter @workspace/api lint</verify>
  <done>PaymentsModule compiles cleanly with strict types and zero lint errors.</done>
</task>

<task type="auto">
  <name>Write Payments integration, idempotency, void-reversal & PostgreSQL concurrency tests</name>
  <files>
    apps/api/src/test/integration/finance-payments.spec.ts
  </files>
  <action>
    Test `PaymentsService` (with `InvoicesService` to set up invoices) against live PostgreSQL using `createTestRuntimeDatabaseService({ max: 5 })` and `resetTestDb()`:
    1. Reject payment on `DRAFT` and `VOID` invoices (`409`).
    2. Partial payment `40.00` on `100.00` `ISSUED` invoice → `PARTIALLY_PAID`, `amountPaid: '40.00'`, `paidAt: null`; second payment `60.00` → `PAID`, `amountPaid: '100.00'`, `paidAt` non-null; third payment `0.01` rejected (`409`).
    3. Exact overpayment check: `60.01` against remaining `60.00` rejected (`409`).
    4. **Real concurrency test (overpayment race):** fire `Promise.allSettled([record(60.00, 'key-1'), record(60.00, 'key-2')])` against a `100.00` `ISSUED` invoice — assert **exactly 1 fulfilled**, **1 rejected with `409`**, DB invoice `amountPaid === '60.00'`, `status === 'PARTIALLY_PAID'`, and only 1 active payment row.
    5. **Real concurrency test (exact split):** fire `Promise.all([record(50.00, 'key-a'), record(50.00, 'key-b')])` against a `100.00` `ISSUED` invoice — both succeed, DB invoice `amountPaid === '100.00'`, `status === 'PAID'`.
    6. `Idempotency-Key`: replaying same key + same payload returns original payment without double-charging; same key + different amount throws `409 DUPLICATE_IDEMPOTENCY_KEY`.
    7. Void reversal: voiding the `60.00` payment on a `PAID` (`40.00 + 60.00`) invoice restores `amountPaid === '40.00'`, `status === 'PARTIALLY_PAID'`, `paidAt === null`; voiding the remaining `40.00` restores `amountPaid === '0.00'`, `status === 'ISSUED'`; voiding an already-`VOIDED` payment throws `409`; invoice can now be voided cleanly because zero active payments remain.
    8. Audit log entries persisted for `payment.recorded` and `payment.voided`.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/finance-payments.spec.ts</verify>
  <done>All Payments unit/integration, concurrency, idempotency, void-reversal, and audit tests pass.</done>
</task>

## Must-Haves
- [ ] Concurrent payments on the same invoice cannot overpay beyond `total_amount`
- [ ] `Idempotency-Key` prevents duplicate charges and rejects mismatched payload reuse
- [ ] Voiding payments recomputes `amount_paid` accurately and restores invoice status (`PARTIALLY_PAID` / `ISSUED`)

## Success Criteria
- [ ] `finance-payments.spec.ts` passes cleanly against live PostgreSQL (`app_runtime`)
- [ ] `@workspace/api` typecheck and lint pass
