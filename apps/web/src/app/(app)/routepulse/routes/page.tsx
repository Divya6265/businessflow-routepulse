'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RouteStatus, RouteSummary } from '@workspace/shared';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FilterPanel,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  Textarea,
  type DataTableColumn,
} from '@workspace/ui';
import { createRoute, listDrivers, listRoutes, listVehicles } from '../../../../lib/routepulse-api';
import { useAuth } from '../../../../providers/auth-provider';

const ROUTE_STATUS_OPTIONS: Array<{ value: 'ALL' | RouteStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PLANNED', label: 'Planned' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function RoutesListContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const canCreate = permissions.includes('routepulse.route.create');
  const canViewDrivers = permissions.includes('routepulse.driver.view');
  const canViewVehicles = permissions.includes('routepulse.vehicle.view');

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | RouteStatus>('ALL');
  const [page, setPage] = React.useState(1);
  const [createOpen, setCreateOpen] = React.useState(false);

  const [name, setName] = React.useState('');
  const [routeDate, setRouteDate] = React.useState(todayIsoDate());
  const [driverId, setDriverId] = React.useState('');
  const [vehicleId, setVehicleId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const idempotencyKeyRef = React.useRef<string>('');

  const routesQuery = useQuery({
    queryKey: ['rp-routes', activeCompanyId, page, search, statusFilter],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listRoutes({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
      }),
  });

  const driversQuery = useQuery({
    queryKey: ['rp-drivers-active', activeCompanyId],
    enabled: Boolean(activeCompanyId && createOpen && canViewDrivers),
    queryFn: () => listDrivers({ status: 'ACTIVE', limit: 100 }),
  });

  const vehiclesQuery = useQuery({
    queryKey: ['rp-vehicles-active', activeCompanyId],
    enabled: Boolean(activeCompanyId && createOpen && canViewVehicles),
    queryFn: () => listVehicles({ status: 'ACTIVE', limit: 100 }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createRoute(
        {
          name: name.trim(),
          routeDate,
          driverId: driverId || null,
          vehicleId: vehicleId || null,
          notes: notes.trim() || null,
        },
        idempotencyKeyRef.current || undefined,
      ),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['rp-routes'] });
      setCreateOpen(false);
      setName('');
      setNotes('');
      setDriverId('');
      setVehicleId('');
      setFormError(null);
      router.push(`/routepulse/routes/${created.id}`);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to create route.');
    },
  });

  const openCreateDialog = () => {
    idempotencyKeyRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `route-${Date.now()}`;
    setFormError(null);
    setCreateOpen(true);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setFormError('Route name is required.');
      return;
    }
    setFormError(null);
    createMutation.mutate();
  };

  const columns: DataTableColumn<RouteSummary>[] = [
    {
      key: 'routeNumber',
      header: 'Route #',
      render: (row) => (
        <Link
          href={`/routepulse/routes/${row.id}`}
          className="font-mono text-sm font-medium text-primary hover:underline"
        >
          {row.routeNumber}
        </Link>
      ),
    },
    {
      key: 'name',
      header: 'Route Name',
      render: (row) => <span className="font-medium">{row.name}</span>,
    },
    {
      key: 'routeDate',
      header: 'Date',
      render: (row) => row.routeDate,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'assignment',
      header: 'Driver / Vehicle',
      render: (row) => (
        <div className="text-sm">
          <div>{row.driverName ?? <span className="text-muted-foreground">Unassigned</span>}</div>
          {row.vehicleRegistrationNumber ? (
            <div className="text-xs text-muted-foreground">{row.vehicleRegistrationNumber}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'stops',
      header: 'Stops',
      render: (row) => (
        <span className="text-sm">
          {row.completedStopCount}/{row.stopCount}
        </span>
      ),
    },
  ];

  const items = routesQuery.data?.data ?? [];
  const meta = routesQuery.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Routes"
        description="Plan multi-stop delivery routes, assign drivers and vehicles, and sequence stops."
        actions={
          canCreate ? (
            <Button onClick={openCreateDialog}>New Route</Button>
          ) : undefined
        }
      />

      <FilterPanel>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <SearchInput
              placeholder="Search route # or name..."
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
          </div>
          <div className="w-full sm:w-48">
            <SelectInput
              aria-label="Filter by status"
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value as 'ALL' | RouteStatus);
                setPage(1);
              }}
              options={ROUTE_STATUS_OPTIONS}
            />
          </div>
        </div>
      </FilterPanel>

      {routesQuery.isLoading ? (
        <LoadingState rows={5} label="Loading routes..." />
      ) : routesQuery.isError ? (
        <EmptyState
          title="Could not load routes"
          description="Please check your connection and try again."
          action={<Button onClick={() => routesQuery.refetch()}>Retry</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No routes yet"
          description="Create your first delivery route to organize and sequence stops."
          action={canCreate ? <Button onClick={openCreateDialog}>New Route</Button> : undefined}
        />
      ) : (
        <>
          <DataTable columns={columns} data={items} rowKey={(row) => row.id} />
          {meta && meta.totalPages > 1 ? (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Delivery Route</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError ? (
              <p className="text-sm text-destructive" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="route-name" className="text-sm font-medium">
                Route Name
              </label>
              <Input
                id="route-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Morning North Zone Run"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="route-date" className="text-sm font-medium">
                Route Date
              </label>
              <Input
                id="route-date"
                type="date"
                value={routeDate}
                onChange={(event) => setRouteDate(event.target.value)}
                required
              />
            </div>

            {canViewDrivers ? (
              <div className="space-y-1.5">
                <label htmlFor="route-driver" className="text-sm font-medium">
                  Driver (optional)
                </label>
                <SelectInput
                  id="route-driver"
                  value={driverId}
                  onValueChange={setDriverId}
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...(driversQuery.data?.data ?? []).map((driver) => ({
                      value: driver.id,
                      label: driver.name,
                    })),
                  ]}
                />
              </div>
            ) : null}

            {canViewVehicles ? (
              <div className="space-y-1.5">
                <label htmlFor="route-vehicle" className="text-sm font-medium">
                  Vehicle (optional)
                </label>
                <SelectInput
                  id="route-vehicle"
                  value={vehicleId}
                  onValueChange={setVehicleId}
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...(vehiclesQuery.data?.data ?? []).map((vehicle) => ({
                      value: vehicle.id,
                      label: `${vehicle.registrationNumber} (${vehicle.vehicleType})`,
                    })),
                  ]}
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="route-notes" className="text-sm font-medium">
                Notes (optional)
              </label>
              <Textarea
                id="route-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Dispatch instructions or zone notes..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Route'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function RoutesPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="routepulse.route.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view delivery routes."
        />
      }
    >
      <RoutesListContent />
    </PermissionGuard>
  );
}
