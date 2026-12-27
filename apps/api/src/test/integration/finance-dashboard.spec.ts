import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { FinanceDashboardSummarySchema } from '@workspace/shared';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditLogsModule } from '../../modules/audit-logs/audit-logs.module';
import { BusinessFlowModule } from '../../modules/businessflow/businessflow.module';
import { CustomersService } from '../../modules/businessflow/partners/customers.service';
import { FilesModule } from '../../modules/files/files.module';
import { FinanceDashboardService } from '../../modules/finance/dashboard/finance-dashboard.service';
import { ExpensesModule } from '../../modules/finance/expenses/expenses.module';
import { ExpensesService } from '../../modules/finance/expenses/expenses.service';
import { InvoicesModule } from '../../modules/finance/invoices/invoices.module';
import { InvoicesService } from '../../modules/finance/invoices/invoices.service';
import { PaymentsModule } from '../../modules/finance/payments/payments.module';
import { PaymentsService } from '../../modules/finance/payments/payments.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

function addUtcDays(baseIso: string, deltaDays: number): string {
  const [year, month, day] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return dt.toISOString().slice(0, 10);
}

describe('FinanceDashboardService — P&L, AR Aging, Date Range & Tenant Isolation', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let moduleRef: TestingModule;
  let dashboardService: FinanceDashboardService;
  let invoicesService: InvoicesService;
  let paymentsService: PaymentsService;
  let expensesService: ExpensesService;
  let customersService: CustomersService;

  const stubStorageService = {
    bucket: 'test-bucket',
    createPresignedUploadUrl: async (
      key: string,
      mimeType: string,
      expiresInSeconds = 900,
    ) =>
      `https://storage.test.local/upload/${encodeURIComponent(key)}?contentType=${encodeURIComponent(mimeType)}&expiresIn=${expiresInSeconds}`,
    createPresignedDownloadUrl: async (key: string, expiresInSeconds = 900) =>
      `https://storage.test.local/download/${encodeURIComponent(key)}?expiresIn=${expiresInSeconds}`,
  };

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 1 });
    pool = runtime.pool;
    dbService = runtime.dbService;

    moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        StorageModule,
        AuditLogsModule,
        IdempotencyModule,
        FilesModule,
        BusinessFlowModule,
        InvoicesModule,
        PaymentsModule,
        ExpensesModule,
      ],
      providers: [FinanceDashboardService],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbService)
      .overrideProvider(StorageService)
      .useValue(stubStorageService)
      .compile();

    await moduleRef.init();

    dashboardService = moduleRef.get(FinanceDashboardService);
    invoicesService = moduleRef.get(InvoicesService);
    paymentsService = moduleRef.get(PaymentsService);
    expensesService = moduleRef.get(ExpensesService);
    customersService = moduleRef.get(CustomersService);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await moduleRef.close();
    await pool.end();
  });

  async function getDbTodayUtc(): Promise<string> {
    return dbService.runSystemTransaction(async (tx) => {
      const result = await tx.execute<{ today: string }>(
        sql`SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date::text AS today`,
      );
      return result.rows[0].today;
    });
  }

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
      name: `Customer ${label}`,
      email: `billing-${slug}@customer.test`,
      billingAddress: '100 Commerce Blvd',
      status: 'ACTIVE',
    });

    const category = await expensesService.createCategory(companyId, userId, {
      name: `Operations ${label}`,
      description: 'Core operating expenses',
    });

    return { userId, companyId, customer, category };
  }

  async function createInvoice(
    fx: Awaited<ReturnType<typeof seedCompany>>,
    params: {
      amount: string;
      issueDate: string;
      dueDate: string;
      description: string;
      status: 'DRAFT' | 'ISSUED' | 'VOID';
    },
  ) {
    const draft = await invoicesService.create(fx.companyId, fx.userId, {
      customerId: fx.customer.id,
      issueDate: params.issueDate,
      dueDate: params.dueDate,
      items: [
        {
          description: params.description,
          quantity: 1,
          unitPrice: params.amount,
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    });

    if (params.status === 'DRAFT') {
      return draft;
    }
    if (params.status === 'VOID') {
      return invoicesService.voidInvoice(fx.companyId, fx.userId, draft.id, {
        reason: 'Voided for dashboard test',
      });
    }
    return invoicesService.issue(fx.companyId, fx.userId, draft.id);
  }

  async function seedRichCompanyA(todayUtc: string) {
    const companyA = await seedCompany('dash-a');
    const companyB = await seedCompany('dash-b');

    // Excluded statuses
    await createInvoice(companyA, {
      amount: '500.00',
      issueDate: addUtcDays(todayUtc, -5),
      dueDate: addUtcDays(todayUtc, 10),
      description: 'Draft invoice excluded',
      status: 'DRAFT',
    });
    await createInvoice(companyA, {
      amount: '300.00',
      issueDate: addUtcDays(todayUtc, -5),
      dueDate: addUtcDays(todayUtc, 10),
      description: 'Void invoice excluded',
      status: 'VOID',
    });

    // Current bucket (+5 days)
    const invCurrent = await createInvoice(companyA, {
      amount: '100.00',
      issueDate: addUtcDays(todayUtc, -5),
      dueDate: addUtcDays(todayUtc, 5),
      description: 'Current invoice',
      status: 'ISSUED',
    });

    // 1-30 days overdue bucket (-10 days), partially paid 50.00 -> remaining 150.00
    const inv1To30 = await createInvoice(companyA, {
      amount: '200.00',
      issueDate: addUtcDays(todayUtc, -20),
      dueDate: addUtcDays(todayUtc, -10),
      description: 'Overdue 10 days',
      status: 'ISSUED',
    });
    const activePayment = await paymentsService.record(companyA.companyId, companyA.userId, {
      invoiceId: inv1To30.id,
      amount: '50.00',
      paymentDate: addUtcDays(todayUtc, -8),
      paymentMethod: 'BANK_TRANSFER',
      reference: 'PAY-ACTIVE-50',
    });
    const voidedPayment = await paymentsService.record(companyA.companyId, companyA.userId, {
      invoiceId: inv1To30.id,
      amount: '99.00',
      paymentDate: addUtcDays(todayUtc, -7),
      paymentMethod: 'CARD',
      reference: 'PAY-VOID-99',
    });
    await paymentsService.voidPayment(companyA.companyId, companyA.userId, voidedPayment.id, {
      reason: 'Duplicate payment entry',
    });

    // 31-60 days overdue bucket (-45 days)
    const inv31To60 = await createInvoice(companyA, {
      amount: '80.00',
      issueDate: addUtcDays(todayUtc, -55),
      dueDate: addUtcDays(todayUtc, -45),
      description: 'Overdue 45 days',
      status: 'ISSUED',
    });

    // 61-90 days overdue bucket (-75 days)
    const inv61To90 = await createInvoice(companyA, {
      amount: '60.00',
      issueDate: addUtcDays(todayUtc, -85),
      dueDate: addUtcDays(todayUtc, -75),
      description: 'Overdue 75 days',
      status: 'ISSUED',
    });

    // 90+ days overdue bucket (-120 days)
    const inv90Plus = await createInvoice(companyA, {
      amount: '40.00',
      issueDate: addUtcDays(todayUtc, -130),
      dueDate: addUtcDays(todayUtc, -120),
      description: 'Overdue 120 days',
      status: 'ISSUED',
    });

    // Expenses: RECORDED (500.00 > totalInvoiced 480.00 -> negative profit), DRAFT (999.00), VOIDED (888.00)
    const recordedExpenseDraft = await expensesService.create(
      companyA.companyId,
      companyA.userId,
      {
        categoryId: companyA.category.id,
        vendorName: 'Cloud Host Co',
        description: 'Annual infrastructure',
        amount: '500.00',
        expenseDate: addUtcDays(todayUtc, -10),
      },
    );
    const recordedExpense = await expensesService.record(
      companyA.companyId,
      companyA.userId,
      recordedExpenseDraft.id,
    );

    const draftExpense = await expensesService.create(companyA.companyId, companyA.userId, {
      categoryId: companyA.category.id,
      vendorName: 'Office Supply Co',
      description: 'Unrecorded draft expense',
      amount: '999.00',
      expenseDate: addUtcDays(todayUtc, -2),
    });

    const voidedExpenseDraft = await expensesService.create(
      companyA.companyId,
      companyA.userId,
      {
        categoryId: companyA.category.id,
        vendorName: 'Mistaken Vendor',
        description: 'Recorded then voided expense',
        amount: '888.00',
        expenseDate: addUtcDays(todayUtc, -1),
      },
    );
    await expensesService.record(companyA.companyId, companyA.userId, voidedExpenseDraft.id);
    await expensesService.voidExpense(companyA.companyId, companyA.userId, voidedExpenseDraft.id, {
      reason: 'Entered in error',
    });

    // Company B data that must never bleed into Company A
    const invB = await createInvoice(companyB, {
      amount: '700.00',
      issueDate: addUtcDays(todayUtc, -25),
      dueDate: addUtcDays(todayUtc, -20),
      description: 'Company B invoice',
      status: 'ISSUED',
    });
    await paymentsService.record(companyB.companyId, companyB.userId, {
      invoiceId: invB.id,
      amount: '250.00',
      paymentDate: addUtcDays(todayUtc, -5),
      paymentMethod: 'CASH',
      reference: 'PAY-B-250',
    });
    const expBDraft = await expensesService.create(companyB.companyId, companyB.userId, {
      categoryId: companyB.category.id,
      vendorName: 'Company B Vendor',
      description: 'Company B recorded expense',
      amount: '123.45',
      expenseDate: addUtcDays(todayUtc, -3),
    });
    await expensesService.record(companyB.companyId, companyB.userId, expBDraft.id);

    return {
      companyA,
      companyB,
      invCurrent,
      inv1To30,
      inv31To60,
      inv61To90,
      inv90Plus,
      activePayment,
      voidedPayment,
      recordedExpense,
      draftExpense,
    };
  }

  it('returns zeroed totals, buckets, and empty arrays for an empty company', async () => {
    const emptyCompany = await seedCompany('empty');

    const rawSummary = await dashboardService.getSummary(emptyCompany.companyId, {
      recentLimit: 5,
    });
    const summary = FinanceDashboardSummarySchema.parse(rawSummary);

    expect(summary).toEqual({
      periodFrom: null,
      periodTo: null,
      profitBasisLabels: {
        accrual: 'Total Invoiced − Recorded Expenses',
        cash: 'Total Collected − Recorded Expenses',
      },
      totalInvoiced: '0.00',
      totalCollected: '0.00',
      arOutstanding: '0.00',
      overdueCount: 0,
      overdueAmount: '0.00',
      totalRecordedExpenses: '0.00',
      netProfitAccrual: '0.00',
      netProfitCash: '0.00',
      invoicesByStatus: {
        DRAFT: 0,
        ISSUED: 0,
        PARTIALLY_PAID: 0,
        PAID: 0,
        VOID: 0,
        OVERDUE: 0,
      },
      arAging: {
        current: { count: 0, amount: '0.00' },
        days1To30: { count: 0, amount: '0.00' },
        days31To60: { count: 0, amount: '0.00' },
        days61To90: { count: 0, amount: '0.00' },
        days90Plus: { count: 0, amount: '0.00' },
      },
      topOverdueInvoices: [],
      recentPayments: [],
      recentExpenses: [],
    });
  });

  it('computes P&L (including negative net profit), 5 AR aging buckets, exclusions, and tenant isolation', async () => {
    const todayUtc = await getDbTodayUtc();
    const seeded = await seedRichCompanyA(todayUtc);

    const rawSummaryA = await dashboardService.getSummary(seeded.companyA.companyId, {
      recentLimit: 5,
    });
    const summaryA = FinanceDashboardSummarySchema.parse(rawSummaryA);

    expect(summaryA.periodFrom).toBeNull();
    expect(summaryA.periodTo).toBeNull();
    expect(summaryA.profitBasisLabels).toEqual({
      accrual: 'Total Invoiced − Recorded Expenses',
      cash: 'Total Collected − Recorded Expenses',
    });

    // DRAFT (500.00) and VOID (300.00) excluded: 100 + 200 + 80 + 60 + 40 = 480.00
    expect(summaryA.totalInvoiced).toBe('480.00');
    // VOIDED payment (99.00) excluded: only 50.00 active
    expect(summaryA.totalCollected).toBe('50.00');
    // Open AR: 100 + 150 + 80 + 60 + 40 = 430.00
    expect(summaryA.arOutstanding).toBe('430.00');
    // Overdue: 150 + 80 + 60 + 40 = 330.00 across 4 invoices
    expect(summaryA.overdueCount).toBe(4);
    expect(summaryA.overdueAmount).toBe('330.00');
    // DRAFT (999.00) and VOIDED (888.00) excluded: only 500.00 recorded
    expect(summaryA.totalRecordedExpenses).toBe('500.00');
    // Negative net profit on both accrual and cash bases
    expect(summaryA.netProfitAccrual).toBe('-20.00');
    expect(summaryA.netProfitCash).toBe('-450.00');

    expect(summaryA.invoicesByStatus).toEqual({
      DRAFT: 1,
      ISSUED: 4,
      PARTIALLY_PAID: 1,
      PAID: 0,
      VOID: 1,
      OVERDUE: 4,
    });

    expect(summaryA.arAging).toEqual({
      current: { count: 1, amount: '100.00' },
      days1To30: { count: 1, amount: '150.00' },
      days31To60: { count: 1, amount: '80.00' },
      days61To90: { count: 1, amount: '60.00' },
      days90Plus: { count: 1, amount: '40.00' },
    });

    // Oldest overdue first
    expect(summaryA.topOverdueInvoices.map((inv) => inv.id)).toEqual([
      seeded.inv90Plus.id,
      seeded.inv61To90.id,
      seeded.inv31To60.id,
      seeded.inv1To30.id,
    ]);
    expect(summaryA.topOverdueInvoices.every((inv) => inv.isOverdue)).toBe(true);
    expect(summaryA.topOverdueInvoices.every((inv) => inv.effectiveStatus === 'OVERDUE')).toBe(
      true,
    );
    expect(summaryA.topOverdueInvoices[3]?.amountDue).toBe('150.00');

    // Only ACTIVE payments returned
    expect(summaryA.recentPayments).toHaveLength(1);
    expect(summaryA.recentPayments[0]?.id).toBe(seeded.activePayment.id);
    expect(summaryA.recentPayments[0]?.amount).toBe('50.00');

    // Only non-VOIDED expenses returned, ordered by expenseDate DESC
    expect(summaryA.recentExpenses.map((exp) => exp.id)).toEqual([
      seeded.draftExpense.id,
      seeded.recordedExpense.id,
    ]);

    // Company B sees only its own records
    const rawSummaryB = await dashboardService.getSummary(seeded.companyB.companyId, {
      recentLimit: 5,
    });
    const summaryB = FinanceDashboardSummarySchema.parse(rawSummaryB);

    expect(summaryB.totalInvoiced).toBe('700.00');
    expect(summaryB.totalCollected).toBe('250.00');
    expect(summaryB.arOutstanding).toBe('450.00');
    expect(summaryB.overdueCount).toBe(1);
    expect(summaryB.overdueAmount).toBe('450.00');
    expect(summaryB.totalRecordedExpenses).toBe('123.45');
    expect(summaryB.netProfitAccrual).toBe('576.55');
    expect(summaryB.netProfitCash).toBe('126.55');
  });

  it('applies from/to date filters to P&L flows while keeping AR outstanding and aging point-in-time', async () => {
    const todayUtc = await getDbTodayUtc();
    const seeded = await seedRichCompanyA(todayUtc);

    const last30From = addUtcDays(todayUtc, -30);
    const last30Summary = FinanceDashboardSummarySchema.parse(
      await dashboardService.getSummary(seeded.companyA.companyId, {
        from: last30From,
        to: todayUtc,
        recentLimit: 2,
      }),
    );

    expect(last30Summary.periodFrom).toBe(last30From);
    expect(last30Summary.periodTo).toBe(todayUtc);
    // Only invCurrent (100.00, issued -5d) and inv1To30 (200.00, issued -20d)
    expect(last30Summary.totalInvoiced).toBe('300.00');
    expect(last30Summary.totalCollected).toBe('50.00');
    expect(last30Summary.totalRecordedExpenses).toBe('500.00');
    expect(last30Summary.netProfitAccrual).toBe('-200.00');
    expect(last30Summary.netProfitCash).toBe('-450.00');

    // Point-in-time AR metrics stay unchanged across all open invoices
    expect(last30Summary.arOutstanding).toBe('430.00');
    expect(last30Summary.overdueCount).toBe(4);
    expect(last30Summary.overdueAmount).toBe('330.00');
    expect(last30Summary.arAging).toEqual({
      current: { count: 1, amount: '100.00' },
      days1To30: { count: 1, amount: '150.00' },
      days31To60: { count: 1, amount: '80.00' },
      days61To90: { count: 1, amount: '60.00' },
      days90Plus: { count: 1, amount: '40.00' },
    });

    // Respects recentLimit on overdue list
    expect(last30Summary.topOverdueInvoices.map((inv) => inv.id)).toEqual([
      seeded.inv90Plus.id,
      seeded.inv61To90.id,
    ]);

    // Older slice isolating inv31To60 only (issued -55d) with zero payments/expenses
    const midWindowSummary = FinanceDashboardSummarySchema.parse(
      await dashboardService.getSummary(seeded.companyA.companyId, {
        from: addUtcDays(todayUtc, -60),
        to: addUtcDays(todayUtc, -40),
        recentLimit: 5,
      }),
    );

    expect(midWindowSummary.totalInvoiced).toBe('80.00');
    expect(midWindowSummary.totalCollected).toBe('0.00');
    expect(midWindowSummary.totalRecordedExpenses).toBe('0.00');
    expect(midWindowSummary.netProfitAccrual).toBe('80.00');
    expect(midWindowSummary.netProfitCash).toBe('0.00');
    expect(midWindowSummary.arOutstanding).toBe('430.00');
    expect(midWindowSummary.arAging.days90Plus).toEqual({ count: 1, amount: '40.00' });
  });
});
