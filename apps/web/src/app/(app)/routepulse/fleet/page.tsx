'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DriverAvailabilityStatus,
  DriverStatus,
  DriverSummary,
  VehicleStatus,
  VehicleSummary,
} from '@workspace/shared';
import {
  Badge,
  Button,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  FilterPanel,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@workspace/ui';
import {
  deactivateDriver,
  deactivateVehicle,
  listDrivers,
  listVehicles,
} from '../../../../lib/routepulse-api';
import { DriverDialog } from '../../../../modules/routepulse/fleet/driver-dialog';
import { VehicleDialog } from '../../../../modules/routepulse/fleet/vehicle-dialog';
import { useAuth } from '../../../../providers/auth-provider';

type FleetTab = 'drivers' | 'vehicles';

function renderAvailabilityBadge(availability: DriverAvailabilityStatus) {
  switch (availability) {
    case 'AVAILABLE':
      return <Badge variant="success">Available</Badge>;
    case 'ON_DELIVERY':
      return <Badge variant="info">On Delivery</Badge>;
    case 'UNAVAILABLE':
      return <Badge variant="neutral">Unavailable</Badge>;
  }
}

function renderVehicleStatusBadge(status: VehicleStatus) {
  if (status === 'MAINTENANCE') {
    return <Badge variant="warning">Maintenance</Badge>;
  }
  return <StatusBadge status={status} />;
}

export default function FleetPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const canViewDrivers = permissions.includes('routepulse.driver.view');
  const canViewVehicles = permissions.includes('routepulse.vehicle.view');
  const canManageDrivers = permissions.includes('routepulse.driver.manage');
  const canManageVehicles = permissions.includes('routepulse.vehicle.manage');

  const [activeTab, setActiveTab] = React.useState<FleetTab>(
    canViewDrivers ? 'drivers' : 'vehicles',
  );
  const userPickedTabRef = React.useRef(false);

  React.useEffect(() => {
    if (userPickedTabRef.current) {
      return;
    }
    if (canViewDrivers && activeTab !== 'drivers') {
      setActiveTab('drivers');
    } else if (!canViewDrivers && canViewVehicles && activeTab !== 'vehicles') {
      setActiveTab('vehicles');
    }
  }, [canViewDrivers, canViewVehicles, activeTab]);

  // Drivers filters & pagination
  const [driverSearch, setDriverSearch] = React.useState('');
  const [driverStatus, setDriverStatus] = React.useState<'ALL' | DriverStatus>('ALL');
  const [driverAvailability, setDriverAvailability] = React.useState<
    'ALL' | DriverAvailabilityStatus
  >('ALL');
  const [driverPage, setDriverPage] = React.useState(1);

  // Vehicles filters & pagination
  const [vehicleSearch, setVehicleSearch] = React.useState('');
  const [vehicleStatus, setVehicleStatus] = React.useState<'ALL' | VehicleStatus>('ALL');
  const [vehiclePage, setVehiclePage] = React.useState(1);

  // Dialog states
  const [driverDialogOpen, setDriverDialogOpen] = React.useState(false);
  const [editingDriver, setEditingDriver] = React.useState<DriverSummary | null>(null);
  const [deactivatingDriver, setDeactivatingDriver] = React.useState<DriverSummary | null>(null);

  const [vehicleDialogOpen, setVehicleDialogOpen] = React.useState(false);
  const [editingVehicle, setEditingVehicle] = React.useState<VehicleSummary | null>(null);
  const [deactivatingVehicle, setDeactivatingVehicle] = React.useState<VehicleSummary | null>(null);

  const driversQuery = useQuery({
    queryKey: [
      'rp-drivers',
      activeCompanyId,
      driverPage,
      driverSearch,
      driverStatus,
      driverAvailability,
    ],
    enabled: Boolean(activeCompanyId && canViewDrivers && activeTab === 'drivers'),
    queryFn: () =>
      listDrivers({
        page: driverPage,
        limit: 20,
        search: driverSearch.trim() || undefined,
        status: driverStatus === 'ALL' ? undefined : driverStatus,
        availabilityStatus: driverAvailability === 'ALL' ? undefined : driverAvailability,
      }),
  });

  const vehiclesQuery = useQuery({
    queryKey: ['rp-vehicles', activeCompanyId, vehiclePage, vehicleSearch, vehicleStatus],
    enabled: Boolean(activeCompanyId && canViewVehicles && activeTab === 'vehicles'),
    queryFn: () =>
      listVehicles({
        page: vehiclePage,
        limit: 20,
        search: vehicleSearch.trim() || undefined,
        status: vehicleStatus === 'ALL' ? undefined : vehicleStatus,
      }),
  });

  const deactivateDriverMutation = useMutation({
    mutationFn: (id: string) => deactivateDriver(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rp-drivers'] });
      toast({ title: 'Driver deactivated', variant: 'success' });
      setDeactivatingDriver(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to deactivate driver',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const deactivateVehicleMutation = useMutation({
    mutationFn: (id: string) => deactivateVehicle(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rp-vehicles'] });
      toast({ title: 'Vehicle deactivated', variant: 'success' });
      setDeactivatingVehicle(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to deactivate vehicle',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const driverColumns: DataTableColumn<DriverSummary>[] = [
    {
      key: 'name',
      header: 'Driver',
      render: (row) => <p className="font-medium text-text-primary">{row.name}</p>,
    },
    {
      key: 'licenseNumber',
      header: 'License',
      render: (row) => (
        <span className="font-mono text-xs text-text-secondary">{row.licenseNumber ?? '—'}</span>
      ),
    },
    {
      key: 'contact',
      header: 'Phone / Email',
      render: (row) =>
        row.phone || row.email ? (
          <div className="space-y-0.5 text-sm">
            {row.phone ? <p className="text-text-primary">{row.phone}</p> : null}
            {row.email ? <p className="text-xs text-text-secondary">{row.email}</p> : null}
          </div>
        ) : (
          <span className="text-text-secondary">—</span>
        ),
    },
    {
      key: 'availability',
      header: 'Availability',
      render: (row) => renderAvailabilityBadge(row.availabilityStatus),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2">
          <PermissionGuard userPermissions={permissions} required="routepulse.driver.manage">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingDriver(row);
                setDriverDialogOpen(true);
              }}
            >
              Edit
            </Button>
          </PermissionGuard>
          {row.status === 'ACTIVE' ? (
            <PermissionGuard userPermissions={permissions} required="routepulse.driver.manage">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeactivatingDriver(row)}
              >
                Deactivate
              </Button>
            </PermissionGuard>
          ) : null}
        </div>
      ),
    },
  ];

  const vehicleColumns: DataTableColumn<VehicleSummary>[] = [
    {
      key: 'registrationNumber',
      header: 'Registration',
      render: (row) => (
        <span className="font-mono font-medium text-text-primary">{row.registrationNumber}</span>
      ),
    },
    {
      key: 'vehicleType',
      header: 'Type',
      render: (row) => row.vehicleType,
    },
    {
      key: 'capacity',
      header: 'Capacity',
      render: (row) => <span className="text-text-secondary">{row.capacity ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => renderVehicleStatusBadge(row.status),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2">
          <PermissionGuard userPermissions={permissions} required="routepulse.vehicle.manage">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingVehicle(row);
                setVehicleDialogOpen(true);
              }}
            >
              Edit
            </Button>
          </PermissionGuard>
          {row.status !== 'INACTIVE' ? (
            <PermissionGuard userPermissions={permissions} required="routepulse.vehicle.manage">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeactivatingVehicle(row)}
              >
                Deactivate
              </Button>
            </PermissionGuard>
          ) : null}
        </div>
      ),
    },
  ];

  const hasAnyFleetViewPermission = canViewDrivers || canViewVehicles;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Drivers & Vehicles"
        description="Manage drivers, licenses, availability, and fleet vehicles used for delivery assignments."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PermissionGuard userPermissions={permissions} required="routepulse.vehicle.manage">
              <Button
                type="button"
                variant={activeTab === 'vehicles' ? 'primary' : 'outline'}
                onClick={() => {
                  setEditingVehicle(null);
                  setVehicleDialogOpen(true);
                }}
              >
                + New Vehicle
              </Button>
            </PermissionGuard>
            <PermissionGuard userPermissions={permissions} required="routepulse.driver.manage">
              <Button
                type="button"
                variant={activeTab === 'drivers' ? 'primary' : 'outline'}
                onClick={() => {
                  setEditingDriver(null);
                  setDriverDialogOpen(true);
                }}
              >
                + New Driver
              </Button>
            </PermissionGuard>
          </div>
        }
      />

      {!hasAnyFleetViewPermission ? (
        <EmptyState
          title="No fleet access"
          description="You do not have permission to view drivers or vehicles in this company."
        />
      ) : (
        <>
          <div role="tablist" aria-label="Fleet sections" className="flex gap-2 border-b border-border">
            {canViewDrivers ? (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'drivers'}
                onClick={() => {
                  userPickedTabRef.current = true;
                  setActiveTab('drivers');
                }}
                className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                  activeTab === 'drivers'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary'
                }`}
              >
                Drivers
              </button>
            ) : null}
            {canViewVehicles ? (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'vehicles'}
                onClick={() => {
                  userPickedTabRef.current = true;
                  setActiveTab('vehicles');
                }}
                className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                  activeTab === 'vehicles'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary'
                }`}
              >
                Vehicles
              </button>
            ) : null}
          </div>

          {activeTab === 'drivers' && canViewDrivers ? (
            <div className="space-y-4">
              <FilterPanel>
                <SearchInput
                  value={driverSearch}
                  onChange={(val) => {
                    setDriverSearch(val);
                    setDriverPage(1);
                  }}
                  placeholder="Search driver name, license, or contact..."
                  className="w-full sm:w-80"
                />
                <SelectInput
                  aria-label="Filter drivers by status"
                  value={driverStatus}
                  onValueChange={(val) => {
                    setDriverStatus(val as 'ALL' | DriverStatus);
                    setDriverPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: 'All statuses' },
                    { value: 'ACTIVE', label: 'Active' },
                    { value: 'INACTIVE', label: 'Inactive' },
                  ]}
                  className="w-full sm:w-44"
                />
                <SelectInput
                  aria-label="Filter drivers by availability"
                  value={driverAvailability}
                  onValueChange={(val) => {
                    setDriverAvailability(val as 'ALL' | DriverAvailabilityStatus);
                    setDriverPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: 'All availability' },
                    { value: 'AVAILABLE', label: 'Available' },
                    { value: 'ON_DELIVERY', label: 'On Delivery' },
                    { value: 'UNAVAILABLE', label: 'Unavailable' },
                  ]}
                  className="w-full sm:w-48"
                />
              </FilterPanel>

              <DataTable
                columns={driverColumns}
                data={driversQuery.data?.data ?? []}
                rowKey={(row) => row.id}
                isLoading={driversQuery.isLoading || !activeCompanyId}
                error={
                  driversQuery.isError
                    ? driversQuery.error instanceof Error
                      ? driversQuery.error.message
                      : 'Failed to load drivers.'
                    : null
                }
                onRetry={() => void driversQuery.refetch()}
                emptyState={
                  <EmptyState
                    title="No drivers found"
                    description="Add drivers to start assigning deliveries in RoutePulse."
                    action={
                      canManageDrivers ? (
                        <Button
                          type="button"
                          onClick={() => {
                            setEditingDriver(null);
                            setDriverDialogOpen(true);
                          }}
                        >
                          + New Driver
                        </Button>
                      ) : undefined
                    }
                  />
                }
              />

              {driversQuery.data?.meta ? (
                <Pagination
                  page={driversQuery.data.meta.page}
                  totalPages={driversQuery.data.meta.totalPages}
                  total={driversQuery.data.meta.total}
                  limit={driversQuery.data.meta.limit}
                  onPageChange={setDriverPage}
                />
              ) : null}
            </div>
          ) : null}

          {activeTab === 'vehicles' && canViewVehicles ? (
            <div className="space-y-4">
              <FilterPanel>
                <SearchInput
                  value={vehicleSearch}
                  onChange={(val) => {
                    setVehicleSearch(val);
                    setVehiclePage(1);
                  }}
                  placeholder="Search registration number or type..."
                  className="w-full sm:w-80"
                />
                <SelectInput
                  aria-label="Filter vehicles by status"
                  value={vehicleStatus}
                  onValueChange={(val) => {
                    setVehicleStatus(val as 'ALL' | VehicleStatus);
                    setVehiclePage(1);
                  }}
                  options={[
                    { value: 'ALL', label: 'All statuses' },
                    { value: 'ACTIVE', label: 'Active' },
                    { value: 'MAINTENANCE', label: 'Maintenance' },
                    { value: 'INACTIVE', label: 'Inactive' },
                  ]}
                  className="w-full sm:w-48"
                />
              </FilterPanel>

              <DataTable
                columns={vehicleColumns}
                data={vehiclesQuery.data?.data ?? []}
                rowKey={(row) => row.id}
                isLoading={vehiclesQuery.isLoading || !activeCompanyId}
                error={
                  vehiclesQuery.isError
                    ? vehiclesQuery.error instanceof Error
                      ? vehiclesQuery.error.message
                      : 'Failed to load vehicles.'
                    : null
                }
                onRetry={() => void vehiclesQuery.refetch()}
                emptyState={
                  <EmptyState
                    title="No vehicles found"
                    description="Register vehicles to make them available for delivery assignments."
                    action={
                      canManageVehicles ? (
                        <Button
                          type="button"
                          onClick={() => {
                            setEditingVehicle(null);
                            setVehicleDialogOpen(true);
                          }}
                        >
                          + New Vehicle
                        </Button>
                      ) : undefined
                    }
                  />
                }
              />

              {vehiclesQuery.data?.meta ? (
                <Pagination
                  page={vehiclesQuery.data.meta.page}
                  totalPages={vehiclesQuery.data.meta.totalPages}
                  total={vehiclesQuery.data.meta.total}
                  limit={vehiclesQuery.data.meta.limit}
                  onPageChange={setVehiclePage}
                />
              ) : null}
            </div>
          ) : null}
        </>
      )}

      <DriverDialog
        open={driverDialogOpen}
        onOpenChange={setDriverDialogOpen}
        driver={editingDriver}
      />

      <VehicleDialog
        open={vehicleDialogOpen}
        onOpenChange={setVehicleDialogOpen}
        vehicle={editingVehicle}
      />

      <ConfirmationDialog
        open={Boolean(deactivatingDriver)}
        onOpenChange={(open) => {
          if (!open) setDeactivatingDriver(null);
        }}
        title="Deactivate driver?"
        description={`"${deactivatingDriver?.name ?? ''}" will be marked INACTIVE and will no longer be eligible for new delivery assignments. Active deliveries must be reassigned or completed first.`}
        confirmLabel="Deactivate driver"
        variant="danger"
        isLoading={deactivateDriverMutation.isPending}
        onConfirm={() => {
          if (deactivatingDriver) {
            deactivateDriverMutation.mutate(deactivatingDriver.id);
          }
        }}
      />

      <ConfirmationDialog
        open={Boolean(deactivatingVehicle)}
        onOpenChange={(open) => {
          if (!open) setDeactivatingVehicle(null);
        }}
        title="Deactivate vehicle?"
        description={`"${deactivatingVehicle?.registrationNumber ?? ''}" will be marked INACTIVE and will no longer be eligible for new delivery assignments. Active deliveries must be reassigned or completed first.`}
        confirmLabel="Deactivate vehicle"
        variant="danger"
        isLoading={deactivateVehicleMutation.isPending}
        onConfirm={() => {
          if (deactivatingVehicle) {
            deactivateVehicleMutation.mutate(deactivatingVehicle.id);
          }
        }}
      />
    </div>
  );
}
