import { z } from 'zod';
import { DeliveryStatusSchema } from '../common/enums';

const NonNegativeIntSchema = z.number().int().min(0);

export const RoutePulseDashboardQuerySchema = z.object({
  recentLimit: z.coerce.number().int().min(1).max(10).default(5),
});
export type RoutePulseDashboardQuery = z.infer<typeof RoutePulseDashboardQuerySchema>;

export const DeliveryStatusCountsSchema = z.object({
  PENDING: NonNegativeIntSchema,
  ASSIGNED: NonNegativeIntSchema,
  IN_TRANSIT: NonNegativeIntSchema,
  DELIVERED: NonNegativeIntSchema,
  FAILED: NonNegativeIntSchema,
  RETURNED: NonNegativeIntSchema,
  CANCELLED: NonNegativeIntSchema,
});
export type DeliveryStatusCounts = z.infer<typeof DeliveryStatusCountsSchema>;

export const DashboardDeliveryItemSchema = z.object({
  id: z.string().uuid(),
  deliveryNumber: z.string(),
  deliveryDate: z.string(),
  status: DeliveryStatusSchema,
  salesOrderId: z.string().uuid(),
  salesOrderNumber: z.string(),
  customerName: z.string(),
  driverName: z.string().nullable(),
  vehicleRegistration: z.string().nullable(),
  failureReason: z.string().nullable(),
  updatedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
});
export type DashboardDeliveryItem = z.infer<typeof DashboardDeliveryItemSchema>;

export const RoutePulseDashboardSummarySchema = z.object({
  totalDeliveries: NonNegativeIntSchema,
  deliveriesByStatus: DeliveryStatusCountsSchema,
  activeDrivers: NonNegativeIntSchema,
  availableDrivers: NonNegativeIntSchema,
  onDeliveryDrivers: NonNegativeIntSchema,
  activeVehicles: NonNegativeIntSchema,
  vehiclesInTransit: NonNegativeIntSchema,
  completionRatePercent: z.number().min(0).max(100).nullable(),
  actionNeededDeliveries: z.array(DashboardDeliveryItemSchema),
  recentDeliveries: z.array(DashboardDeliveryItemSchema),
});
export type RoutePulseDashboardSummary = z.infer<typeof RoutePulseDashboardSummarySchema>;
