import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsModule } from '../../modules/audit-logs/audit-logs.module';
import { BusinessFlowModule } from '../../modules/businessflow/businessflow.module';
import { CustomersService } from '../../modules/businessflow/partners/customers.service';
import { InvoicesModule } from '../../modules/finance/invoices/invoices.module';
import { InvoicesService } from '../../modules/finance/invoices/invoices.service';
import { PaymentsModule } from '../../modules/finance/payments/payments.module';
import { PaymentsService } from '../../modules/finance/payments/payments.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('PaymentsService — Lifecycle, Idempotency, Concurrency & Void Reversals', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let moduleRef: TestingModule;
  let paymentsService: PaymentsService;
  let invoicesService: InvoicesService;
  let customersService: CustomersService;

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 5 });
    pool = runtime.pool;
    dbService = runtime.dbService;

    moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        AuditLogsModule,
        IdempotencyModule,
        BusinessFlowModule,
        InvoicesModule,
        PaymentsModule,
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbService)
      .compile();

    await moduleRef.init();

    paymentsService = moduleRef.get(PaymentsService);
    invoicesService = moduleRef.get(InvoicesService);
    customersService = moduleRef.get(CustomersService);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await moduleRef.close();
    await pool.end();
  });

  async function seedCompany(label: string) {
    const userId = randomUUID();
    const companyId = randomUUID();
    const slug = `${label}-${companyId.slice(0, 8)}`;
    const email = `${slug}@test.local`;

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: userId,
        name: `User ${label}`,
        email,
        passwordHash: 'hash',
      });
    });

    await dbService.runInUserTransaction(
      userId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyId,
          name: `Company ${label}`,
          slug,
        });
        await tx.insert(schema.companyMemberships).values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyId, userEmail: email },
    );

    const customer = await customersService.create(companyId, userId, {
      name: `Acme ${label}`,
      email: `billing-${slug}@acme.test`,
      billingAddress: '200 Market St',
      status: 'ACTIVE',
    });

    return { userId, companyId, customer };
  }

  async function createInvoice(
    fx: Awaited<ReturnType<typeof seedCompany>>,
    amount = '100.00',
    status: 'DRAFT' | 'ISSUED' | 'VOID' = 'ISSUED',
  ) {
    const draft = await invoicesService.create(fx.companyId, fx.userId, {
      customerId: fx.customer.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
      items: [
        {
          description: 'Consulting retainer',
          quantity: 1,
          unitPrice: amount,
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    });

    if (status === 'DRAFT') {
      return draft;
    }
    if (status === 'VOID') {
      return invoicesService.voidInvoice(fx.companyId, fx.userId, draft.id, {
        reason: 'Cancelled before payment',
      });
    }
    return invoicesService.issue(fx.companyId, fx.userId, draft.id);
  }

  it('rejects payments on DRAFT and VOID invoices and enforces positive amounts', async () => {
    const fx = await seedCompany('pay-guard');
    const draft = await createInvoice(fx, '100.00', 'DRAFT');
    const voided = await createInvoice(fx, '100.00', 'VOID');
    const issued = await createInvoice(fx, '100.00', 'ISSUED');

    await expect(
      paymentsService.record(fx.companyId, fx.userId, {
        invoiceId: draft.id,
        amount: '20.00',
        paymentDate: '2026-12-21',
        paymentMethod: 'BANK_TRANSFER',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    await expect(
      paymentsService.record(fx.companyId, fx.userId, {
        invoiceId: voided.id,
        amount: '20.00',
        paymentDate: '2026-12-21',
        paymentMethod: 'CASH',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    await expect(
      paymentsService.record(fx.companyId, fx.userId, {
        invoiceId: issued.id,
        amount: '0.00',
        paymentDate: '2026-12-21',
        paymentMethod: 'CARD',
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });
  });

  it('supports partial -> paid transitions and rejects exact overpayments', async () => {
    const fx = await seedCompany('pay-flow');
    const invoice = await createInvoice(fx, '100.00', 'ISSUED');

    const p1 = await paymentsService.record(fx.companyId, fx.userId, {
      invoiceId: invoice.id,
      amount: '40.00',
      paymentDate: '2026-12-21',
      paymentMethod: 'BANK_TRANSFER',
      reference: 'WIRE-001',
    });
    expect(p1.paymentNumber).toMatch(/^PAY-20261221-[0-9A-F]{6}$/);
    expect(p1.amount).toBe('40.00');
    expect(p1.status).toBe('ACTIVE');
    expect(p1.invoiceNumber).toBe(invoice.invoiceNumber);
    expect(p1.customerName).toBe(fx.customer.name);

    const afterP1 = await invoicesService.getById(fx.companyId, invoice.id);
    expect(afterP1.status).toBe('PARTIALLY_PAID');
    expect(afterP1.amountPaid).toBe('40.00');
    expect(afterP1.amountDue).toBe('60.00');
    expect(afterP1.paidAt).toBeNull();

    // Exact overpayment check: 60.01 against remaining 60.00
    await expect(
      paymentsService.record(fx.companyId, fx.userId, {
        invoiceId: invoice.id,
        amount: '60.01',
        paymentDate: '2026-12-22',
        paymentMethod: 'BANK_TRANSFER',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const p2 = await paymentsService.record(fx.companyId, fx.userId, {
      invoiceId: invoice.id,
      amount: '60.00',
      paymentDate: '2026-12-22',
      paymentMethod: 'CARD',
      reference: 'CARD-002',
    });
    expect(p2.amount).toBe('60.00');

    const afterP2 = await invoicesService.getById(fx.companyId, invoice.id);
    expect(afterP2.status).toBe('PAID');
    expect(afterP2.amountPaid).toBe('100.00');
    expect(afterP2.amountDue).toBe('0.00');
    expect(afterP2.paidAt).not.toBeNull();

    // Third payment on PAID invoice rejected
    await expect(
      paymentsService.record(fx.companyId, fx.userId, {
        invoiceId: invoice.id,
        amount: '0.01',
        paymentDate: '2026-12-23',
        paymentMethod: 'CASH',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });
  });

  it('prevents concurrent overpayment race via SELECT ... FOR UPDATE', async () => {
    const fx = await seedCompany('pay-race');
    const invoice = await createInvoice(fx, '100.00', 'ISSUED');

    const results = await Promise.allSettled([
      paymentsService.record(
        fx.companyId,
        fx.userId,
        {
          invoiceId: invoice.id,
          amount: '60.00',
          paymentDate: '2026-12-21',
          paymentMethod: 'BANK_TRANSFER',
          reference: 'RACE-1',
        },
        'key-1',
      ),
      paymentsService.record(
        fx.companyId,
        fx.userId,
        {
          invoiceId: invoice.id,
          amount: '60.00',
          paymentDate: '2026-12-21',
          paymentMethod: 'BANK_TRANSFER',
          reference: 'RACE-2',
        },
        'key-2',
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });

    const refreshed = await invoicesService.getById(fx.companyId, invoice.id);
    expect(refreshed.amountPaid).toBe('60.00');
    expect(refreshed.status).toBe('PARTIALLY_PAID');
    expect(refreshed.paidAt).toBeNull();

    const activeRows = await dbService.runInTenantTransaction(fx.companyId, async (tx) =>
      tx
        .select()
        .from(schema.payments)
        .where(
          and(
            eq(schema.payments.companyId, fx.companyId),
            eq(schema.payments.invoiceId, invoice.id),
            eq(schema.payments.status, 'ACTIVE'),
          ),
        ),
    );
    expect(activeRows).toHaveLength(1);
  });

  it('allows concurrent exact-split payments to settle an invoice cleanly to PAID', async () => {
    const fx = await seedCompany('pay-split');
    const invoice = await createInvoice(fx, '100.00', 'ISSUED');

    const [pA, pB] = await Promise.all([
      paymentsService.record(
        fx.companyId,
        fx.userId,
        {
          invoiceId: invoice.id,
          amount: '50.00',
          paymentDate: '2026-12-21',
          paymentMethod: 'CARD',
        },
        'key-a',
      ),
      paymentsService.record(
        fx.companyId,
        fx.userId,
        {
          invoiceId: invoice.id,
          amount: '50.00',
          paymentDate: '2026-12-21',
          paymentMethod: 'BANK_TRANSFER',
        },
        'key-b',
      ),
    ]);

    expect(pA.id).not.toBe(pB.id);

    const refreshed = await invoicesService.getById(fx.companyId, invoice.id);
    expect(refreshed.amountPaid).toBe('100.00');
    expect(refreshed.status).toBe('PAID');
    expect(refreshed.paidAt).not.toBeNull();
  });

  it('replays Idempotency-Key for identical payload and rejects mismatched reuse', async () => {
    const fx = await seedCompany('pay-idem');
    const invoice = await createInvoice(fx, '100.00', 'ISSUED');

    const payload = {
      invoiceId: invoice.id,
      amount: '30.00',
      paymentDate: '2026-12-21',
      paymentMethod: 'BANK_TRANSFER' as const,
      reference: 'IDEM-REF',
    };

    const first = await paymentsService.record(
      fx.companyId,
      fx.userId,
      payload,
      'idem-pay-001',
    );
    const replay = await paymentsService.record(
      fx.companyId,
      fx.userId,
      payload,
      'idem-pay-001',
    );

    expect(replay).toEqual(first);

    await expect(
      paymentsService.record(
        fx.companyId,
        fx.userId,
        { ...payload, amount: '35.00' },
        'idem-pay-001',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_IDEMPOTENCY_KEY' });

    const refreshed = await invoicesService.getById(fx.companyId, invoice.id);
    expect(refreshed.amountPaid).toBe('30.00');
    expect(refreshed.status).toBe('PARTIALLY_PAID');

    const rows = await dbService.runInTenantTransaction(fx.companyId, async (tx) =>
      tx
        .select()
        .from(schema.payments)
        .where(
          and(
            eq(schema.payments.companyId, fx.companyId),
            eq(schema.payments.invoiceId, invoice.id),
          ),
        ),
    );
    expect(rows).toHaveLength(1);
  });

  it('recomputes active sum on void, prevents double-void, records audit logs, and unlocks invoice void', async () => {
    const fx = await seedCompany('pay-void');
    const invoice = await createInvoice(fx, '100.00', 'ISSUED');

    const p1 = await paymentsService.record(
      fx.companyId,
      fx.userId,
      {
        invoiceId: invoice.id,
        amount: '40.00',
        paymentDate: '2026-12-21',
        paymentMethod: 'CASH',
        reference: 'CASH-1',
      },
      null,
      '127.0.0.1',
    );
    const p2 = await paymentsService.record(
      fx.companyId,
      fx.userId,
      {
        invoiceId: invoice.id,
        amount: '60.00',
        paymentDate: '2026-12-22',
        paymentMethod: 'CHECK',
        reference: 'CHK-2',
      },
      null,
      '127.0.0.1',
    );

    const paidInvoice = await invoicesService.getById(fx.companyId, invoice.id);
    expect(paidInvoice.status).toBe('PAID');

    const voidedP2 = await paymentsService.voidPayment(
      fx.companyId,
      fx.userId,
      p2.id,
      { reason: 'Check bounced' },
      '127.0.0.1',
    );
    expect(voidedP2.status).toBe('VOIDED');
    expect(voidedP2.voidedAt).not.toBeNull();
    expect(voidedP2.voidReason).toBe('Check bounced');

    const afterFirstVoid = await invoicesService.getById(fx.companyId, invoice.id);
    expect(afterFirstVoid.amountPaid).toBe('40.00');
    expect(afterFirstVoid.status).toBe('PARTIALLY_PAID');
    expect(afterFirstVoid.paidAt).toBeNull();

    // Double-void rejected
    await expect(
      paymentsService.voidPayment(fx.companyId, fx.userId, p2.id, {
        reason: 'Void again',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    // Void remaining payment -> invoice back to ISSUED and amountPaid 0.00
    await paymentsService.voidPayment(fx.companyId, fx.userId, p1.id, {
      reason: 'Refunded cash',
    });

    const afterSecondVoid = await invoicesService.getById(fx.companyId, invoice.id);
    expect(afterSecondVoid.amountPaid).toBe('0.00');
    expect(afterSecondVoid.status).toBe('ISSUED');
    expect(afterSecondVoid.paidAt).toBeNull();

    // Now invoice can be voided cleanly because zero active payments remain
    const voidedInvoice = await invoicesService.voidInvoice(fx.companyId, fx.userId, invoice.id, {
      reason: 'All payments reversed',
    });
    expect(voidedInvoice.status).toBe('VOID');

    // Audit log entries persisted for payment.recorded and payment.voided
    const audits = await dbService.runInTenantTransaction(fx.companyId, async (tx) =>
      tx
        .select({ action: schema.auditLogs.action, entityId: schema.auditLogs.entityId })
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.companyId, fx.companyId)),
    );
    const recordedAudits = audits.filter((a) => a.action === 'payment.recorded');
    const voidedAudits = audits.filter((a) => a.action === 'payment.voided');
    expect(recordedAudits).toHaveLength(2);
    expect(voidedAudits).toHaveLength(2);
  });

  it('supports list filters/search/pagination and enforces strict cross-tenant isolation', async () => {
    const fxA = await seedCompany('pay-tenant-a');
    const fxB = await seedCompany('pay-tenant-b');

    const invoiceA = await createInvoice(fxA, '100.00', 'ISSUED');
    const paymentA = await paymentsService.record(fxA.companyId, fxA.userId, {
      invoiceId: invoiceA.id,
      amount: '25.00',
      paymentDate: '2026-12-21',
      paymentMethod: 'BANK_TRANSFER',
      reference: 'UNIQUE-WIRE-77',
    });

    const bySearch = await paymentsService.list(fxA.companyId, {
      page: 1,
      limit: 20,
      sortBy: 'created_at',
      order: 'desc',
      search: 'UNIQUE-WIRE-77',
    });
    expect(bySearch.data).toHaveLength(1);
    expect(bySearch.data[0]?.id).toBe(paymentA.id);
    expect(bySearch.meta.total).toBe(1);

    const byCustomer = await paymentsService.list(fxA.companyId, {
      page: 1,
      limit: 20,
      sortBy: 'payment_date',
      order: 'asc',
      paymentMethod: 'BANK_TRANSFER',
      status: 'ACTIVE',
      from: '2026-12-20',
      to: '2026-12-22',
      search: fxA.customer.name,
    });
    expect(byCustomer.data).toHaveLength(1);

    // Cross-tenant isolation
    const listB = await paymentsService.list(fxB.companyId, {
      page: 1,
      limit: 20,
      sortBy: 'created_at',
      order: 'desc',
    });
    expect(listB.data).toHaveLength(0);
    expect(listB.meta.total).toBe(0);

    await expect(paymentsService.getById(fxB.companyId, paymentA.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });

    await expect(
      paymentsService.record(fxB.companyId, fxB.userId, {
        invoiceId: invoiceA.id,
        amount: '10.00',
        paymentDate: '2026-12-21',
        paymentMethod: 'CASH',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });

    await expect(
      paymentsService.voidPayment(fxB.companyId, fxB.userId, paymentA.id, {
        reason: 'Cross-tenant attempt',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });
  });
});
