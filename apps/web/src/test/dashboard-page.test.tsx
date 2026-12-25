import * as React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  AuditLogItem,
  BusinessFlowDashboardSummary,
  RoutePulseDashboardSummary,
} from '@workspace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearClientSession } from '../lib/api-client';
import { AppProviders } from '../providers/auth-provider';
import DashboardPage from '../app/(app)/dashboard/page';

vi.mock('next/navigation', () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/dashboard',
}));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getHeader(init: RequestInit | undefined, name: string): string | null {
  if (!init?.headers) {
    return null;
  }
  return new Headers(init.headers).get(name);
}

const NOW_ISO = '2026-12-25T10:00:00.000Z';

const OWNER_PERMS = [
  'reports.businessflow.view',
  'routepulse.report.view',
  'audit.log.view',
  'sales.order.view',
  'routepulse.delivery.view',
  'routepulse.driver.view',
  'routepulse.vehicle.view',
  'products.product.view',
  'inventory.warehouse.view',
  'inventory.stock.view',
  'purchases.order.view',
  'settings.company.view',
];

function makeMe(
  permissions: string[],
  options?: {
    activeCompanyId?: string;
    includeCompanyB?: boolean;
  },
) {
  const activeCompanyId = options?.activeCompanyId ?? 'comp-a';
  const memberships = [
    {
      membershipId: 'mem-a',
      companyId: 'comp-a',
      companyName: 'Acme Commerce',
      companySlug: 'acme-commerce',
      companyStatus: 'ACTIVE',
      membershipStatus: 'ACTIVE',
      roles: [{ id: 'role-owner', name: 'Owner', slug: 'owner' }],
    },
  ];
  if (options?.includeCompanyB) {
    memberships.push({
      membershipId: 'mem-b',
      companyId: 'comp-b',
      companyName: 'Beacon Logistics',
      companySlug: 'beacon-logistics',
      companyStatus: 'ACTIVE',
      membershipStatus: 'ACTIVE',
      roles: [{ id: 'role-owner-b', name: 'Owner', slug: 'owner' }],
    });
  }
  return {
    user: {
      id: 'user-1',
      name: 'Taylor Admin',
      email: 'taylor@acme.local',
      status: 'ACTIVE',
      emailVerifiedAt: NOW_ISO,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    activeCompanyId,
    memberships,
    permissions,
  };
}

const BF_SUMMARY_A: BusinessFlowDashboardSummary = {
  totalProducts: 42,
  activeProducts: 38,
  totalWarehouses: 3,
  activeWarehouses: 3,
  totalOnHandUnits: 1450,
  totalReservedUnits: 120,
  inventoryValue: '123456789012.34',
  lowStockThreshold: 10,
  lowStockCount: 2,
  lowStockItems: [
    {
      inventoryId: 'inv-1',
      warehouseId: 'wh-1',
      warehouseName: 'Main Warehouse',
      warehouseCode: 'WH-MAIN',
      productId: 'prod-1',
      productName: 'Canvas Tote',
      productVariantId: 'var-1',
      variantName: 'Default',
      sku: 'TOT-001',
      quantityOnHand: 5,
      quantityReserved: 5,
      quantityAvailable: 0,
    },
    {
      inventoryId: 'inv-2',
      warehouseId: 'wh-1',
      warehouseName: 'Main Warehouse',
      warehouseCode: 'WH-MAIN',
      productId: 'prod-2',
      productName: 'Cotton Tee',
      productVariantId: 'var-2',
      variantName: 'Large',
      sku: 'TEE-L',
      quantityOnHand: 8,
      quantityReserved: 2,
      quantityAvailable: 6,
    },
  ],
  salesByStatus: {
    DRAFT: 2,
    CONFIRMED: 5,
    PROCESSING: 3,
    PARTIALLY_DELIVERED: 1,
    DELIVERED: 9,
    CANCELLED: 1,
  },
  confirmedSalesValue: '45210.50',
  pendingPurchasesCount: 4,
  draftPurchasesCount: 1,
  purchasesByStatus: {
    DRAFT: 1,
    CONFIRMED: 2,
    PARTIALLY_RECEIVED: 2,
    RECEIVED: 6,
    CANCELLED: 0,
  },
  recentSalesOrders: [
    {
      id: 'so-1',
      orderNumber: 'SO-1001',
      orderDate: '2026-12-24',
      status: 'CONFIRMED',
      totalAmount: '1250.75',
      customerId: 'cust-1',
      customerName: 'Northwind Retail',
      createdAt: NOW_ISO,
    },
  ],
  recentMovements: [],
};

const BF_SUMMARY_B: BusinessFlowDashboardSummary = {
  ...BF_SUMMARY_A,
  totalProducts: 12,
  activeProducts: 11,
  inventoryValue: '9800.00',
  lowStockCount: 0,
  lowStockItems: [],
  confirmedSalesValue: '3200.00',
  pendingPurchasesCount: 1,
  recentSalesOrders: [
    {
      id: 'so-b1',
      orderNumber: 'SO-B2001',
      orderDate: '2026-12-25',
      status: 'DELIVERED',
      totalAmount: '950.00',
      customerId: 'cust-b1',
      customerName: 'Harbor Wholesale',
      createdAt: NOW_ISO,
    },
  ],
};

const RP_SUMMARY_A: RoutePulseDashboardSummary = {
  totalDeliveries: 15,
  deliveriesByStatus: {
    PENDING: 2,
    ASSIGNED: 1,
    IN_TRANSIT: 2,
    DELIVERED: 8,
    FAILED: 2,
    RETURNED: 0,
    CANCELLED: 0,
  },
  activeDrivers: 6,
  availableDrivers: 4,
  onDeliveryDrivers: 2,
  activeVehicles: 5,
  vehiclesInTransit: 2,
  completionRatePercent: 80,
  actionNeededDeliveries: [
    {
      id: 'del-1',
      deliveryNumber: 'DEL-1001',
      deliveryDate: '2026-12-25',
      status: 'FAILED',
      salesOrderId: 'so-1',
      salesOrderNumber: 'SO-1001',
      customerName: 'Northwind Retail',
      driverName: 'Alex Rivera',
      vehicleRegistration: 'VAN-042',
      failureReason: 'Loading dock closed',
      updatedAt: NOW_ISO,
      createdAt: NOW_ISO,
    },
    {
      id: 'del-2',
      deliveryNumber: 'DEL-1002',
      deliveryDate: '2026-12-26',
      status: 'PENDING',
      salesOrderId: 'so-2',
      salesOrderNumber: 'SO-1002',
      customerName: 'Pinecrest Market',
      driverName: null,
      vehicleRegistration: null,
      failureReason: null,
      updatedAt: NOW_ISO,
      createdAt: NOW_ISO,
    },
  ],
  recentDeliveries: [
    {
      id: 'del-3',
      deliveryNumber: 'DEL-1003',
      deliveryDate: '2026-12-25',
      status: 'DELIVERED',
      salesOrderId: 'so-1',
      salesOrderNumber: 'SO-1001',
      customerName: 'Northwind Retail',
      driverName: 'Alex Rivera',
      vehicleRegistration: 'VAN-042',
      failureReason: null,
      updatedAt: NOW_ISO,
      createdAt: NOW_ISO,
    },
  ],
};

const RP_SUMMARY_B: RoutePulseDashboardSummary = {
  ...RP_SUMMARY_A,
  totalDeliveries: 7,
  deliveriesByStatus: {
    PENDING: 1,
    ASSIGNED: 0,
    IN_TRANSIT: 1,
    DELIVERED: 5,
    FAILED: 0,
    RETURNED: 0,
    CANCELLED: 0,
  },
  activeDrivers: 3,
  availableDrivers: 2,
  activeVehicles: 3,
  vehiclesInTransit: 1,
  completionRatePercent: 100,
  actionNeededDeliveries: [],
  recentDeliveries: [],
};

const AUDIT_ITEMS: AuditLogItem[] = [
  {
    id: 'aud-1',
    companyId: 'comp-a',
    userId: 'user-1',
    userEmail: 'taylor@acme.local',
    userName: 'Taylor Admin',
    action: 'sales_order.confirmed',
    entityType: 'sales_order',
    entityId: 'so-1',
    ipAddress: null,
    oldValues: null,
    newValues: null,
    createdAt: NOW_ISO,
  },
];

describe('Operational Dashboard Page (RTL)', () => {
  beforeEach(() => {
    clearClientSession();
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders BusinessFlow, RoutePulse, and audit sections for Owner with X-Company-Id and no Phase 3 placeholder', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, { success: true, data: makeMe(OWNER_PERMS) });
      }
      if (url.includes('/businessflow/dashboard')) {
        return jsonResponse(200, { success: true, data: BF_SUMMARY_A });
      }
      if (url.includes('/routepulse/dashboard')) {
        return jsonResponse(200, { success: true, data: RP_SUMMARY_A });
      }
      if (url.includes('/audit-logs')) {
        return jsonResponse(200, {
          success: true,
          data: AUDIT_ITEMS,
          meta: { page: 1, limit: 5, total: 1, totalPages: 1 },
        });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <DashboardPage />
      </AppProviders>,
    );

    expect(await screen.findByText('$123,456,789,012.34')).toBeInTheDocument();
    expect(screen.getByText('$45,210.50')).toBeInTheDocument();
    expect(screen.getByText('38')).toBeInTheDocument();
    expect(screen.getByText('42 total')).toBeInTheDocument();
    expect(screen.getByText('Available ≤ 10 units')).toBeInTheDocument();
    expect(screen.getByText('4 pending POs')).toBeInTheDocument();
    expect(screen.getByText('Canvas Tote — Default')).toBeInTheDocument();
    expect(screen.getByText('Out of Stock')).toBeInTheDocument();
    expect(screen.getByText('Cotton Tee — Large')).toBeInTheDocument();
    expect(screen.getByText('Low Stock')).toBeInTheDocument();
    expect(screen.getByText('$1,250.75')).toBeInTheDocument();
    const recentSalesOrdersCard = screen
      .getByRole('heading', { name: 'Recent Sales Orders' })
      .closest('div')!.parentElement!.parentElement!;
    expect(
      within(recentSalesOrdersCard).getByRole('link', { name: 'SO-1001' }),
    ).toHaveAttribute('href', '/businessflow/sales-orders/so-1');

    expect(await screen.findByText('80%')).toBeInTheDocument();
    expect(screen.getByText('4 / 6')).toBeInTheDocument();
    expect(screen.getByText('Loading dock closed')).toBeInTheDocument();
    expect(screen.getByText(/Pinecrest Market · Unassigned/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'DEL-1001' })).toHaveAttribute(
      'href',
      '/routepulse/deliveries/del-1',
    );
    expect(screen.getByRole('link', { name: 'DEL-1003' })).toHaveAttribute(
      'href',
      '/routepulse/deliveries/del-3',
    );
    const recentDeliveriesCard = screen
      .getByRole('heading', { name: 'Recent Deliveries' })
      .closest('div')!.parentElement!.parentElement!;
    expect(
      within(recentDeliveriesCard).getByRole('link', { name: 'SO-1001' }),
    ).toHaveAttribute('href', '/businessflow/sales-orders/so-1');

    expect(await screen.findByText('sales_order.confirmed')).toBeInTheDocument();
    expect(screen.queryByText(/Phase 3/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Scheduled in Phase 3/i)).not.toBeInTheDocument();

    const bfCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('/businessflow/dashboard'),
    );
    const rpCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('/routepulse/dashboard'),
    );
    expect(bfCall).toBeDefined();
    expect(rpCall).toBeDefined();
    expect(getHeader(bfCall?.[1], 'X-Company-Id')).toBe('comp-a');
    expect(getHeader(rpCall?.[1], 'X-Company-Id')).toBe('comp-a');
  });

  it('fetches only BusinessFlow dashboard for Inventory Manager', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          success: true,
          data: makeMe([
            'reports.businessflow.view',
            'inventory.warehouse.view',
            'inventory.stock.view',
          ]),
        });
      }
      if (url.includes('/businessflow/dashboard')) {
        return jsonResponse(200, { success: true, data: BF_SUMMARY_A });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <DashboardPage />
      </AppProviders>,
    );

    expect(
      await screen.findByRole('heading', { name: 'BusinessFlow KPIs' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('$123,456,789,012.34')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'RoutePulse KPIs' })).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/businessflow/dashboard')),
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/routepulse/dashboard')),
    ).toHaveLength(0);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/audit-logs')),
    ).toHaveLength(0);
  });

  it('fetches only RoutePulse dashboard for Delivery Manager and renders em dash when completion rate is null', async () => {
    const rpNullRate: RoutePulseDashboardSummary = {
      ...RP_SUMMARY_A,
      completionRatePercent: null,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          success: true,
          data: makeMe(['routepulse.report.view', 'routepulse.delivery.view']),
        });
      }
      if (url.includes('/routepulse/dashboard')) {
        return jsonResponse(200, { success: true, data: rpNullRate });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <DashboardPage />
      </AppProviders>,
    );

    expect(
      await screen.findByRole('heading', { name: 'RoutePulse KPIs' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('—')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'BusinessFlow KPIs' })).not.toBeInTheDocument();
    // Without sales.order.view, SO number renders as plain text rather than a link.
    const recentDeliveriesCard = screen
      .getByRole('heading', { name: 'Recent Deliveries' })
      .closest('div')!.parentElement!.parentElement!;
    expect(within(recentDeliveriesCard).getByText('SO-1001')).toBeInTheDocument();
    expect(
      within(recentDeliveriesCard).queryByRole('link', { name: 'SO-1001' }),
    ).not.toBeInTheDocument();

    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/routepulse/dashboard')),
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/businessflow/dashboard')),
    ).toHaveLength(0);
  });

  it('skips both dashboard endpoints for Driver and renders Deliveries quick link', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          success: true,
          data: makeMe(['routepulse.delivery.view']),
        });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <DashboardPage />
      </AppProviders>,
    );

    expect(await screen.findByText('RoutePulse Delivery Ops')).toBeInTheDocument();
    expect(screen.getByText('BusinessFlow Operations')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deliveries' })).toHaveAttribute(
      'href',
      '/routepulse/deliveries',
    );
    expect(screen.queryByRole('link', { name: 'Fleet' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'BusinessFlow KPIs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'RoutePulse KPIs' })).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/dashboard')),
    ).toHaveLength(0);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/audit-logs')),
    ).toHaveLength(0);
  });

  it('renders ErrorState with working Retry and empty widget states', async () => {
    const user = userEvent.setup();
    let bfAttempts = 0;
    const emptyBf: BusinessFlowDashboardSummary = {
      ...BF_SUMMARY_A,
      lowStockCount: 0,
      lowStockItems: [],
      recentSalesOrders: [],
    };
    const emptyRp: RoutePulseDashboardSummary = {
      ...RP_SUMMARY_A,
      actionNeededDeliveries: [],
      recentDeliveries: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          success: true,
          data: makeMe(['reports.businessflow.view', 'routepulse.report.view']),
        });
      }
      if (url.includes('/businessflow/dashboard')) {
        bfAttempts += 1;
        if (bfAttempts === 1) {
          return jsonResponse(500, {
            success: false,
            error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' },
          });
        }
        return jsonResponse(200, { success: true, data: emptyBf });
      }
      if (url.includes('/routepulse/dashboard')) {
        return jsonResponse(200, { success: true, data: emptyRp });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <DashboardPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
    expect(await screen.findByText('No deliveries need action')).toBeInTheDocument();
    expect(screen.getByText('No recent deliveries')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Stock levels healthy')).toBeInTheDocument();
    expect(screen.getByText('No recent sales orders')).toBeInTheDocument();
    expect(bfAttempts).toBe(2);
  });

  it('switches companies via PATCH /companies/current and refetches KPIs with Company B X-Company-Id', async () => {
    const user = userEvent.setup();
    let currentCompany = 'comp-a';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          success: true,
          data: makeMe(['reports.businessflow.view', 'routepulse.report.view'], {
            activeCompanyId: currentCompany,
            includeCompanyB: true,
          }),
        });
      }
      if (url.endsWith('/companies/current') && method === 'PATCH') {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { companyId?: string };
        currentCompany = parsed.companyId ?? 'comp-a';
        return jsonResponse(200, {
          success: true,
          data: {
            activeCompany: {
              id: currentCompany,
              name: 'Beacon Logistics',
              slug: 'beacon-logistics',
              status: 'ACTIVE',
            },
            permissions: ['reports.businessflow.view', 'routepulse.report.view'],
          },
        });
      }
      if (url.includes('/businessflow/dashboard')) {
        const tenant = getHeader(init, 'X-Company-Id');
        return jsonResponse(200, {
          success: true,
          data: tenant === 'comp-b' ? BF_SUMMARY_B : BF_SUMMARY_A,
        });
      }
      if (url.includes('/routepulse/dashboard')) {
        const tenant = getHeader(init, 'X-Company-Id');
        return jsonResponse(200, {
          success: true,
          data: tenant === 'comp-b' ? RP_SUMMARY_B : RP_SUMMARY_A,
        });
      }
      return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders>
        <DashboardPage />
      </AppProviders>,
    );

    expect(await screen.findByText('$123,456,789,012.34')).toBeInTheDocument();
    expect(await screen.findByText('80%')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Beacon Logistics' }));

    await waitFor(() => {
      const switchCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url).endsWith('/companies/current') && (init?.method ?? 'GET') === 'PATCH',
      );
      expect(switchCall).toBeDefined();
      expect(JSON.parse(String(switchCall?.[1]?.body))).toEqual({ companyId: 'comp-b' });
    });

    expect(await screen.findByText('$9,800.00')).toBeInTheDocument();
    expect(await screen.findByText('100%')).toBeInTheDocument();
    expect(screen.queryByText('$123,456,789,012.34')).not.toBeInTheDocument();

    const bfCallsB = fetchMock.mock.calls.filter(
      ([url, init]) =>
        String(url).includes('/businessflow/dashboard') &&
        getHeader(init, 'X-Company-Id') === 'comp-b',
    );
    const rpCallsB = fetchMock.mock.calls.filter(
      ([url, init]) =>
        String(url).includes('/routepulse/dashboard') &&
        getHeader(init, 'X-Company-Id') === 'comp-b',
    );
    expect(bfCallsB.length).toBeGreaterThanOrEqual(1);
    expect(rpCallsB.length).toBeGreaterThanOrEqual(1);
  });
});
