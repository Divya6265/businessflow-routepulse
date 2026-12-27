import { z } from 'zod';
import { DriverAvailabilityStatusSchema, DriverStatusSchema } from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';

export const RecordLocationPingSchema = z.object({
  driverId: z.string().uuid('Invalid driver ID').optional(),
  deliveryId: z.string().uuid('Invalid delivery ID').nullable().optional(),
  routeId: z.string().uuid('Invalid route ID').nullable().optional(),
  latitude: z.number().finite().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
  longitude: z
    .number()
    .finite()
    .min(-180, 'Longitude must be >= -180')
    .max(180, 'Longitude must be <= 180'),
  accuracyMeters: z.number().finite().min(0).max(100_000).nullable().optional(),
  speedKph: z.number().finite().min(0).max(500).nullable().optional(),
  headingDegrees: z.number().finite().min(0).max(360).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  recordedAt: z
    .string()
    .datetime({ offset: true, message: 'Must be a valid ISO datetime string' })
    .optional(),
});
export type RecordLocationPingInput = z.infer<typeof RecordLocationPingSchema>;

export const TrackingHistoryQuerySchema = PaginationQuerySchema.extend({
  driverId: z.string().uuid().optional(),
  deliveryId: z.string().uuid().optional(),
  routeId: z.string().uuid().optional(),
});
export type TrackingHistoryQuery = z.infer<typeof TrackingHistoryQuerySchema>;

export const TrackingPingSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  driverId: z.string().uuid(),
  driverName: z.string(),
  deliveryId: z.string().uuid().nullable(),
  deliveryNumber: z.string().nullable(),
  routeId: z.string().uuid().nullable(),
  routeNumber: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  accuracyMeters: z.number().nullable(),
  speedKph: z.number().nullable(),
  headingDegrees: z.number().nullable(),
  notes: z.string().nullable(),
  recordedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
});
export type TrackingPingSummary = z.infer<typeof TrackingPingSummarySchema>;

export const ActiveDriverLocationSchema = z.object({
  driverId: z.string().uuid(),
  driverName: z.string(),
  driverStatus: DriverStatusSchema,
  availabilityStatus: DriverAvailabilityStatusSchema,
  latestPing: TrackingPingSummarySchema.nullable(),
});
export type ActiveDriverLocation = z.infer<typeof ActiveDriverLocationSchema>;
