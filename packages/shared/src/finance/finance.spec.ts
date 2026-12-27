import { describe, expect, it } from 'vitest';
import {
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  CreateInvoiceFromSalesOrderSchema,
  CreateInvoiceSchema,
  CreatePaymentSchema,
  FinanceDashboardQuerySchema,
  FinanceDashboardSummarySchema,
  MAX_RECEIPT_FILE_BYTES,
  PERMISSION_KEYS,
  PositiveMoneyStringSchema,
  PresignExpenseReceiptSchema,
  SYSTEM_ROLES,
  SignedAggregateMoneyStringSchema,
  UpdateExpenseCategorySchema,
  UpdateExpenseSchema,
  UpdateInvoiceSchema,
  formatSignedMinorUnitsToMoney,
  formatSignedMoneyDisplay,
  parseSignedMoneyToMinorUnits,
  type PermissionKey,
} from '../index';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

const FINANCE_PERMISSION_KEYS: readonly PermissionKey[] = [
  'finance.invoice.view',
  'finance.invoice.create',
  'finance.invoice.update',
  'finance.invoice.issue',
  'finance.invoice.void',
  'finance.payment.view',
  'finance.payment.create',
  'finance.payment.void',
  'finance.expense.view',
  'finance.expense.create',
  'finance.expense.update',
  'finance.expense.record',
  'finance.expense.void',
  'finance.category.manage',
  'finance.report.view',
];

const MUTATING_FINANCE_PERMISSION_KEYS: readonly PermissionKey[] = [
  'finance.invoice.create',
  'finance.invoice.update',
  'finance.invoice.issue',
  'finance.invoice.void',
  'finance.payment.create',
  'finance.payment.void',
  'finance.expense.create',
  'finance.expense.update',
  'finance.expense.record',
  'finance.expense.void',
  'finance.category.manage',
];

describe('Finance RBAC matrix', () => {
  it('registers all 15 unique finance.* permission keys', () => {
    const financeKeys = PERMISSION_KEYS.filter((k) => k.startsWith('finance.'));
    expect(financeKeys).toHaveLength(15);
    expect(new Set(financeKeys).size).toBe(15);
    expect(new Set(financeKeys)).toEqual(new Set(FINANCE_PERMISSION_KEYS));
  });

  it('grants Owner and Admin all 15 finance.* permissions', () => {
    const owner = SYSTEM_ROLES.find((r) => r.slug === 'owner');
    const admin = SYSTEM_ROLES.find((r) => r.slug === 'admin');

    expect(owner).toBeDefined();
    expect(admin).toBeDefined();

    for (const key of FINANCE_PERMISSION_KEYS) {
      expect(owner!.permissions).toContain(key);
      expect(admin!.permissions).toContain(key);
    }
  });

  it('grants Accountant full finance.* and read-only operational permissions only', () => {
    const accountant = SYSTEM_ROLES.find((r) => r.slug === 'accountant');
    expect(accountant).toBeDefined();

    for (const key of FINANCE_PERMISSION_KEYS) {
      expect(accountant!.permissions).toContain(key);
    }

    expect(accountant!.permissions).toContain('sales.order.view');
    expect(accountant!.permissions).toContain('purchases.order.view');
    expect(accountant!.permissions).toContain('customers.customer.view');
    expect(accountant!.permissions).toContain('suppliers.supplier.view');
    expect(accountant!.permissions).toContain('reports.businessflow.view');

    expect(accountant!.permissions).not.toContain('sales.order.create');
    expect(accountant!.permissions).not.toContain('purchases.order.create');
    expect(accountant!.permissions).not.toContain('roles.permission.manage');
  });

  it('grants Manager read-only finance permissions and no mutating finance keys', () => {
    const manager = SYSTEM_ROLES.find((r) => r.slug === 'manager');
    expect(manager).toBeDefined();

    expect(manager!.permissions).toContain('finance.invoice.view');
    expect(manager!.permissions).toContain('finance.payment.view');
    expect(manager!.permissions).toContain('finance.expense.view');
    expect(manager!.permissions).toContain('finance.report.view');

    for (const key of MUTATING_FINANCE_PERMISSION_KEYS) {
      expect(manager!.permissions).not.toContain(key);
    }
  });

  it('denies all finance.* permissions to Sales Staff and Driver', () => {
    const salesStaff = SYSTEM_ROLES.find((r) => r.slug === 'sales_staff');
    const driver = SYSTEM_ROLES.find((r) => r.slug === 'driver');

    expect(salesStaff).toBeDefined();
    expect(driver).toBeDefined();

    expect(salesStaff!.permissions.filter((k) => k.startsWith('finance.'))).toHaveLength(0);
    expect(driver!.permissions.filter((k) => k.startsWith('finance.'))).toHaveLength(0);
  });
});

