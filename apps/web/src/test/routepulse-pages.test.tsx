import * as React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  DeliveryDetail,
  DeliveryStatus,
  DriverSummary,
  VehicleSummary,
} from '@workspace/shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearClientSession } from '../lib/api-client';
import { AppProviders } from '../providers/auth-provider';
import FleetPage from '../app/(app)/routepulse/fleet/page';
import DeliveryDetailPage from '../app/(app)/routepulse/deliveries/[id]/page';

let mockRouteId = 'del-1';
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: mockRouteId }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/routepulse/deliveries/del-1',
}));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const META = { page: 1, limit: 20, total: 1, totalPages: 1 };
const NOW_ISO = '2026-12-23T10:00:00.000Z';

const ALL_RP_PERMS = [
  'routepulse.driver.view',
  'routepulse.driver.manage',
  'routepulse.vehicle.view',
  'routepulse.vehicle.manage',
  'routepulse.delivery.view',
  'routepulse.delivery.create',
  'routepulse.delivery.assign',
  'routepulse.delivery.update_status',
  'routepulse.delivery.cancel',
];

function makeMe(permissions: string[]) {
  return {
    user: {
      id: 'user-1',
      name: 'Alice Dispatcher',
      email: 'dispatch@acme.local',
      status: 'ACTIVE',
      emailVerifiedAt: NOW_ISO,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    activeCompanyId: 'comp-a',
    memberships: [
      {
        membershipId: 'mem-1',
        companyId: 'comp-a',
        companyName: 'Acme Commerce',
        companySlug: 'acme-commerce',
        companyStatus: 'ACTIVE',
        membershipStatus: 'ACTIVE',
        roles: [{ id: 'role-owner', name: 'Owner', slug: 'owner' }],
      },
    ],
    permissions,
  };
}

const SAMPLE_DRIVER: DriverSummary = {
  id: 'drv-1',
  companyId: 'comp-a',
  userId: null,
  name: 'Alex Rivera',
  email: 'alex@acme.local',
  phone: '+1 555 0101',
  licenseNumber: 'DL-1001',
  status: 'ACTIVE',
  availabilityStatus: 'AVAILABLE',
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const SAMPLE_VEHICLE: VehicleSummary = {
  id: 'veh-1',
  companyId: 'comp-a',
  registrationNumber: 'VAN-042',
  vehicleType: 'Delivery Van',
  capacity: '1200 kg',
  status: 'ACTIVE',
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

function makeDelivery(status: DeliveryStatus, overrides?: Partial<DeliveryDetail>): DeliveryDetail {
  const isAssignedOrLater =
    status === 'ASSIGNED' || status === 'IN_TRANSIT' || status === 'DELIVERED' || status === 'FAILED';
  return {
    id: 'del-1',
    companyId: 'comp-a',
    salesOrderId: 'so-1',
    salesOrderNumber: 'SO-1001',
    customerId: 'cust-1',
    customerName: 'Retail Buyer',
    warehouseId: 'wh-1',
    warehouseName: 'Main Warehouse',
    deliveryNumber: 'DEL-1001',
    deliveryDate: '2026-12-23',
    status,
    deliveryAddressSnapshot: '123 Market St, Suite 4',
    recipientName: 'Jamie Lee',
    recipientPhone: '+1 555 0199',
    failureReason: status === 'FAILED' ? 'Recipient unavailable after two attempts' : null,
    notes: 'Leave at loading dock',
    currentDriverId: isAssignedOrLater ? SAMPLE_DRIVER.id : null,
    currentDriverName: isAssignedOrLater ? SAMPLE_DRIVER.name : null,
    currentVehicleId: isAssignedOrLater ? SAMPLE_VEHICLE.id : null,
    currentVehicleRegistrationNumber: isAssignedOrLater ? SAMPLE_VEHICLE.registrationNumber : null,
    itemCount: 1,
    totalQuantity: 4,
    createdBy: 'user-1',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    items: [
      {
        id: 'di-1',
        deliveryId: 'del-1',
        salesOrderItemId: 'soi-1',
        productVariantId: 'var-1',
        productNameSnapshot: 'Cotton Tee',
        variantNameSnapshot: 'Default',
        skuSnapshot: 'TEE-001',
        quantity: 4,
      },
    ],
    assignments: isAssignedOrLater
      ? [
          {
            id: 'asgn-1',
            deliveryId: 'del-1',
            driverId: SAMPLE_DRIVER.id,
            driverName: SAMPLE_DRIVER.name,
            vehicleId: SAMPLE_VEHICLE.id,
            vehicleRegistrationNumber: SAMPLE_VEHICLE.registrationNumber,
            assignedBy: 'user-1',
            assignedAt: NOW_ISO,
            startedAt: status === 'ASSIGNED' ? null : NOW_ISO,
            completedAt: status === 'DELIVERED' ? NOW_ISO : null,
            status:
              status === 'DELIVERED'
                ? 'COMPLETED'
                : status === 'IN_TRANSIT'
                  ? 'IN_TRANSIT'
                  : status === 'FAILED'
                    ? 'CANCELLED'
                    : 'ASSIGNED',
          },
        ]
      : [],
    proofOfDelivery:
      status === 'DELIVERED'
        ? {
            id: 'pod-1',
            deliveryId: 'del-1',
            deliveredAt: NOW_ISO,
            receivedBy: 'Jamie Lee',
            recipientSignatureFileId: null,
            recipientSignatureUrl: null,
            notes: 'Signed at dock',
            recordedBy: 'user-1',
            createdAt: NOW_ISO,
          }
        : null,
    attachments: [],
    ...overrides,
  };
}

function stubFleetFetch(permissions: string[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/auth/refresh')) {
      return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
    }
    if (url.endsWith('/auth/me')) {
      return jsonResponse(200, { success: true, data: makeMe(permissions) });
    }
    if (url.includes('/routepulse/drivers')) {
      return jsonResponse(200, { success: true, data: [SAMPLE_DRIVER], meta: META });
    }
    if (url.includes('/routepulse/vehicles')) {
      return jsonResponse(200, { success: true, data: [SAMPLE_VEHICLE], meta: META });
    }
    return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function stubDeliveryDetailFetch(permissions: string[], delivery: DeliveryDetail) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/auth/refresh')) {
      return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
    }
    if (url.endsWith('/auth/me')) {
      return jsonResponse(200, { success: true, data: makeMe(permissions) });
    }
    if (url.endsWith(`/routepulse/deliveries/${delivery.id}`)) {
      return jsonResponse(200, { success: true, data: delivery });
    }
    return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('RoutePulse UI Pages & RBAC Guards (RTL)', () => {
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
    mockRouteId = 'del-1';
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('defaults FleetPage to Vehicles tab when user has vehicle.view without driver.view', async () => {
    const fetchMock = stubFleetFetch(['routepulse.vehicle.view']);

    render(
      <AppProviders>
        <FleetPage />
      </AppProviders>,
    );

    const vehiclesTab = await screen.findByRole('tab', { name: 'Vehicles' });
    expect(vehiclesTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: 'Drivers' })).not.toBeInTheDocument();
    expect(await screen.findByText('VAN-042')).toBeInTheDocument();

    const driverCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/routepulse/drivers'),
    );
    expect(driverCalls).toHaveLength(0);
  });

  it('renders create, edit, and deactivate actions on FleetPage only when manage permissions are present', async () => {
    const user = userEvent.setup();

    // 1. View-only user sees neither create nor row edit/deactivate controls
    stubFleetFetch(['routepulse.driver.view', 'routepulse.vehicle.view']);
    const viewOnlyRender = render(
      <AppProviders>
        <FleetPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ New Driver' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ New Vehicle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Vehicles' }));
    expect(await screen.findByText('VAN-042')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
    viewOnlyRender.unmount();

    // 2. Driver manager (without vehicle.manage) sees manage buttons only on Drivers tab
    stubFleetFetch([
      'routepulse.driver.view',
      'routepulse.driver.manage',
      'routepulse.vehicle.view',
    ]);
    const driverMgrRender = render(
      <AppProviders>
        <FleetPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ New Driver' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ New Vehicle' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Vehicles' }));
    expect(await screen.findByText('VAN-042')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
    driverMgrRender.unmount();

    // 3. Vehicle manager (with vehicle.view + vehicle.manage) sees vehicle manage buttons
    stubFleetFetch(['routepulse.vehicle.view', 'routepulse.vehicle.manage']);
    render(
      <AppProviders>
        <FleetPage />
      </AppProviders>,
    );

    expect(await screen.findByText('VAN-042')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ New Vehicle' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ New Driver' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
  });

  it('shows Assign and Cancel for PENDING deliveries and hides them without permissions', async () => {
    stubDeliveryDetailFetch(ALL_RP_PERMS, makeDelivery('PENDING'));
    const fullRender = render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Delivery' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete + POD' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record Failure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule / Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to Warehouse' })).not.toBeInTheDocument();
    fullRender.unmount();

    stubDeliveryDetailFetch(
      ['routepulse.delivery.view', 'routepulse.delivery.update_status'],
      makeDelivery('PENDING'),
    );
    render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('shows Start Delivery, Reassign, and Cancel for ASSIGNED deliveries gated by each permission', async () => {
    stubDeliveryDetailFetch(ALL_RP_PERMS, makeDelivery('ASSIGNED'));
    const fullRender = render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Delivery' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reassign' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete + POD' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record Failure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to Warehouse' })).not.toBeInTheDocument();
    fullRender.unmount();

    stubDeliveryDetailFetch(
      ['routepulse.delivery.view', 'routepulse.delivery.update_status'],
      makeDelivery('ASSIGNED'),
    );
    render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Delivery' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('shows Complete + POD and Record Failure for IN_TRANSIT deliveries only with update_status permission', async () => {
    stubDeliveryDetailFetch(ALL_RP_PERMS, makeDelivery('IN_TRANSIT'));
    const fullRender = render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete + POD' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record Failure' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Delivery' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to Warehouse' })).not.toBeInTheDocument();
    fullRender.unmount();

    stubDeliveryDetailFetch(
      ['routepulse.delivery.view', 'routepulse.delivery.assign', 'routepulse.delivery.cancel'],
      makeDelivery('IN_TRANSIT'),
    );
    render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete + POD' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record Failure' })).not.toBeInTheDocument();
  });

  it('shows Reschedule / Reassign and Return to Warehouse for FAILED deliveries only with assign permission', async () => {
    stubDeliveryDetailFetch(ALL_RP_PERMS, makeDelivery('FAILED'));
    const fullRender = render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.getByText('Recipient unavailable after two attempts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reschedule / Reassign' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to Warehouse' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Delivery' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete + POD' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record Failure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    fullRender.unmount();

    stubDeliveryDetailFetch(
      ['routepulse.delivery.view', 'routepulse.delivery.update_status'],
      makeDelivery('FAILED'),
    );
    render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule / Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to Warehouse' })).not.toBeInTheDocument();
  });

  it('hides all lifecycle action buttons on DELIVERED deliveries', async () => {
    stubDeliveryDetailFetch(ALL_RP_PERMS, makeDelivery('DELIVERED'));

    render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    expect(screen.getByText('Signed at dock')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Delivery' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete + POD' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record Failure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule / Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to Warehouse' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('skips fetching /businessflow/warehouses in ReturnDeliveryDialog without inventory.warehouse.view and keeps SO warehouse default', async () => {
    const user = userEvent.setup();
    const fetchMock = stubDeliveryDetailFetch(
      ['routepulse.delivery.view', 'routepulse.delivery.assign'],
      makeDelivery('FAILED'),
    );

    render(
      <AppProviders>
        <DeliveryDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Delivery DEL-1001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Return to Warehouse' }));

    expect(
      await screen.findByRole('heading', { name: 'Return to Warehouse — DEL-1001' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /return warehouse/i })).toHaveTextContent(
      'Main Warehouse — SO Warehouse',
    );
    expect(
      screen.getByRole('option', { name: 'Main Warehouse — SO Warehouse', hidden: true }),
    ).toHaveAttribute('value', 'wh-1');

    const warehouseCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/businessflow/warehouses'),
    );
    expect(warehouseCalls).toHaveLength(0);
    expect(screen.queryByText(/Could not load additional warehouses/i)).not.toBeInTheDocument();
  });
});
