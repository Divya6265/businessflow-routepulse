import * as React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '@workspace/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, clearClientSession, setAccessToken, setActiveCompanyId } from '../lib/api-client';
import { CORE_NAV_GROUPS, getBreadcrumbsForPath } from '../modules/core/navigation';
import { AppProviders } from '../providers/auth-provider';
import AuditLogsPage from '../app/(app)/audit-logs/page';
import SettingsProfilePage from '../app/(app)/settings/profile/page';
import TeamPage from '../app/(app)/team/page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/dashboard',
}));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const OWNER_ME = {
  user: {
    id: 'user-owner',
    name: 'Alice Owner',
    email: 'owner@acme.local',
    status: 'ACTIVE',
    emailVerifiedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  activeCompanyId: 'comp-a',
  memberships: [
    {
      membershipId: 'mem-owner',
      companyId: 'comp-a',
      companyName: 'Acme Commerce',
      companySlug: 'acme-commerce',
      companyStatus: 'ACTIVE',
      membershipStatus: 'ACTIVE',
      roles: [{ id: 'role-owner', name: 'Owner', slug: 'owner' }],
    },
  ],
  permissions: [
    'settings.company.view',
    'settings.company.update',
    'users.membership.view',
    'users.membership.manage',
    'roles.role.view',
    'audit.log.view',
  ],
};

describe('Core App Shell & Platform Management Pages', () => {
  beforeEach(() => {
    clearClientSession();
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('filters Sidebar navigation by RBAC permissions (Driver, Sales Staff, Owner), toggles BusinessFlow group, and builds detail breadcrumbs', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Sidebar
        groups={CORE_NAV_GROUPS}
        currentPath="/dashboard"
        userPermissions={['routepulse.delivery.view', 'routepulse.delivery.update_status']}
      />,
    );

    expect(screen.getAllByText('Dashboard').length).toBeGreaterThan(0);
    expect(screen.queryByText('Team & Roles')).not.toBeInTheDocument();
    expect(screen.queryByText('Audit Logs')).not.toBeInTheDocument();
    expect(screen.queryByText('Products & Variants')).not.toBeInTheDocument();
    expect(screen.queryByText('Sales Orders')).not.toBeInTheDocument();
    expect(screen.queryByText('Purchase Orders')).not.toBeInTheDocument();
    expect(screen.queryByText('Warehouses & Inventory')).not.toBeInTheDocument();
    expect(screen.queryByText('Phase 3')).not.toBeInTheDocument();
    expect(screen.getAllByText('Deliveries').length).toBeGreaterThan(0);
    expect(screen.queryByText('Drivers & Vehicles')).not.toBeInTheDocument();
    expect(screen.queryByText('Overview & P&L')).not.toBeInTheDocument();
    expect(screen.queryByText('Invoices')).not.toBeInTheDocument();
    expect(screen.queryByText('Expenses')).not.toBeInTheDocument();

    // Sales Staff sees permitted BusinessFlow links, not Suppliers, Purchase Orders, RoutePulse, or Finance
    rerender(
      <Sidebar
        groups={CORE_NAV_GROUPS}
        currentPath="/businessflow/sales-orders"
        userPermissions={[
          'products.product.view',
          'inventory.warehouse.view',
          'customers.customer.view',
          'sales.order.view',
        ]}
      />,
    );

    expect(screen.getAllByText('Products & Variants').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Warehouses & Inventory').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Customers').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sales Orders').length).toBeGreaterThan(0);
    expect(screen.queryByText('Suppliers')).not.toBeInTheDocument();
    expect(screen.queryByText('Purchase Orders')).not.toBeInTheDocument();
    expect(screen.queryByText('Deliveries')).not.toBeInTheDocument();
    expect(screen.queryByText('Drivers & Vehicles')).not.toBeInTheDocument();
    expect(screen.queryByText('Overview & P&L')).not.toBeInTheDocument();
    expect(screen.queryByText('Invoices')).not.toBeInTheDocument();
    expect(screen.queryByText('Expenses')).not.toBeInTheDocument();

    // Collapsible BusinessFlow section toggles aria-expanded
    const bfToggle = screen.getAllByRole('button', { name: /BusinessFlow/i })[0]!;
    expect(bfToggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(bfToggle);
    expect(bfToggle).toHaveAttribute('aria-expanded', 'false');

    // Breadcrumbs for BusinessFlow and RoutePulse routes
    expect(getBreadcrumbsForPath('/businessflow/sales-orders/123')).toEqual([
      { label: 'BusinessFlow', href: '/businessflow/products' },
      { label: 'Sales Orders', href: '/businessflow/sales-orders' },
      { label: 'Sales Order Details' },
    ]);
    expect(getBreadcrumbsForPath('/routepulse/fleet')).toEqual([
      { label: 'RoutePulse', href: '/routepulse/deliveries' },
      { label: 'Drivers & Vehicles' },
    ]);
    expect(getBreadcrumbsForPath('/routepulse/deliveries')).toEqual([
      { label: 'RoutePulse', href: '/routepulse/deliveries' },
      { label: 'Deliveries' },
    ]);
    expect(getBreadcrumbsForPath('/routepulse/deliveries/del-123')).toEqual([
      { label: 'RoutePulse', href: '/routepulse/deliveries' },
      { label: 'Deliveries', href: '/routepulse/deliveries' },
      { label: 'Delivery Details' },
    ]);
    expect(getBreadcrumbsForPath('/finance')).toEqual([
      { label: 'Finance', href: '/finance' },
      { label: 'Overview & P&L' },
    ]);
    expect(getBreadcrumbsForPath('/finance/invoices')).toEqual([
      { label: 'Finance', href: '/finance' },
      { label: 'Invoices' },
    ]);
    expect(getBreadcrumbsForPath('/finance/invoices/inv-123')).toEqual([
      { label: 'Finance', href: '/finance' },
      { label: 'Invoices', href: '/finance/invoices' },
      { label: 'Invoice Details' },
    ]);
    expect(getBreadcrumbsForPath('/finance/expenses')).toEqual([
      { label: 'Finance', href: '/finance' },
      { label: 'Expenses' },
    ]);

    // Accountant / Manager sees all three Finance links and collapsible Finance toggle
    rerender(
      <Sidebar
        groups={CORE_NAV_GROUPS}
        currentPath="/finance"
        userPermissions={['finance.report.view', 'finance.invoice.view', 'finance.expense.view']}
      />,
    );

    expect(screen.getAllByText('Overview & P&L').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Invoices').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Expenses').length).toBeGreaterThan(0);
    const finToggle = screen.getAllByRole('button', { name: /Finance/i })[0]!;
    expect(finToggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(finToggle);
    expect(finToggle).toHaveAttribute('aria-expanded', 'false');

    // RoutePulse manager sees both enabled RoutePulse links and collapsible RoutePulse toggle
    rerender(
      <Sidebar
        groups={CORE_NAV_GROUPS}
        currentPath="/routepulse/deliveries"
        userPermissions={['routepulse.vehicle.view', 'routepulse.delivery.view']}
      />,
    );

    expect(screen.getAllByText('Drivers & Vehicles').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Deliveries').length).toBeGreaterThan(0);
    expect(screen.queryByText('Phase 3')).not.toBeInTheDocument();
    const rpToggle = screen.getAllByRole('button', { name: /RoutePulse/i })[0]!;
    expect(rpToggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(rpToggle);
    expect(rpToggle).toHaveAttribute('aria-expanded', 'false');

    rerender(
      <Sidebar
        groups={CORE_NAV_GROUPS}
        currentPath="/team"
        userPermissions={OWNER_ME.permissions}
      />,
    );

    expect(screen.getAllByText('Team & Roles').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Audit Logs').length).toBeGreaterThan(0);
  });

  it('emits Idempotency-Key header when supplied to apiRequest', async () => {
    setAccessToken('tok-test');
    setActiveCompanyId('comp-a');

    const fetchSpy = vi.fn(async () =>
      jsonResponse(200, { success: true, data: { id: '123', status: 'CONFIRMED' } }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    await apiRequest('/businessflow/sales-orders/123/confirm', {
      method: 'POST',
      idempotencyKey: 'idem-key-1',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('idem-key-1');
    expect(headers['X-Company-Id']).toBe('comp-a');
    expect(headers.Authorization).toBe('Bearer tok-test');
  });

  it('renders TeamPage, invites member, confirms revocation, and surfaces last-Owner 409 error', async () => {
    const inviteBodies: unknown[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, {
            success: true,
            data: { accessToken: 'tok-owner', expiresIn: 900 },
          });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { success: true, data: OWNER_ME });
        }
        if (url.includes('/memberships/invitations') && method === 'POST') {
          inviteBodies.push(JSON.parse(String(init?.body)));
          return jsonResponse(201, {
            success: true,
            data: {
              id: 'inv-1',
              companyId: 'comp-a',
              email: 'newbie@acme.local',
              roleId: '00000000-0000-4000-8000-000000000002',
              roleName: 'Manager',
              roleSlug: 'manager',
              status: 'PENDING',
              expiresAt: new Date(Date.now() + 86400_000).toISOString(),
              acceptedAt: null,
              createdAt: new Date().toISOString(),
            },
          });
        }
        if (url.includes('/memberships/invitations') && method === 'GET') {
          return jsonResponse(200, { success: true, data: [] });
        }
        if (url.includes('/memberships/mem-owner') && method === 'PATCH') {
          return jsonResponse(409, {
            success: false,
            error: {
              code: 'INVALID_STATUS_TRANSITION',
              message: 'Cannot demote or deactivate the last active Owner.',
              details: [],
            },
          });
        }
        if (url.includes('/memberships/mem-owner') && method === 'DELETE') {
          return jsonResponse(409, {
            success: false,
            error: {
              code: 'INVALID_STATUS_TRANSITION',
              message: 'Cannot remove the last active Owner.',
              details: [],
            },
          });
        }
        if (url.includes('/memberships')) {
          return jsonResponse(200, {
            success: true,
            data: [
              {
                id: 'mem-owner',
                companyId: 'comp-a',
                userId: 'user-owner',
                userName: 'Alice Owner',
                userEmail: 'owner@acme.local',
                status: 'ACTIVE',
                roles: [
                  {
                    id: '00000000-0000-4000-8000-000000000001',
                    name: 'Owner',
                    slug: 'owner',
                    isSystem: true,
                  },
                ],
                joinedAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          });
        }
        if (url.includes('/roles')) {
          return jsonResponse(200, {
            success: true,
            data: [
              {
                id: '00000000-0000-4000-8000-000000000001',
                companyId: null,
                name: 'Owner',
                slug: 'owner',
                description: null,
                isSystem: true,
                permissions: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              {
                id: '00000000-0000-4000-8000-000000000002',
                companyId: null,
                name: 'Manager',
                slug: 'manager',
                description: null,
                isSystem: true,
                permissions: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          });
        }
        return jsonResponse(200, { success: true, data: {} });
      }),
    );

    render(
      <AppProviders>
        <TeamPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Alice Owner')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Invite member' }));
    await user.type(screen.getByLabelText(/Email address/i), 'newbie@acme.local');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));

    await waitFor(() => expect(inviteBodies).toHaveLength(1));
    expect(inviteBodies[0]).toMatchObject({
      email: 'newbie@acme.local',
      roleId: '00000000-0000-4000-8000-000000000002',
    });

    // Test EditMembershipDialog last-Owner error alert
    await user.click(screen.getByRole('button', { name: 'Edit role' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText(/Cannot demote or deactivate the last active Owner/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Test ConfirmationDialog before revoking membership
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(screen.getByText(/Revoke company membership/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Revoke membership' }));
    await waitFor(() =>
      expect(screen.queryByText(/Revoke company membership/i)).not.toBeInTheDocument(),
    );
  });

  it('renders AuditLogsPage data, empty state, and error retry UI', async () => {
    let mode: 'data' | 'empty' | 'error' = 'data';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, {
            success: true,
            data: { accessToken: 'tok-owner', expiresIn: 900 },
          });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { success: true, data: OWNER_ME });
        }
        if (url.includes('/audit-logs')) {
          if (mode === 'error') {
            return jsonResponse(500, {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Database unavailable', details: [] },
            });
          }
          if (mode === 'empty') {
            return jsonResponse(200, {
              success: true,
              data: [],
              meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
            });
          }
          return jsonResponse(200, {
            success: true,
            data: [
              {
                id: 'log-1',
                companyId: 'comp-a',
                userId: 'user-owner',
                userName: 'Alice Owner',
                userEmail: 'owner@acme.local',
                action: 'company.created',
                entityType: 'company',
                entityId: 'comp-a',
                oldValues: null,
                newValues: null,
                ipAddress: '127.0.0.1',
                createdAt: new Date().toISOString(),
              },
            ],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          });
        }
        return jsonResponse(200, { success: true, data: {} });
      }),
    );

    const { unmount } = render(
      <AppProviders>
        <AuditLogsPage />
      </AppProviders>,
    );

    expect(await screen.findByText('company.created')).toBeInTheDocument();
    unmount();

    mode = 'empty';
    const emptyRender = render(
      <AppProviders>
        <AuditLogsPage />
      </AppProviders>,
    );
    expect(await screen.findByText('No audit logs found')).toBeInTheDocument();
    emptyRender.unmount();

    mode = 'error';
    render(
      <AppProviders>
        <AuditLogsPage />
      </AppProviders>,
    );
    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
    mode = 'data';
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('company.created')).toBeInTheDocument();
  });

  it('toggles html.dark theme on SettingsProfilePage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, {
            success: true,
            data: { accessToken: 'tok-owner', expiresIn: 900 },
          });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { success: true, data: OWNER_ME });
        }
        if (url.endsWith('/users/me/sessions')) {
          return jsonResponse(200, { success: true, data: [] });
        }
        return jsonResponse(200, { success: true, data: {} });
      }),
    );

    render(
      <AppProviders>
        <SettingsProfilePage />
      </AppProviders>,
    );

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));

    await user.click(screen.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(false));
  });
});