describe('Finance positive and signed bigint money helpers', () => {
  it('validates PositiveMoneyStringSchema strictly', () => {
    expect(PositiveMoneyStringSchema.safeParse('0.01').success).toBe(true);
    expect(PositiveMoneyStringSchema.safeParse('1234.56').success).toBe(true);

    expect(PositiveMoneyStringSchema.safeParse('0').success).toBe(false);
    expect(PositiveMoneyStringSchema.safeParse('0.00').success).toBe(false);
    expect(PositiveMoneyStringSchema.safeParse('-5.00').success).toBe(false);
    expect(PositiveMoneyStringSchema.safeParse('10.999').success).toBe(false);
    expect(PositiveMoneyStringSchema.safeParse('abc').success).toBe(false);
  });

  it('validates SignedAggregateMoneyStringSchema and rejects -0.00', () => {
    expect(SignedAggregateMoneyStringSchema.safeParse('0.00').success).toBe(true);
    expect(SignedAggregateMoneyStringSchema.safeParse('12345.67').success).toBe(true);
    expect(SignedAggregateMoneyStringSchema.safeParse('-12345.67').success).toBe(true);

    expect(SignedAggregateMoneyStringSchema.safeParse('-0.00').success).toBe(false);
    expect(SignedAggregateMoneyStringSchema.safeParse('12.5').success).toBe(false);
    expect(SignedAggregateMoneyStringSchema.safeParse('abc').success).toBe(false);
  });

  it('parses and formats signed minor units without floating-point drift', () => {
    expect(parseSignedMoneyToMinorUnits('0.00')).toBe(0n);
    expect(parseSignedMoneyToMinorUnits('12345.67')).toBe(1_234_567n);
    expect(parseSignedMoneyToMinorUnits('-12345.67')).toBe(-1_234_567n);

    const netMinor = parseSignedMoneyToMinorUnits('100.10') - parseSignedMoneyToMinorUnits('200.30');
    expect(netMinor).toBe(-10_020n);
    expect(formatSignedMinorUnitsToMoney(netMinor)).toBe('-100.20');
    expect(formatSignedMinorUnitsToMoney(0n)).toBe('0.00');
    expect(formatSignedMinorUnitsToMoney(1_234_567n)).toBe('12345.67');

    expect(formatSignedMoneyDisplay('-12345.67')).toBe('-12,345.67');
    expect(formatSignedMoneyDisplay('1234567.89')).toBe('1,234,567.89');
    expect(formatSignedMoneyDisplay('0.00')).toBe('0.00');

    expect(() => parseSignedMoneyToMinorUnits('10.5')).toThrow();
    expect(() => formatSignedMinorUnitsToMoney(1_000_000_000_000_000_000n)).toThrow();
    expect(() => formatSignedMinorUnitsToMoney(-1_000_000_000_000_000_000n)).toThrow();
  });
});

