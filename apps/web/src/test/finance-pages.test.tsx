import * as React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ExpenseCategorySummary,
  ExpenseDetail,
  ExpenseSummary,
  FinanceDashboardSummary,
  InvoiceableSalesOrder,
  InvoiceDetail,
  InvoiceSummary,
  PaymentSummary,
  SalesOrderDetail,
  SalesOrderSummary,
} from '@workspace/shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearClientSession } from '../lib/api-client';
import { AppProviders } from '../providers/auth-provider';
import SalesOrderDetailPage from '../app/(app)/businessflow/sales-orders/[id]/page';
import FinanceExpensesPage from '../app/(app)/finance/expenses/page';
import FinanceInvoicesPage from '../app/(app)/finance/invoices/page';
import InvoiceDetailPage from '../app/(app)/finance/invoices/[id]/page';
import FinanceOverviewPage from '../app/(app)/finance/page';

let mockRouteId = '00000000-0000-4000-8000-000000000201';
let mockSearchParams = new URLSearchParams();
let mockPathname = '/finance';
const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: mockRouteId }),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => mockSearchParams,
  usePathname: () => mockPathname,
}));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getHeader(init: RequestInit | undefined, name: string): string | undefined {
  const headers = init?.headers;
  if (!headers) {
    return undefined;
  }
  if (headers instanceof Headers) {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found?.[1];
  }
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry?.[1];
}

const COMP_A = '00000000-0000-4000-8000-000000000010';
const USER_ID = '00000000-0000-4000-8000-000000000020';
const CUST_ID = '00000000-0000-4000-8000-000000000030';
const WH_ID = '00000000-0000-4000-8000-000000000040';
const VAR_ID = '00000000-0000-4000-8000-000000000050';
const SO_ID = '00000000-0000-4000-8000-000000000101';
const SOI_ID = '00000000-0000-4000-8000-000000000102';
const INV_OVERDUE_ID = '00000000-0000-4000-8000-000000000201';
const INV_DRAFT_ID = '00000000-0000-4000-8000-000000000202';
const INV_PARTIAL_ID = '00000000-0000-4000-8000-000000000203';
const INV_FROM_SO_ID = '00000000-0000-4000-8000-000000000204';
const PAY_ID = '00000000-0000-4000-8000-000000000301';
const PAY_NEW_ID = '00000000-0000-4000-8000-000000000302';
const CAT_ID = '00000000-0000-4000-8000-000000000401';
const EXP_ID = '00000000-0000-4000-8000-000000000501';
const EXP_CREATED_ID = '00000000-0000-4000-8000-000000000502';
const FILE_ID = '00000000-0000-4000-8000-000000000601';
const PRESIGN_UPLOAD_URL = 'https://minio.local/presigned/fuel.png';
const NOW_ISO = '2026-12-26T10:00:00.000Z';
const META = { page: 1, limit: 20, total: 1, totalPages: 1 };

