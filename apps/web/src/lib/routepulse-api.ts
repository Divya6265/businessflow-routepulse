import type {
  ActiveDriverLocation,
  AddRouteStopInput,
  AssignDeliveryInput,
  AssignRouteInput,
  AttachDeliveryEvidenceInput,
  CompleteDeliveryInput,
  CreateDeliveryInput,
  CreateDriverInput,
  CreateRouteInput,
  CreateVehicleInput,
  DeliveryAttachmentSummary,
  DeliveryDetail,
  DeliveryQuery,
  DeliverySummary,
  DriverQuery,
  DriverSummary,
  FailDeliveryInput,
  PaginationMeta,
  PresignDeliveryAttachmentInput,
  PresignedUploadResponse,
  RecordLocationPingInput,
  ReorderRouteStopsInput,
  ReturnDeliveryInput,
  RouteDetail,
  RouteQuery,
  RouteSummary,
  TrackingHistoryQuery,
  TrackingPingSummary,
  UpdateDeliveryInput,
  UpdateDriverInput,
  UpdateRouteInput,
  UpdateVehicleInput,
  VehicleQuery,
  VehicleSummary,
} from '@workspace/shared';
import { apiRequest, apiRequestPaginated } from './api-client';

function toQueryString(params?: Record<string, unknown>): string {
  if (!params) {
    return '';
  }
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    searchParams.set(key, String(value));
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export type PaginatedResult<T> = { data: T[]; meta: PaginationMeta };

// Drivers
export function listDrivers(
  query?: Partial<DriverQuery>,
): Promise<PaginatedResult<DriverSummary>> {
  return apiRequestPaginated<DriverSummary>(`/routepulse/drivers${toQueryString(query)}`);
}

export function getDriver(id: string): Promise<DriverSummary> {
  return apiRequest<DriverSummary>(`/routepulse/drivers/${id}`);
}

export function createDriver(input: CreateDriverInput): Promise<DriverSummary> {
  return apiRequest<DriverSummary>('/routepulse/drivers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateDriver(id: string, input: UpdateDriverInput): Promise<DriverSummary> {
  return apiRequest<DriverSummary>(`/routepulse/drivers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deactivateDriver(id: string): Promise<{ deleted: boolean }> {
  return apiRequest<{ deleted: boolean }>(`/routepulse/drivers/${id}`, {
    method: 'DELETE',
  });
}

// Vehicles
export function listVehicles(
  query?: Partial<VehicleQuery>,
): Promise<PaginatedResult<VehicleSummary>> {
  return apiRequestPaginated<VehicleSummary>(`/routepulse/vehicles${toQueryString(query)}`);
}

export function getVehicle(id: string): Promise<VehicleSummary> {
  return apiRequest<VehicleSummary>(`/routepulse/vehicles/${id}`);
}

export function createVehicle(input: CreateVehicleInput): Promise<VehicleSummary> {
  return apiRequest<VehicleSummary>('/routepulse/vehicles', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateVehicle(id: string, input: UpdateVehicleInput): Promise<VehicleSummary> {
  return apiRequest<VehicleSummary>(`/routepulse/vehicles/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deactivateVehicle(id: string): Promise<{ deleted: boolean }> {
  return apiRequest<{ deleted: boolean }>(`/routepulse/vehicles/${id}`, {
    method: 'DELETE',
  });
}

// Deliveries
export function listDeliveries(
  query?: Partial<DeliveryQuery>,
): Promise<PaginatedResult<DeliverySummary>> {
  return apiRequestPaginated<DeliverySummary>(`/routepulse/deliveries${toQueryString(query)}`);
}

export function getDelivery(id: string): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}`);
}

export function createDelivery(
  payload: CreateDeliveryInput,
  idempotencyKey?: string,
): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>('/routepulse/deliveries', {
    method: 'POST',
    body: JSON.stringify(payload),
    idempotencyKey,
  });
}

export function updateDelivery(id: string, input: UpdateDeliveryInput): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function assignDelivery(id: string, input: AssignDeliveryInput): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function startDelivery(id: string): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}/start`, {
    method: 'POST',
  });
}

export function completeDelivery(
  id: string,
  input: CompleteDeliveryInput,
): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}/complete`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function failDelivery(id: string, input: FailDeliveryInput): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}/fail`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function returnDelivery(id: string, input?: ReturnDeliveryInput): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}/return`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

export function cancelDelivery(id: string): Promise<DeliveryDetail> {
  return apiRequest<DeliveryDetail>(`/routepulse/deliveries/${id}/cancel`, {
    method: 'POST',
  });
}

// Attachments & Proof of Delivery
export function presignDeliveryAttachment(
  id: string,
  input: PresignDeliveryAttachmentInput,
): Promise<PresignedUploadResponse> {
  return apiRequest<PresignedUploadResponse>(`/routepulse/deliveries/${id}/attachments/presign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function attachDeliveryEvidence(
  id: string,
  input: AttachDeliveryEvidenceInput,
): Promise<DeliveryAttachmentSummary> {
  return apiRequest<DeliveryAttachmentSummary>(`/routepulse/deliveries/${id}/proof-of-delivery`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function uploadFileToPresignedUrl(uploadUrl: string, file: File): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });

  if (!response.ok) {
    throw new Error(`File upload failed (${response.status} ${response.statusText || 'Error'})`);
  }
}

// Routes & Ordered Stops
export function listRoutes(query?: Partial<RouteQuery>): Promise<PaginatedResult<RouteSummary>> {
  return apiRequestPaginated<RouteSummary>(`/routepulse/routes${toQueryString(query)}`);
}

export function getRoute(id: string): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}`);
}

export function createRoute(
  input: CreateRouteInput,
  idempotencyKey?: string,
): Promise<RouteDetail> {
  return apiRequest<RouteDetail>('/routepulse/routes', {
    method: 'POST',
    body: JSON.stringify(input),
    idempotencyKey,
  });
}

export function updateRoute(id: string, input: UpdateRouteInput): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteRoute(id: string): Promise<{ deleted: true; id: string }> {
  return apiRequest<{ deleted: true; id: string }>(`/routepulse/routes/${id}`, {
    method: 'DELETE',
  });
}

export function assignRoute(id: string, input: AssignRouteInput): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function addRouteStop(id: string, input: AddRouteStopInput): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/stops`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function removeRouteStop(id: string, stopId: string): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/stops/${stopId}`, {
    method: 'DELETE',
  });
}

export function reorderRouteStops(
  id: string,
  input: ReorderRouteStopsInput,
): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/stops/reorder`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function planRoute(id: string): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/plan`, { method: 'POST' });
}

export function startRoute(id: string): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/start`, { method: 'POST' });
}

export function completeRoute(id: string): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/complete`, { method: 'POST' });
}

export function cancelRoute(id: string): Promise<RouteDetail> {
  return apiRequest<RouteDetail>(`/routepulse/routes/${id}/cancel`, { method: 'POST' });
}

// Live GPS Tracking
export function listLiveLocations(): Promise<ActiveDriverLocation[]> {
  return apiRequest<ActiveDriverLocation[]>('/routepulse/tracking/live');
}

export function listTrackingHistory(
  query?: Partial<TrackingHistoryQuery>,
): Promise<PaginatedResult<TrackingPingSummary>> {
  return apiRequestPaginated<TrackingPingSummary>(
    `/routepulse/tracking/history${toQueryString(query)}`,
  );
}

export function recordLocationPing(input: RecordLocationPingInput): Promise<TrackingPingSummary> {
  return apiRequest<TrackingPingSummary>('/routepulse/tracking/pings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
