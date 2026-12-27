import { z } from 'zod';
import { DeliveryStatusSchema, RouteStatusSchema } from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { DeliveryDateSchema } from './deliveries.schema';

// Route Requests
export const CreateRouteSchema = z
  .object({
    name: z.string().trim().min(1, 'Route name is required').max(160),
    routeDate: DeliveryDateSchema,
    driverId: z.string().uuid('Invalid driver ID').nullable().optional(),
    vehicleId: z.string().uuid('Invalid vehicle ID').nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    deliveryIds: z.array(z.string().uuid('Invalid delivery ID')).max(100).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.deliveryIds) {
      const seen = new Set<string>();
      data.deliveryIds.forEach((id, index) => {
        if (seen.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['deliveryIds', index],
            message: 'Duplicate delivery ID in route payload',
          });
        }
        seen.add(id);
      });
    }
  });
export type CreateRouteInput = z.infer<typeof CreateRouteSchema>;

export const UpdateRouteSchema = z
  .object({
    name: z.string().trim().min(1, 'Route name is required').max(160).optional(),
    routeDate: DeliveryDateSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.routeDate !== undefined || v.notes !== undefined,
    { message: 'At least one route field must be provided' },
  );
export type UpdateRouteInput = z.infer<typeof UpdateRouteSchema>;

export const AssignRouteSchema = z.object({
  driverId: z.string().uuid('Driver ID is required'),
  vehicleId: z.string().uuid('Vehicle ID is required'),
});
export type AssignRouteInput = z.infer<typeof AssignRouteSchema>;

export const AddRouteStopSchema = z.object({
  deliveryId: z.string().uuid('Delivery ID is required'),
  estimatedArrivalAt: z
    .string()
    .datetime({ offset: true, message: 'Must be a valid ISO datetime string' })
    .nullable()
    .optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});
export type AddRouteStopInput = z.infer<typeof AddRouteStopSchema>;

export const ReorderRouteStopsSchema = z
  .object({
    stopIds: z.array(z.string().uuid('Invalid stop ID')).min(1, 'At least one stop ID is required'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.stopIds.forEach((id, index) => {
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['stopIds', index],
          message: 'Duplicate stop ID in reorder payload',
        });
      }
      seen.add(id);
    });
  });
export type ReorderRouteStopsInput = z.infer<typeof ReorderRouteStopsSchema>;

export const RouteQuerySchema = PaginationQuerySchema.extend({
  status: RouteStatusSchema.optional(),
  routeDate: DeliveryDateSchema.optional(),
  driverId: z.string().uuid().optional(),
  vehicleId: z.string().uuid().optional(),
  sortBy: z
    .enum(['route_number', 'name', 'route_date', 'status', 'created_at'])
    .default('created_at'),
});
export type RouteQuery = z.infer<typeof RouteQuerySchema>;

// Route Responses
export const RouteStopSummarySchema = z.object({
  id: z.string().uuid(),
  routeId: z.string().uuid(),
  deliveryId: z.string().uuid(),
  deliveryNumber: z.string(),
  salesOrderId: z.string().uuid(),
  salesOrderNumber: z.string(),
  customerName: z.string(),
  deliveryAddressSnapshot: z.string().nullable(),
  recipientName: z.string().nullable(),
  recipientPhone: z.string().nullable(),
  deliveryStatus: DeliveryStatusSchema,
  stopSequence: z.number().int().min(1),
  estimatedArrivalAt: z.string().datetime().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type RouteStopSummary = z.infer<typeof RouteStopSummarySchema>;

export const RouteSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  routeNumber: z.string(),
  name: z.string(),
  routeDate: z.string(),
  status: RouteStatusSchema,
  driverId: z.string().uuid().nullable(),
  driverName: z.string().nullable(),
  vehicleId: z.string().uuid().nullable(),
  vehicleRegistrationNumber: z.string().nullable(),
  stopCount: z.number().int(),
  completedStopCount: z.number().int(),
  notes: z.string().nullable(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type RouteSummary = z.infer<typeof RouteSummarySchema>;

export const RouteDetailSchema = RouteSummarySchema.extend({
  stops: z.array(RouteStopSummarySchema),
});
export type RouteDetail = z.infer<typeof RouteDetailSchema>;