const ACCOUNTANT_PERMISSIONS = [
  'settings.company.view',
  'notifications.notification.view',
  'customers.customer.view',
  'suppliers.supplier.view',
  'sales.order.view',
  'purchases.order.view',
  'reports.businessflow.view',
  'routepulse.delivery.view',
  'routepulse.report.view',
  'audit.log.view',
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

const MANAGER_FINANCE_READONLY_PERMISSIONS = [
  'sales.order.view',
  'customers.customer.view',
  'finance.invoice.view',
  'finance.payment.view',
  'finance.expense.view',
  'finance.report.view',
];

const SALES_STAFF_PERMISSIONS = [
  'products.category.view',
  'products.product.view',
  'inventory.warehouse.view',
  'inventory.stock.view',
  'customers.customer.view',
  'sales.order.view',
  'sales.order.create',
  'sales.order.update',
];

function makeMe(permissions: string[], roleSlug = 'accountant', roleName = 'Accountant') {
  return {
    user: {
      id: USER_ID,
      name: 'Taylor Finance',
      email: 'finance@acme.local',
      status: 'ACTIVE',
      emailVerifiedAt: NOW_ISO,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    activeCompanyId: COMP_A,
    memberships: [
      {
        membershipId: '00000000-0000-4000-8000-000000000099',
        companyId: COMP_A,
        companyName: 'Acme Commerce',
        companySlug: 'acme-commerce',
        companyStatus: 'ACTIVE',
        membershipStatus: 'ACTIVE',
        roles: [{ id: '00000000-0000-4000-8000-000000000088', name: roleName, slug: roleSlug }],
      },
    ],
    permissions,
  };
}

const SAMPLE_CATEGORY: ExpenseCategorySummary = {
  id: CAT_ID,
  companyId: COMP_A,
  name: 'Logistics Fuel',
  description: 'Fleet fuel and toll charges',
  status: 'ACTIVE',
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

function makeExpense(overrides?: Partial<ExpenseSummary>): ExpenseSummary {
  return {
    id: EXP_ID,
    companyId: COMP_A,
    categoryId: CAT_ID,
    categoryName: 'Logistics Fuel',
    expenseNumber: 'EXP-1001',
    vendorName: 'City Fuel Station',
    description: 'Diesel refill for Van 1',
    amount: '45.00',
    expenseDate: '2026-12-20',
    reference: 'REF-FUEL-01',
    notes: 'Monthly fleet route',
    status: 'DRAFT',
    receiptFileId: null,
    voidedAt: null,
    voidReason: null,
    recordedAt: null,
    createdBy: USER_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeExpenseDetail(overrides?: Partial<ExpenseDetail>): ExpenseDetail {
  return {
    ...makeExpense(overrides),
    receipt: null,
    ...overrides,
  };
}

function makeInvoiceSummary(overrides?: Partial<InvoiceSummary>): InvoiceSummary {
  return {
    id: INV_OVERDUE_ID,
    companyId: COMP_A,
    customerId: CUST_ID,
    customerNameSnapshot: 'Harbor Retail',
    salesOrderId: SO_ID,
    salesOrderNumber: 'SO-1001',
    invoiceNumber: 'INV-1001',
    issueDate: '2026-11-01',
    dueDate: '2026-12-01',
    status: 'ISSUED',
    effectiveStatus: 'OVERDUE',
    isOverdue: true,
    subtotal: '100.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    totalAmount: '100.00',
    amountPaid: '0.00',
    amountDue: '100.00',
    notes: null,
    createdBy: USER_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeInvoiceDetail(overrides?: Partial<InvoiceDetail>): InvoiceDetail {
  return {
    ...makeInvoiceSummary(overrides),
    items: [
      {
        id: '00000000-0000-4000-8000-000000000250',
        invoiceId: overrides?.id ?? INV_DRAFT_ID,
        salesOrderItemId: SOI_ID,
        productVariantId: VAR_ID,
        description: 'Shipping Carton — Reinforced',
        skuSnapshot: 'BOX-V2',
        quantity: 2,
        unitPrice: '50.00',
        discountAmount: '0.00',
        taxAmount: '0.00',
        totalAmount: '100.00',
      },
    ],
    payments: [],
    customerEmailSnapshot: 'billing@harbor.local',
    billingAddressSnapshot: '100 Harbor Blvd',
    voidReason: null,
    voidedAt: null,
    issuedAt: null,
    paidAt: null,
    ...overrides,
  };
}

function makePaymentSummary(overrides?: Partial<PaymentSummary>): PaymentSummary {
  return {
    id: PAY_ID,
    companyId: COMP_A,
    invoiceId: INV_PARTIAL_ID,
    invoiceNumber: 'INV-1003',
    customerId: CUST_ID,
    customerName: 'Harbor Retail',
    paymentNumber: 'PAY-1001',
    amount: '40.00',
    paymentDate: '2026-12-22',
    paymentMethod: 'BANK_TRANSFER',
    reference: 'WIRE-001',
    notes: null,
    status: 'ACTIVE',
    voidedAt: null,
    voidReason: null,
    recordedBy: USER_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeSalesOrderSummary(): SalesOrderSummary {
  return {
    id: SO_ID,
    companyId: COMP_A,
    customerId: CUST_ID,
    customerName: 'Harbor Retail',
    warehouseId: WH_ID,
    warehouseName: 'Main Warehouse',
    orderNumber: 'SO-1001',
    orderDate: '2026-12-20',
    status: 'CONFIRMED',
    subtotal: '100.00',
    taxAmount: '0.00',
    discountAmount: '0.00',
    totalAmount: '100.00',
    notes: null,
    createdBy: USER_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };
}

function makeSalesOrderDetail(): SalesOrderDetail {
  return {
    ...makeSalesOrderSummary(),
    items: [
      {
        id: SOI_ID,
        salesOrderId: SO_ID,
        productVariantId: VAR_ID,
        productNameSnapshot: 'Shipping Carton',
        variantNameSnapshot: 'Reinforced',
        skuSnapshot: 'BOX-V2',
        quantity: 4,
        unitPrice: '25.00',
        discountAmount: '0.00',
        taxAmount: '0.00',
        totalAmount: '100.00',
      },
    ],
  };
}

const SAMPLE_DASHBOARD_NEGATIVE: FinanceDashboardSummary = {
  periodFrom: '2026-12-01',
  periodTo: '2026-12-31',
  profitBasisLabels: {
    accrual: 'Total Invoiced − Recorded Expenses',
    cash: 'Total Collected − Recorded Expenses',
  },
  totalInvoiced: '500.00',
  totalCollected: '70.00',
  arOutstanding: '430.00',
  overdueCount: 1,
  overdueAmount: '100.00',
  totalRecordedExpenses: '520.00',
  netProfitAccrual: '-20.00',
  netProfitCash: '-450.00',
  invoicesByStatus: {
    DRAFT: 0,
    ISSUED: 1,
    PARTIALLY_PAID: 1,
    PAID: 0,
    VOID: 0,
    OVERDUE: 1,
  },
  arAging: {
    current: { count: 1, amount: '330.00' },
    days1To30: { count: 1, amount: '100.00' },
    days31To60: { count: 0, amount: '0.00' },
    days61To90: { count: 0, amount: '0.00' },
    days90Plus: { count: 0, amount: '0.00' },
  },
  topOverdueInvoices: [makeInvoiceSummary()],
  recentPayments: [makePaymentSummary()],
  recentExpenses: [makeExpense({ status: 'RECORDED', amount: '520.00' })],
};

const EMPTY_DASHBOARD: FinanceDashboardSummary = {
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
};

const SAMPLE_INVOICEABLE_SO: InvoiceableSalesOrder = {
  salesOrderId: SO_ID,
  salesOrderNumber: 'SO-1001',
  orderDate: '2026-12-20',
  status: 'CONFIRMED',
  customerId: CUST_ID,
  customerName: 'Harbor Retail',
  totalAmount: '100.00',
  items: [
    {
      salesOrderItemId: SOI_ID,
      productVariantId: VAR_ID,
      productNameSnapshot: 'Shipping Carton',
      variantNameSnapshot: 'Reinforced',
      skuSnapshot: 'BOX-V2',
      orderedQuantity: 4,
      invoicedQuantity: 0,
      remainingQuantity: 4,
      unitPrice: '25.00',
      discountAmount: '0.00',
      taxAmount: '0.00',
    },
  ],
};

function handleAuth(url: string, permissions: string[], roleSlug = 'accountant', roleName = 'Accountant') {
  if (url.endsWith('/auth/refresh')) {
    return jsonResponse(200, { success: true, data: { accessToken: 'tok-fin', expiresIn: 900 } });
  }
  if (url.endsWith('/auth/me')) {
    return jsonResponse(200, { success: true, data: makeMe(permissions, roleSlug, roleName) });
  }
  return null;
}

describe('Finance UI Pages & Sales Order Linked Invoices (RTL)', () => {
  beforeAll(() => {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.setPointerCapture) {
      Element.prototype.setPointerCapture = () => undefined;
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => undefined;
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => undefined;
    }
  });

  beforeEach(() => {
    clearClientSession();
    mockRouteId = INV_OVERDUE_ID;
    mockSearchParams = new URLSearchParams();
    mockPathname = '/finance';
    mockPush.mockReset();
    mockReplace.mockReset();
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders Finance Overview P&L with accrual/cash labels, negative net profit, aging buckets, overdue link, empty state, and error retry', async () => {
    let mode: 'data' | 'empty' | 'error' = 'data';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authRes = handleAuth(url, ACCOUNTANT_PERMISSIONS);
        if (authRes) {
          return authRes;
        }
        if (url.includes('/finance/dashboard')) {
          if (mode === 'error') {
            return jsonResponse(500, {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Finance metrics offline', details: [] },
            });
          }
          return jsonResponse(200, {
            success: true,
            data: mode === 'empty' ? EMPTY_DASHBOARD : SAMPLE_DASHBOARD_NEGATIVE,
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const first = render(
      <AppProviders>
        <FinanceOverviewPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Net Operating Profit (Accrual Basis)')).toBeInTheDocument();
    expect(screen.getByText('Net Operating Profit (Cash Basis)')).toBeInTheDocument();
    expect(screen.getByText(/Total Invoiced − Recorded Expenses/)).toBeInTheDocument();
    expect(screen.getByText(/Total Collected − Recorded Expenses/)).toBeInTheDocument();
    expect(screen.getByText('-$20.00')).toBeInTheDocument();
    expect(screen.getByText('-$450.00')).toBeInTheDocument();

    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getByText('1–30 Days')).toBeInTheDocument();
    expect(screen.getByText('31–60 Days')).toBeInTheDocument();
    expect(screen.getByText('61–90 Days')).toBeInTheDocument();
    expect(screen.getByText('90+ Days')).toBeInTheDocument();

    const overdueLink = screen.getByRole('link', { name: 'INV-1001' });
    expect(overdueLink).toHaveAttribute('href', `/finance/invoices/${INV_OVERDUE_ID}`);
    first.unmount();

    mode = 'empty';
    const emptyRender = render(
      <AppProviders>
        <FinanceOverviewPage />
      </AppProviders>,
    );
    expect(await screen.findByText('No overdue invoices')).toBeInTheDocument();
    expect(screen.getByText('No recent payments')).toBeInTheDocument();
    expect(screen.getByText('No recent expenses')).toBeInTheDocument();
    emptyRender.unmount();

    mode = 'error';
    render(
      <AppProviders>
        <FinanceOverviewPage />
      </AppProviders>,
    );
    expect(await screen.findByText('Finance metrics offline')).toBeInTheDocument();
    mode = 'data';
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('-$20.00')).toBeInTheDocument();
  });

  it('does not fetch /finance/dashboard when user lacks finance.report.view', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const authRes = handleAuth(url, SALES_STAFF_PERMISSIONS, 'sales_staff', 'Sales Staff');
      if (authRes) {
        return authRes;
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <FinanceOverviewPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Restricted access')).toBeInTheDocument();
    const calledDashboard = fetchMock.mock.calls.some(([input]) =>
      String(input).includes('/finance/dashboard'),
    );
    expect(calledDashboard).toBe(false);
  });

  it('filters invoices by OVERDUE and reuses the same Idempotency-Key across retry in CreateInvoiceFromSoDialog', async () => {
    mockPathname = '/finance/invoices';
    const invoiceListUrls: string[] = [];
    const fromSoRequests: Array<{ key: string | undefined; body: unknown }> = [];
    let failFirstFromSo = true;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const authRes = handleAuth(url, ACCOUNTANT_PERMISSIONS);
        if (authRes) {
          return authRes;
        }
        if (url.includes('/businessflow/customers')) {
          return jsonResponse(200, {
            success: true,
            data: [{ id: CUST_ID, name: 'Harbor Retail' }],
            meta: META,
          });
        }
        if (url.includes('/businessflow/sales-orders')) {
          return jsonResponse(200, {
            success: true,
            data: [makeSalesOrderSummary()],
            meta: META,
          });
        }
        if (url.includes(`/finance/sales-orders/${SO_ID}/invoiceable-items`)) {
          return jsonResponse(200, { success: true, data: SAMPLE_INVOICEABLE_SO });
        }
        if (url.endsWith('/finance/invoices/from-sales-order') && method === 'POST') {
          fromSoRequests.push({
            key: getHeader(init, 'Idempotency-Key'),
            body: JSON.parse(String(init?.body)),
          });
          if (failFirstFromSo) {
            failFirstFromSo = false;
            return jsonResponse(500, {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Transient server failure', details: [] },
            });
          }
          return jsonResponse(201, {
            success: true,
            data: makeInvoiceDetail({
              id: INV_FROM_SO_ID,
              invoiceNumber: 'INV-1004',
              status: 'DRAFT',
              effectiveStatus: 'DRAFT',
              isOverdue: false,
              totalAmount: '50.00',
              amountDue: '50.00',
            }),
          });
        }
        if (url.includes('/finance/invoices') && method === 'GET') {
          invoiceListUrls.push(url);
          const isOverdueFilter = url.includes('status=OVERDUE');
          return jsonResponse(200, {
            success: true,
            data: isOverdueFilter
              ? [makeInvoiceSummary()]
              : [
                  makeInvoiceSummary(),
                  makeInvoiceSummary({
                    id: INV_DRAFT_ID,
                    invoiceNumber: 'INV-1002',
                    status: 'DRAFT',
                    effectiveStatus: 'DRAFT',
                    isOverdue: false,
                  }),
                ],
            meta: META,
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const user = userEvent.setup();
    render(
      <AppProviders>
        <FinanceInvoicesPage />
      </AppProviders>,
    );

    expect(await screen.findByText('INV-1001')).toBeInTheDocument();

    // Filter by OVERDUE
    await user.click(screen.getByRole('combobox', { name: 'Filter by status' }));
    await user.click(await screen.findByRole('option', { name: 'Overdue' }));
    await waitFor(() => {
      expect(invoiceListUrls.some((url) => url.includes('status=OVERDUE'))).toBe(true);
    });

    // Open CreateInvoiceFromSoDialog and submit partial qty with retry
    await user.click(screen.getByRole('button', { name: 'Create from Sales Order' }));
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('combobox', { name: /Sales order/i }));
    await user.click(await screen.findByRole('option', { name: /SO-1001 — Harbor Retail/i }));

    const qtyInput = await within(dialog).findByLabelText('Invoice quantity for BOX-V2');
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');

    await user.click(within(dialog).getByRole('button', { name: 'Create draft invoice' }));
    expect(await within(dialog).findByText('Transient server failure')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Create draft invoice' }));
    await waitFor(() => expect(fromSoRequests).toHaveLength(2));

    expect(fromSoRequests[0]!.key).toBeTruthy();
    expect(fromSoRequests[0]!.key).toBe(fromSoRequests[1]!.key);
    expect(fromSoRequests[0]!.body).toMatchObject({
      salesOrderId: SO_ID,
      items: [{ salesOrderItemId: SOI_ID, quantity: 2 }],
    });
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(`/finance/invoices/${INV_FROM_SO_ID}`);
    });
  }, 15_000);

  it('handles DRAFT issue with Idempotency-Key and Void Invoice visibility on Invoice Detail', async () => {
    mockRouteId = INV_DRAFT_ID;
    mockPathname = `/finance/invoices/${INV_DRAFT_ID}`;
    let issueKey: string | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const authRes = handleAuth(url, ACCOUNTANT_PERMISSIONS);
        if (authRes) {
          return authRes;
        }
        if (url.endsWith(`/finance/invoices/${INV_DRAFT_ID}/issue`) && method === 'POST') {
          issueKey = getHeader(init, 'Idempotency-Key');
          return jsonResponse(200, {
            success: true,
            data: makeInvoiceDetail({
              id: INV_DRAFT_ID,
              invoiceNumber: 'INV-1002',
              status: 'ISSUED',
              effectiveStatus: 'ISSUED',
              isOverdue: false,
              issuedAt: NOW_ISO,
            }),
          });
        }
        if (url.endsWith(`/finance/invoices/${INV_DRAFT_ID}`) && method === 'GET') {
          return jsonResponse(200, {
            success: true,
            data: makeInvoiceDetail({
              id: INV_DRAFT_ID,
              invoiceNumber: 'INV-1002',
              status: 'DRAFT',
              effectiveStatus: 'DRAFT',
              isOverdue: false,
            }),
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const user = userEvent.setup();
    render(
      <AppProviders>
        <InvoiceDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { name: 'Invoice INV-1002' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Void Invoice' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Issue Invoice' }));
    const confirmDialog = await screen.findByRole('dialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Issue Invoice' }));

    await waitFor(() => expect(issueKey).toBeTruthy());
  }, 15_000);

  it('hides Void Invoice on PARTIALLY_PAID with active payment, blocks overpayment client-side, records payment with Idempotency-Key, and voids payment with reason', async () => {
    mockRouteId = INV_PARTIAL_ID;
    mockPathname = `/finance/invoices/${INV_PARTIAL_ID}`;
    const paymentPostKeys: Array<string | undefined> = [];
    const voidPaymentBodies: unknown[] = [];

    const activePayment = makePaymentSummary();
    const partialInvoice = makeInvoiceDetail({
      id: INV_PARTIAL_ID,
      invoiceNumber: 'INV-1003',
      status: 'PARTIALLY_PAID',
      effectiveStatus: 'PARTIALLY_PAID',
      isOverdue: false,
      totalAmount: '100.00',
      amountPaid: '40.00',
      amountDue: '60.00',
      payments: [
        {
          id: activePayment.id,
          paymentNumber: activePayment.paymentNumber,
          amount: activePayment.amount,
          paymentDate: activePayment.paymentDate,
          paymentMethod: activePayment.paymentMethod,
          reference: activePayment.reference,
          status: 'ACTIVE',
          voidedAt: null,
          voidReason: null,
          createdAt: NOW_ISO,
        },
      ],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const authRes = handleAuth(url, ACCOUNTANT_PERMISSIONS);
        if (authRes) {
          return authRes;
        }
        if (url.endsWith(`/finance/invoices/${INV_PARTIAL_ID}`) && method === 'GET') {
          return jsonResponse(200, { success: true, data: partialInvoice });
        }
        if (url.endsWith('/finance/payments') && method === 'POST') {
          paymentPostKeys.push(getHeader(init, 'Idempotency-Key'));
          return jsonResponse(201, {
            success: true,
            data: makePaymentSummary({
              id: PAY_NEW_ID,
              paymentNumber: 'PAY-1002',
              amount: '25.00',
            }),
          });
        }
        if (url.endsWith(`/finance/payments/${PAY_ID}/void`) && method === 'POST') {
          voidPaymentBodies.push(JSON.parse(String(init?.body)));
          return jsonResponse(200, {
            success: true,
            data: makePaymentSummary({
              status: 'VOIDED',
              voidedAt: NOW_ISO,
              voidReason: 'Duplicate wire entry',
            }),
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const user = userEvent.setup();
    render(
      <AppProviders>
        <InvoiceDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { name: 'Invoice INV-1003' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void Invoice' })).not.toBeInTheDocument();

    // Open Record Payment and test client-side overpayment guard
    await user.click(screen.getAllByRole('button', { name: 'Record Payment' })[0]!);
    const payDialog = await screen.findByRole('dialog');
    const amountInput = within(payDialog).getByLabelText(/Payment amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, '80.00');
    await user.click(within(payDialog).getByRole('button', { name: 'Record payment' }));

    expect(
      await within(payDialog).findByText(/cannot exceed balance due \(60\.00\)/i),
    ).toBeInTheDocument();
    expect(paymentPostKeys).toHaveLength(0);

    // Valid partial payment sends Idempotency-Key
    await user.clear(amountInput);
    await user.type(amountInput, '25.00');
    await user.click(within(payDialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(paymentPostKeys).toHaveLength(1));
    expect(paymentPostKeys[0]).toBeTruthy();

    // Void Payment submits reason
    await user.click(screen.getByRole('button', { name: 'Void Payment' }));
    const voidDialog = await screen.findByRole('dialog');
    await user.type(within(voidDialog).getByLabelText(/Reason/i), 'Duplicate wire entry');
    await user.click(within(voidDialog).getByRole('button', { name: 'Void Payment' }));
    await waitFor(() => expect(voidPaymentBodies).toHaveLength(1));
    expect(voidPaymentBodies[0]).toEqual({ reason: 'Duplicate wire entry' });
  }, 15_000);

  it('hides mutation actions on Invoice Detail for read-only Manager', async () => {
    mockRouteId = INV_PARTIAL_ID;
    mockPathname = `/finance/invoices/${INV_PARTIAL_ID}`;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authRes = handleAuth(url, MANAGER_FINANCE_READONLY_PERMISSIONS, 'manager', 'Manager');
        if (authRes) {
          return authRes;
        }
        if (url.endsWith(`/finance/invoices/${INV_PARTIAL_ID}`)) {
          return jsonResponse(200, {
            success: true,
            data: makeInvoiceDetail({
              id: INV_PARTIAL_ID,
              invoiceNumber: 'INV-1003',
              status: 'PARTIALLY_PAID',
              effectiveStatus: 'PARTIALLY_PAID',
              isOverdue: false,
              amountPaid: '40.00',
              amountDue: '60.00',
              payments: [
                {
                  id: PAY_ID,
                  paymentNumber: 'PAY-1001',
                  amount: '40.00',
                  paymentDate: '2026-12-22',
                  paymentMethod: 'BANK_TRANSFER',
                  reference: 'WIRE-001',
                  status: 'ACTIVE',
                  voidedAt: null,
                  voidReason: null,
                  createdAt: NOW_ISO,
                },
              ],
            }),
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    render(
      <AppProviders>
        <InvoiceDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { name: 'Invoice INV-1003' })).toBeInTheDocument();
    expect(screen.getByText('PAY-1001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue Invoice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void Invoice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void Payment' })).not.toBeInTheDocument();
  });

  it('hides expense and category mutation controls for read-only Manager', async () => {
    mockPathname = '/finance/expenses';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const authRes = handleAuth(url, MANAGER_FINANCE_READONLY_PERMISSIONS, 'manager', 'Manager');
        if (authRes) {
          return authRes;
        }
        if (url.includes('/finance/expense-categories')) {
          return jsonResponse(200, { success: true, data: [SAMPLE_CATEGORY], meta: META });
        }
        if (url.includes('/finance/expenses')) {
          return jsonResponse(200, { success: true, data: [makeExpense()], meta: META });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const user = userEvent.setup();
    render(
      <AppProviders>
        <FinanceExpensesPage />
      </AppProviders>,
    );

    expect(await screen.findByText('EXP-1001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Expense' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Categories' }));
    expect(await screen.findByText('Logistics Fuel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Category' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('executes exact 4-step receipt upload sequence when Accountant creates expense with PNG receipt, and supports Record & Void', async () => {
    mockPathname = '/finance/expenses';
    const sequence: string[] = [];
    let currentExpense = makeExpense();
    const voidReasons: unknown[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const authRes = handleAuth(url, ACCOUNTANT_PERMISSIONS);
        if (authRes) {
          return authRes;
        }
        if (url.includes('/finance/expense-categories')) {
          return jsonResponse(200, { success: true, data: [SAMPLE_CATEGORY], meta: META });
        }
        if (url.endsWith('/finance/expenses') && method === 'POST') {
          sequence.push('POST /finance/expenses');
          return jsonResponse(201, {
            success: true,
            data: makeExpenseDetail({ id: EXP_CREATED_ID, expenseNumber: 'EXP-1002' }),
          });
        }
        if (url.endsWith(`/finance/expenses/${EXP_CREATED_ID}/receipt/presign`) && method === 'POST') {
          sequence.push(`POST /finance/expenses/${EXP_CREATED_ID}/receipt/presign`);
          return jsonResponse(201, {
            success: true,
            data: {
              fileId: FILE_ID,
              uploadUrl: PRESIGN_UPLOAD_URL,
              objectKey: `${COMP_A}/receipts/fuel.png`,
              expiresIn: 900,
            },
          });
        }
        if (url === PRESIGN_UPLOAD_URL && method === 'PUT') {
          sequence.push(`PUT ${PRESIGN_UPLOAD_URL}`);
          return new Response(null, { status: 200 });
        }
        if (url.endsWith(`/finance/expenses/${EXP_CREATED_ID}/receipt`) && method === 'POST') {
          sequence.push(`POST /finance/expenses/${EXP_CREATED_ID}/receipt`);
          return jsonResponse(200, {
            success: true,
            data: makeExpenseDetail({
              id: EXP_CREATED_ID,
              expenseNumber: 'EXP-1002',
              receiptFileId: FILE_ID,
              receipt: {
                id: FILE_ID,
                originalName: 'fuel.png',
                mimeType: 'image/png',
                fileSize: 9,
                downloadUrl: 'https://minio.local/download/fuel.png',
              },
            }),
          });
        }
        if (url.endsWith(`/finance/expenses/${EXP_ID}/record`) && method === 'POST') {
          currentExpense = makeExpense({ status: 'RECORDED', recordedAt: NOW_ISO });
          return jsonResponse(200, { success: true, data: makeExpenseDetail(currentExpense) });
        }
        if (url.endsWith(`/finance/expenses/${EXP_ID}/void`) && method === 'POST') {
          voidReasons.push(JSON.parse(String(init?.body)));
          currentExpense = makeExpense({
            status: 'VOIDED',
            voidedAt: NOW_ISO,
            voidReason: 'Entered twice',
          });
          return jsonResponse(200, { success: true, data: makeExpenseDetail(currentExpense) });
        }
        if (url.includes('/finance/expenses') && method === 'GET') {
          return jsonResponse(200, { success: true, data: [currentExpense], meta: META });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const user = userEvent.setup();
    render(
      <AppProviders>
        <FinanceExpensesPage />
      </AppProviders>,
    );

    expect(await screen.findByText('EXP-1001')).toBeInTheDocument();

    // Create expense with PNG receipt
    await user.click(screen.getByRole('button', { name: 'New Expense' }));
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('combobox', { name: /Category/i }));
    await user.click(await screen.findByRole('option', { name: 'Logistics Fuel' }));
    await user.type(within(dialog).getByLabelText(/Vendor/i), 'Metro Fuel');
    await user.type(within(dialog).getByLabelText(/Amount/i), '15.00');
    await user.type(within(dialog).getByLabelText(/Description/i), 'Fuel receipt upload');

    const fileInput = within(dialog).getByLabelText(/Receipt attachment/i);
    const pngFile = new File(['png-bytes'], 'fuel.png', { type: 'image/png' });
    await user.upload(fileInput, pngFile);

    await user.click(within(dialog).getByRole('button', { name: 'Create expense' }));
    await waitFor(() => expect(sequence).toHaveLength(4));
    expect(sequence).toEqual([
      'POST /finance/expenses',
      `POST /finance/expenses/${EXP_CREATED_ID}/receipt/presign`,
      `PUT ${PRESIGN_UPLOAD_URL}`,
      `POST /finance/expenses/${EXP_CREATED_ID}/receipt`,
    ]);

    // Record DRAFT expense -> RECORDED
    await user.click(screen.getByRole('button', { name: 'Record' }));
    const recordDialog = await screen.findByRole('dialog');
    await user.click(within(recordDialog).getByRole('button', { name: 'Record expense' }));
    expect(await screen.findByText('RECORDED')).toBeInTheDocument();

    // Void RECORDED expense -> VOIDED
    await user.click(screen.getByRole('button', { name: 'Void' }));
    const voidDialog = await screen.findByRole('dialog');
    await user.type(within(voidDialog).getByLabelText(/Reason/i), 'Entered twice');
    await user.click(within(voidDialog).getByRole('button', { name: 'Void expense' }));
    await waitFor(() => expect(voidReasons).toHaveLength(1));
    expect(voidReasons[0]).toEqual({ reason: 'Entered twice' });
  }, 15_000);

  it('renders linked invoices and Create Invoice link on Sales Order detail when permitted, and skips fetch for Sales Staff', async () => {
    mockRouteId = SO_ID;
    mockPathname = `/businessflow/sales-orders/${SO_ID}`;

    const permittedFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const authRes = handleAuth(url, ACCOUNTANT_PERMISSIONS);
      if (authRes) {
        return authRes;
      }
      if (url.endsWith(`/businessflow/sales-orders/${SO_ID}`)) {
        return jsonResponse(200, { success: true, data: makeSalesOrderDetail() });
      }
      if (url.includes('/routepulse/deliveries')) {
        return jsonResponse(200, { success: true, data: [], meta: { ...META, total: 0, totalPages: 0 } });
      }
      if (url.includes('/finance/invoices')) {
        return jsonResponse(200, {
          success: true,
          data: [makeInvoiceSummary({ invoiceNumber: 'INV-LINKED-1', effectiveStatus: 'ISSUED', isOverdue: false })],
          meta: META,
        });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', permittedFetch);

    const permittedRender = render(
      <AppProviders>
        <SalesOrderDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { name: 'Sales Order SO-1001' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'INV-LINKED-1' })).toHaveAttribute(
      'href',
      `/finance/invoices/${INV_OVERDUE_ID}`,
    );
    expect(screen.getByRole('link', { name: 'Create Invoice' })).toHaveAttribute(
      'href',
      `/finance/invoices?salesOrderId=${SO_ID}`,
    );
    permittedRender.unmount();

    // Sales Staff lacks finance.* permissions: must NOT fetch /finance/invoices
    const salesStaffFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const authRes = handleAuth(url, SALES_STAFF_PERMISSIONS, 'sales_staff', 'Sales Staff');
      if (authRes) {
        return authRes;
      }
      if (url.endsWith(`/businessflow/sales-orders/${SO_ID}`)) {
        return jsonResponse(200, { success: true, data: makeSalesOrderDetail() });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', salesStaffFetch);

    render(
      <AppProviders>
        <SalesOrderDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { name: 'Sales Order SO-1001' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create Invoice' })).not.toBeInTheDocument();
    expect(
      await screen.findByText('You do not have permission to view Finance invoices.'),
    ).toBeInTheDocument();
    const calledFinanceInvoices = salesStaffFetch.mock.calls.some(([input]) =>
      String(input).includes('/finance/invoices'),
    );
    expect(calledFinanceInvoices).toBe(false);
  });
});