describe('Finance Zod schemas', () => {
  it('validates CreateInvoiceSchema rules', () => {
    expect(
      CreateInvoiceSchema.safeParse({
        customerId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-20',
        items: [
          {
            description: 'Consulting retainer',
            quantity: 2,
            unitPrice: '500.00',
            discountAmount: '50.00',
            taxAmount: '95.00',
          },
        ],
      }).success,
    ).toBe(true);

    // dueDate before issueDate
    expect(
      CreateInvoiceSchema.safeParse({
        customerId: UUID_1,
        issueDate: '2026-12-20',
        dueDate: '2026-12-10',
        items: [{ description: 'Item', quantity: 1, unitPrice: '10.00' }],
      }).success,
    ).toBe(false);

    // Empty items
    expect(
      CreateInvoiceSchema.safeParse({
        customerId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-20',
        items: [],
      }).success,
    ).toBe(false);

    // Discount exceeds qty * unitPrice
    expect(
      CreateInvoiceSchema.safeParse({
        customerId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-20',
        items: [
          {
            description: 'Widget',
            quantity: 2,
            unitPrice: '10.00',
            discountAmount: '20.01',
          },
        ],
      }).success,
    ).toBe(false);

    // Invalid unitPrice returns failure instead of throwing
    expect(
      CreateInvoiceSchema.safeParse({
        customerId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-20',
        items: [{ description: 'Widget', quantity: 1, unitPrice: 'abc' }],
      }).success,
    ).toBe(false);
  });

  it('validates CreateInvoiceFromSalesOrderSchema and UpdateInvoiceSchema', () => {
    // Allows omitted items (invoice all remaining quantities)
    expect(
      CreateInvoiceFromSalesOrderSchema.safeParse({
        salesOrderId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-30',
      }).success,
    ).toBe(true);

    // Rejects duplicate salesOrderItemId
    expect(
      CreateInvoiceFromSalesOrderSchema.safeParse({
        salesOrderId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-30',
        items: [
          { salesOrderItemId: UUID_2, quantity: 1 },
          { salesOrderItemId: UUID_2, quantity: 2 },
        ],
      }).success,
    ).toBe(false);

    expect(
      CreateInvoiceFromSalesOrderSchema.safeParse({
        salesOrderId: UUID_1,
        issueDate: '2026-12-10',
        dueDate: '2026-12-30',
        items: [
          { salesOrderItemId: UUID_2, quantity: 1 },
          { salesOrderItemId: UUID_3, quantity: 3 },
        ],
      }).success,
    ).toBe(true);

    expect(UpdateInvoiceSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateInvoiceSchema.safeParse({
        issueDate: '2026-12-25',
        dueDate: '2026-12-10',
      }).success,
    ).toBe(false);
  });

  it('validates CreatePaymentSchema', () => {
    expect(
      CreatePaymentSchema.safeParse({
        invoiceId: UUID_1,
        amount: '250.00',
        paymentDate: '2026-12-15',
        paymentMethod: 'BANK_TRANSFER',
        reference: 'WIRE-001',
      }).success,
    ).toBe(true);

    expect(
      CreatePaymentSchema.safeParse({
        invoiceId: UUID_1,
        amount: '0.00',
        paymentDate: '2026-12-15',
        paymentMethod: 'CASH',
      }).success,
    ).toBe(false);

    expect(
      CreatePaymentSchema.safeParse({
        invoiceId: UUID_1,
        amount: '-10.00',
        paymentDate: '2026-12-15',
        paymentMethod: 'CASH',
      }).success,
    ).toBe(false);

    expect(
      CreatePaymentSchema.safeParse({
        invoiceId: UUID_1,
        amount: '10.00',
        paymentDate: '2026-12-15',
        paymentMethod: 'CRYPTO',
      }).success,
    ).toBe(false);
  });

  it('validates expense category, expense, and receipt schemas', () => {
    expect(CreateExpenseCategorySchema.safeParse({ name: 'Fuel' }).success).toBe(true);
    expect(UpdateExpenseCategorySchema.safeParse({}).success).toBe(false);
    expect(UpdateExpenseSchema.safeParse({}).success).toBe(false);

    expect(
      CreateExpenseSchema.safeParse({
        categoryId: UUID_1,
        vendorName: 'Fleet Fuel Co.',
        description: 'Diesel refill for Van 1',
        amount: '125.40',
        expenseDate: '2026-12-12',
      }).success,
    ).toBe(true);

    expect(
      CreateExpenseSchema.safeParse({
        categoryId: UUID_1,
        vendorName: 'Fleet Fuel Co.',
        description: 'Zero amount test',
        amount: '0.00',
        expenseDate: '2026-12-12',
      }).success,
    ).toBe(false);

    expect(
      CreateExpenseSchema.safeParse({
        categoryId: UUID_1,
        vendorName: 'Fleet Fuel Co.',
        description: 'Negative amount test',
        amount: '-12.00',
        expenseDate: '2026-12-12',
      }).success,
    ).toBe(false);

    expect(
      PresignExpenseReceiptSchema.safeParse({
        fileName: 'receipt.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
      }).success,
    ).toBe(true);

    expect(
      PresignExpenseReceiptSchema.safeParse({
        fileName: 'malware.exe',
        mimeType: 'application/x-msdownload',
        fileSize: 1024,
      }).success,
    ).toBe(false);

    expect(
      PresignExpenseReceiptSchema.safeParse({
        fileName: 'huge.png',
        mimeType: 'image/png',
        fileSize: MAX_RECEIPT_FILE_BYTES + 1,
      }).success,
    ).toBe(false);
  });

  it('validates FinanceDashboardQuerySchema and negative net profit in FinanceDashboardSummarySchema', () => {
    expect(
      FinanceDashboardQuerySchema.safeParse({
        from: '2026-12-01',
        to: '2026-12-31',
        recentLimit: 5,
      }).success,
    ).toBe(true);

    expect(
      FinanceDashboardQuerySchema.safeParse({
        from: '2026-12-31',
        to: '2026-12-01',
      }).success,
    ).toBe(false);

    expect(
      FinanceDashboardQuerySchema.safeParse({
        recentLimit: 11,
      }).success,
    ).toBe(false);

    expect(
      FinanceDashboardSummarySchema.safeParse({
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitBasisLabels: {
          accrual: 'Issued invoices minus recorded expenses',
          cash: 'Collected payments minus recorded expenses',
        },
        totalInvoiced: '1000.00',
        totalCollected: '400.00',
        arOutstanding: '600.00',
        overdueCount: 0,
        overdueAmount: '0.00',
        totalRecordedExpenses: '2500.00',
        netProfitAccrual: '-1500.00',
        netProfitCash: '-2100.00',
        invoicesByStatus: {
          DRAFT: 1,
          ISSUED: 2,
          PARTIALLY_PAID: 1,
          PAID: 0,
          VOID: 0,
          OVERDUE: 0,
        },
        arAging: {
          current: { count: 1, amount: '600.00' },
          days1To30: { count: 0, amount: '0.00' },
          days31To60: { count: 0, amount: '0.00' },
          days61To90: { count: 0, amount: '0.00' },
          days90Plus: { count: 0, amount: '0.00' },
        },
        topOverdueInvoices: [],
        recentPayments: [],
        recentExpenses: [],
      }).success,
    ).toBe(true);
  });
});
