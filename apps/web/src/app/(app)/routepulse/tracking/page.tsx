'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActiveDriverLocation, TrackingPingSummary } from '@workspace/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  PermissionGuard,
  SelectInput,
  Textarea,
  type DataTableColumn,
} from '@workspace/ui';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  listDrivers,
  listLiveLocations,
  listTrackingHistory,
  recordLocationPing,
} from '../../../../lib/routepulse-api';
import { useAuth } from '../../../../providers/auth-provider';

function formatCoord(value: number): string {
  return value.toFixed(5);
}

function mapsUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${encodeURIComponent(String(lat))}&mlon=${encodeURIComponent(String(lng))}#map=15/${encodeURIComponent(String(lat))}/${encodeURIComponent(String(lng))}`;
}

function TrackingContent() {
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const canSubmit = permissions.includes('routepulse.tracking.submit');
  const canViewDrivers = permissions.includes('routepulse.driver.view');

  const [autoRefresh, setAutoRefresh] = React.useState(true);
  const [pingOpen, setPingOpen] = React.useState(false);
  const [driverId, setDriverId] = React.useState('');
  const [latitude, setLatitude] = React.useState('12.9716');
  const [longitude, setLongitude] = React.useState('77.5946');
  const [speedKph, setSpeedKph] = React.useState('35');
  const [notes, setNotes] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);

  const liveQuery = useQuery({
    queryKey: ['rp-tracking-live', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    refetchInterval: autoRefresh ? 10_000 : false,
    queryFn: () => listLiveLocations(),
  });

  const historyQuery = useQuery({
    queryKey: ['rp-tracking-history', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    refetchInterval: autoRefresh ? 10_000 : false,
    queryFn: () => listTrackingHistory({ page: 1, limit: 20 }),
  });

  const driversQuery = useQuery({
    queryKey: ['rp-drivers-active', activeCompanyId],
    enabled: Boolean(activeCompanyId && pingOpen && canViewDrivers),
    queryFn: () => listDrivers({ status: 'ACTIVE', limit: 100 }),
  });

  const pingMutation = useMutation({
    mutationFn: () =>
      recordLocationPing({
        driverId: driverId || undefined,
        latitude: Number(latitude),
        longitude: Number(longitude),
        speedKph: speedKph.trim() ? Number(speedKph) : null,
        notes: notes.trim() || null,
      }),
    onSuccess: async () => {
      setPingOpen(false);
      setNotes('');
      setFormError(null);
      await queryClient.invalidateQueries({ queryKey: ['rp-tracking-live'] });
      await queryClient.invalidateQueries({ queryKey: ['rp-tracking-history'] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to record GPS ping.');
    },
  });

  const handleSubmitPing = (event: React.FormEvent) => {
    event.preventDefault();
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setFormError('Latitude must be between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setFormError('Longitude must be between -180 and 180.');
      return;
    }
    setFormError(null);
    pingMutation.mutate();
  };

  const liveColumns: DataTableColumn<ActiveDriverLocation>[] = [
    {
      key: 'driverName',
      header: 'Driver',
      render: (row) => <span className="font-medium">{row.driverName}</span>,
    },
    {
      key: 'availability',
      header: 'Availability',
      render: (row) => (
        <Badge variant={row.availabilityStatus === 'ON_DELIVERY' ? 'primary' : 'neutral'}>
          {row.availabilityStatus.replace(/_/g, ' ')}
        </Badge>
      ),
    },
    {
      key: 'location',
      header: 'Last Known Location',
      render: (row) =>
        row.latestPing ? (
          <a
            href={mapsUrl(row.latestPing.latitude, row.latestPing.longitude)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          >
            {formatCoord(row.latestPing.latitude)}, {formatCoord(row.latestPing.longitude)}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        ) : (
          <span className="text-sm text-muted-foreground">No ping yet</span>
        ),
    },
    {
      key: 'speed',
      header: 'Speed',
      render: (row) =>
        row.latestPing?.speedKph != null ? `${row.latestPing.speedKph} km/h` : '—',
    },
    {
      key: 'recordedAt',
      header: 'Updated',
      render: (row) =>
        row.latestPing ? new Date(row.latestPing.recordedAt).toLocaleString() : '—',
    },
  ];

  const historyColumns: DataTableColumn<TrackingPingSummary>[] = [
    {
      key: 'driverName',
      header: 'Driver',
      render: (row) => row.driverName,
    },
    {
      key: 'coords',
      header: 'Coordinates',
      render: (row) => (
        <span className="font-mono text-xs">
          {formatCoord(row.latitude)}, {formatCoord(row.longitude)}
        </span>
      ),
    },
    {
      key: 'speed',
      header: 'Speed',
      render: (row) => (row.speedKph != null ? `${row.speedKph} km/h` : '—'),
    },
    {
      key: 'notes',
      header: 'Notes',
      render: (row) => row.notes ?? '—',
    },
    {
      key: 'recordedAt',
      header: 'Recorded At',
      render: (row) => new Date(row.recordedAt).toLocaleString(),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Tracking"
        description="Monitor latest active driver coordinates and GPS ping history."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setAutoRefresh((v) => !v)}
            >
              <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {autoRefresh ? 'Auto-refresh: On' : 'Auto-refresh: Off'}
            </Button>
            {canSubmit ? (
              <Button onClick={() => setPingOpen(true)}>Record GPS Ping</Button>
            ) : null}
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Drivers</CardTitle>
        </CardHeader>
        <CardContent>
          {liveQuery.isLoading ? (
            <LoadingState rows={3} label="Loading live locations..." />
          ) : (liveQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No active drivers"
              description="Add active drivers in Drivers & Vehicles to start tracking locations."
            />
          ) : (
            <DataTable
              columns={liveColumns}
              data={liveQuery.data ?? []}
              rowKey={(row) => row.driverId}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent GPS Ping History</CardTitle>
        </CardHeader>
        <CardContent>
          {historyQuery.isLoading ? (
            <LoadingState rows={4} label="Loading ping history..." />
          ) : (historyQuery.data?.data ?? []).length === 0 ? (
            <EmptyState
              title="No tracking history yet"
              description="Submitted GPS location updates will appear here in chronological order."
            />
          ) : (
            <DataTable
              columns={historyColumns}
              data={historyQuery.data?.data ?? []}
              rowKey={(row) => row.id}
            />
          )}
        </CardContent>
      </Card>

      <Dialog open={pingOpen} onOpenChange={setPingOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record GPS Location Ping</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmitPing} className="space-y-4">
            {formError ? (
              <p className="text-sm text-destructive" role="alert">
                {formError}
              </p>
            ) : null}

            {canViewDrivers ? (
              <div className="space-y-1.5">
                <label htmlFor="ping-driver" className="text-sm font-medium">
                  Driver
                </label>
                <SelectInput
                  id="ping-driver"
                  value={driverId}
                  onValueChange={setDriverId}
                  options={[
                    { value: '', label: 'Select driver...' },
                    ...(driversQuery.data?.data ?? []).map((d) => ({
                      value: d.id,
                      label: d.name,
                    })),
                  ]}
                />
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="ping-lat" className="text-sm font-medium">
                  Latitude
                </label>
                <Input
                  id="ping-lat"
                  type="number"
                  step="any"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ping-lng" className="text-sm font-medium">
                  Longitude
                </label>
                <Input
                  id="ping-lng"
                  type="number"
                  step="any"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ping-speed" className="text-sm font-medium">
                Speed (km/h, optional)
              </label>
              <Input
                id="ping-speed"
                type="number"
                step="any"
                min={0}
                value={speedKph}
                onChange={(e) => setSpeedKph(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ping-notes" className="text-sm font-medium">
                Notes (optional)
              </label>
              <Textarea
                id="ping-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Traffic delay, approaching stop..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPingOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pingMutation.isPending}>
                {pingMutation.isPending ? 'Saving...' : 'Submit Ping'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function TrackingPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="routepulse.tracking.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view live GPS tracking."
        />
      }
    >
      <TrackingContent />
    </PermissionGuard>
  );
}
