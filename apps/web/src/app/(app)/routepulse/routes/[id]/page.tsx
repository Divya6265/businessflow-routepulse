'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  LoadingState,
  PageHeader,
  PermissionGuard,
  SelectInput,
  StatusBadge,
  Textarea,
} from '@workspace/ui';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  addRouteStop,
  assignRoute,
  cancelRoute,
  completeRoute,
  deleteRoute,
  getRoute,
  listDeliveries,
  listDrivers,
  listVehicles,
  planRoute,
  removeRouteStop,
  reorderRouteStops,
  startRoute,
} from '../../../../../lib/routepulse-api';
import { useAuth } from '../../../../../providers/auth-provider';

function RouteDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const routeId = params.id;

  const { activeCompanyId, permissions } = useAuth();
  const canUpdate = permissions.includes('routepulse.route.update');
  const canDelete = permissions.includes('routepulse.route.delete');
  const canViewDrivers = permissions.includes('routepulse.driver.view');
  const canViewVehicles = permissions.includes('routepulse.vehicle.view');
  const canViewDeliveries = permissions.includes('routepulse.delivery.view');

  const [actionError, setActionError] = React.useState<string | null>(null);
  const [assignOpen, setAssignOpen] = React.useState(false);
  const [selectedDriverId, setSelectedDriverId] = React.useState('');
  const [selectedVehicleId, setSelectedVehicleId] = React.useState('');

  const [addStopOpen, setAddStopOpen] = React.useState(false);
  const [selectedDeliveryId, setSelectedDeliveryId] = React.useState('');
  const [stopNotes, setStopNotes] = React.useState('');

  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = React.useState(false);

  const routeQuery = useQuery({
    queryKey: ['rp-route', activeCompanyId, routeId],
    enabled: Boolean(activeCompanyId && routeId),
    queryFn: () => getRoute(routeId),
  });

  const driversQuery = useQuery({
    queryKey: ['rp-drivers-active', activeCompanyId],
    enabled: Boolean(activeCompanyId && assignOpen && canViewDrivers),
    queryFn: () => listDrivers({ status: 'ACTIVE', limit: 100 }),
  });

  const vehiclesQuery = useQuery({
    queryKey: ['rp-vehicles-active', activeCompanyId],
    enabled: Boolean(activeCompanyId && assignOpen && canViewVehicles),
    queryFn: () => listVehicles({ status: 'ACTIVE', limit: 100 }),
  });

  const deliveriesQuery = useQuery({
    queryKey: ['rp-deliveries-plannable', activeCompanyId],
    enabled: Boolean(activeCompanyId && addStopOpen && canViewDeliveries),
    queryFn: () => listDeliveries({ limit: 100 }),
  });

  const refreshRoute = async () => {
    await queryClient.invalidateQueries({ queryKey: ['rp-route', activeCompanyId, routeId] });
    await queryClient.invalidateQueries({ queryKey: ['rp-routes'] });
  };

  const handleError = (err: unknown, fallback: string) => {
    setActionError(err instanceof Error ? err.message : fallback);
  };

  const assignMutation = useMutation({
    mutationFn: () =>
      assignRoute(routeId, {
        driverId: selectedDriverId,
        vehicleId: selectedVehicleId,
      }),
    onSuccess: async () => {
      setActionError(null);
      setAssignOpen(false);
      await refreshRoute();
    },
    onError: (err) => handleError(err, 'Failed to assign driver and vehicle.'),
  });

  const addStopMutation = useMutation({
    mutationFn: () =>
      addRouteStop(routeId, {
        deliveryId: selectedDeliveryId,
        notes: stopNotes.trim() || null,
      }),
    onSuccess: async () => {
      setActionError(null);
      setAddStopOpen(false);
      setSelectedDeliveryId('');
      setStopNotes('');
      await refreshRoute();
    },
    onError: (err) => handleError(err, 'Failed to add delivery stop.'),
  });

  const removeStopMutation = useMutation({
    mutationFn: (stopId: string) => removeRouteStop(routeId, stopId),
    onSuccess: async () => {
      setActionError(null);
      await refreshRoute();
    },
    onError: (err) => handleError(err, 'Failed to remove stop.'),
  });

  const reorderMutation = useMutation({
    mutationFn: (stopIds: string[]) => reorderRouteStops(routeId, { stopIds }),
    onSuccess: async () => {
      setActionError(null);
      await refreshRoute();
    },
    onError: (err) => handleError(err, 'Failed to reorder stops.'),
  });

  const lifecycleMutation = useMutation({
    mutationFn: (action: 'plan' | 'start' | 'complete' | 'cancel') => {
      if (action === 'plan') return planRoute(routeId);
      if (action === 'start') return startRoute(routeId);
      if (action === 'complete') return completeRoute(routeId);
      return cancelRoute(routeId);
    },
    onSuccess: async () => {
      setActionError(null);
      setConfirmCancelOpen(false);
      await refreshRoute();
    },
    onError: (err) => handleError(err, 'Failed to update route status.'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteRoute(routeId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rp-routes'] });
      router.push('/routepulse/routes');
    },
    onError: (err) => handleError(err, 'Failed to delete route.'),
  });

  if (routeQuery.isLoading) {
    return <LoadingState rows={5} label="Loading route details..." />;
  }

  if (routeQuery.isError || !routeQuery.data) {
    return (
      <EmptyState
        title="Route not found"
        description="This route may have been deleted or you do not have access to it."
        action={
          <Link href="/routepulse/routes">
            <Button variant="outline">Back to Routes</Button>
          </Link>
        }
      />
    );
  }

  const route = routeQuery.data;
  const isEditable = route.status === 'DRAFT' || route.status === 'PLANNED';
  const existingDeliveryIds = new Set(route.stops.map((s) => s.deliveryId));
  const plannableDeliveries = (deliveriesQuery.data?.data ?? []).filter(
    (d) =>
      !existingDeliveryIds.has(d.id) &&
      d.status !== 'DELIVERED' &&
      d.status !== 'RETURNED' &&
      d.status !== 'CANCELLED',
  );

  const moveStop = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= route.stops.length) return;
    const ids = route.stops.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved!);
    reorderMutation.mutate(ids);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${route.routeNumber} — ${route.name}`}
        description={`Scheduled for ${route.routeDate}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={route.status} />
            {canUpdate && route.status === 'DRAFT' ? (
              <Button
                onClick={() => lifecycleMutation.mutate('plan')}
                disabled={lifecycleMutation.isPending}
              >
                Plan Route
              </Button>
            ) : null}
            {canUpdate && route.status === 'PLANNED' ? (
              <Button
                onClick={() => lifecycleMutation.mutate('start')}
                disabled={lifecycleMutation.isPending}
              >
                Start Route
              </Button>
            ) : null}
            {canUpdate && route.status === 'IN_PROGRESS' ? (
              <Button
                onClick={() => lifecycleMutation.mutate('complete')}
                disabled={lifecycleMutation.isPending}
              >
                Complete Route
              </Button>
            ) : null}
            {canUpdate && isEditable ? (
              <Button
                variant="outline"
                onClick={() => setConfirmCancelOpen(true)}
                disabled={lifecycleMutation.isPending}
              >
                Cancel Route
              </Button>
            ) : null}
            {canDelete && route.status === 'DRAFT' ? (
              <Button
                variant="danger"
                onClick={() => setConfirmDeleteOpen(true)}
                disabled={deleteMutation.isPending}
              >
                Delete
              </Button>
            ) : null}
          </div>
        }
      />

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-base">Assignment</CardTitle>
            {canUpdate && isEditable && canViewDrivers && canViewVehicles ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedDriverId(route.driverId ?? '');
                  setSelectedVehicleId(route.vehicleId ?? '');
                  setAssignOpen(true);
                }}
              >
                {route.driverId ? 'Reassign' : 'Assign'}
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Driver</span>
              <span className="font-medium">{route.driverName ?? 'Unassigned'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Vehicle</span>
              <span className="font-medium">
                {route.vehicleRegistrationNumber ?? 'Unassigned'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Progress & Notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Stops Completed</span>
              <span className="font-medium">
                {route.completedStopCount} / {route.stopCount}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Notes</span>
              <span className="text-right">{route.notes ?? '—'}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Ordered Stops ({route.stops.length})</CardTitle>
          {canUpdate && isEditable && canViewDeliveries ? (
            <Button size="sm" onClick={() => setAddStopOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Add Stop
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {route.stops.length === 0 ? (
            <EmptyState
              title="No stops added"
              description="Add eligible deliveries to build the stop sequence for this route."
            />
          ) : (
            <div className="divide-y rounded-md border">
              {route.stops.map((stop, index) => (
                <div
                  key={stop.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                      {stop.stopSequence}
                    </span>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/routepulse/deliveries/${stop.deliveryId}`}
                          className="font-mono text-sm font-medium text-primary hover:underline"
                        >
                          {stop.deliveryNumber}
                        </Link>
                        <StatusBadge status={stop.deliveryStatus} />
                        <span className="text-xs text-muted-foreground">
                          SO: {stop.salesOrderNumber}
                        </span>
                      </div>
                      <div className="text-sm font-medium">{stop.customerName}</div>
                      {stop.deliveryAddressSnapshot ? (
                        <div className="text-xs text-muted-foreground">
                          {stop.deliveryAddressSnapshot}
                        </div>
                      ) : null}
                      {stop.notes ? (
                        <div className="text-xs italic text-muted-foreground">{stop.notes}</div>
                      ) : null}
                    </div>
                  </div>

                  {canUpdate && isEditable ? (
                    <div className="flex items-center gap-1 self-end sm:self-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Move stop ${stop.stopSequence} up`}
                        disabled={index === 0 || reorderMutation.isPending}
                        onClick={() => moveStop(index, -1)}
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Move stop ${stop.stopSequence} down`}
                        disabled={index === route.stops.length - 1 || reorderMutation.isPending}
                        onClick={() => moveStop(index, 1)}
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove stop ${stop.stopSequence}`}
                        disabled={removeStopMutation.isPending}
                        onClick={() => removeStopMutation.mutate(stop.id)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign Driver & Vehicle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="assign-driver" className="text-sm font-medium">
                Driver
              </label>
              <SelectInput
                id="assign-driver"
                value={selectedDriverId}
                onValueChange={setSelectedDriverId}
                options={[
                  { value: '', label: 'Select driver...' },
                  ...(driversQuery.data?.data ?? []).map((driver) => ({
                    value: driver.id,
                    label: driver.name,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="assign-vehicle" className="text-sm font-medium">
                Vehicle
              </label>
              <SelectInput
                id="assign-vehicle"
                value={selectedVehicleId}
                onValueChange={setSelectedVehicleId}
                options={[
                  { value: '', label: 'Select vehicle...' },
                  ...(vehiclesQuery.data?.data ?? []).map((vehicle) => ({
                    value: vehicle.id,
                    label: `${vehicle.registrationNumber} (${vehicle.vehicleType})`,
                  })),
                ]}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!selectedDriverId || !selectedVehicleId || assignMutation.isPending}
              onClick={() => assignMutation.mutate()}
            >
              {assignMutation.isPending ? 'Saving...' : 'Save Assignment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addStopOpen} onOpenChange={setAddStopOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Delivery Stop</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="stop-delivery" className="text-sm font-medium">
                Delivery
              </label>
              <SelectInput
                id="stop-delivery"
                value={selectedDeliveryId}
                onValueChange={setSelectedDeliveryId}
                options={[
                  { value: '', label: 'Select delivery...' },
                  ...plannableDeliveries.map((d) => ({
                    value: d.id,
                    label: `${d.deliveryNumber} — ${d.customerName} (${d.status})`,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="stop-notes" className="text-sm font-medium">
                Stop Notes (optional)
              </label>
              <Textarea
                id="stop-notes"
                value={stopNotes}
                onChange={(event) => setStopNotes(event.target.value)}
                placeholder="Gate code, unloading instructions..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddStopOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!selectedDeliveryId || addStopMutation.isPending}
              onClick={() => addStopMutation.mutate()}
            >
              {addStopMutation.isPending ? 'Adding...' : 'Add Stop'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title="Cancel route?"
        description="This route will be marked CANCELLED and its stops will be released for planning on another route."
        confirmLabel="Cancel Route"
        onConfirm={() => lifecycleMutation.mutate('cancel')}
      />

      <ConfirmationDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete draft route?"
        description="This draft route and its stop assignments will be permanently removed."
        confirmLabel="Delete Route"
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}

export default function RouteDetailPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="routepulse.route.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view this delivery route."
        />
      }
    >
      <RouteDetailContent />
    </PermissionGuard>
  );
}
