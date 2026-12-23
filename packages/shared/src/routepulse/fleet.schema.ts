import { z } from 'zod';
import {
  DriverAvailabilityStatusSchema,
  DriverStatusSchema,
  VehicleStatusSchema,
} from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { NormalizedEmailSchema } from '../core/auth.schema';

// Drivers
export const CreateDriverSchema = z.object({
  name: z.string().trim().min(1, 'Driver name is required').max(120),
  userId: z.string().uuid('Invalid user ID').nullable().optional(),
  email: NormalizedEmailSchema.nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  licenseNumber: z.string().trim().max(60).nullable().optional(),
  availabilityStatus: DriverAvailabilityStatusSchema.default('AVAILABLE'),
});
export type CreateDriverInput = z.infer<typeof CreateDriverSchema>;

export const UpdateDriverSchema = z
  .object({
    name: z.string().trim().min(1, 'Driver name is required').max(120).optional(),
    userId: z.string().uuid('Invalid user ID').nullable().optional(),
    email: NormalizedEmailSchema.nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    licenseNumber: z.string().trim().max(60).nullable().optional(),
    availabilityStatus: DriverAvailabilityStatusSchema.optional(),
    status: DriverStatusSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.userId !== undefined ||
      v.email !== undefined ||
      v.phone !== undefined ||
      v.licenseNumber !== undefined ||
      v.availabilityStatus !== undefined ||
      v.status !== undefined,
    { message: 'At least one driver field must be provided' },
  );
export type UpdateDriverInput = z.infer<typeof UpdateDriverSchema>;

export const DriverQuerySchema = PaginationQuerySchema.extend({
  status: DriverStatusSchema.optional(),
  availabilityStatus: DriverAvailabilityStatusSchema.optional(),
  sortBy: z.enum(['name', 'created_at', 'updated_at']).default('created_at'),
});
export type DriverQuery = z.infer<typeof DriverQuerySchema>;

export const DriverSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  licenseNumber: z.string().nullable(),
  status: DriverStatusSchema,
  availabilityStatus: DriverAvailabilityStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type DriverSummary = z.infer<typeof DriverSummarySchema>;

// Vehicles
export const CreateVehicleSchema = z.object({
  registrationNumber: z.string().trim().min(1, 'Registration number is required').max(40),
  vehicleType: z.string().trim().min(1, 'Vehicle type is required').max(60),
  capacity: z.string().trim().max(60).nullable().optional(),
});
export type CreateVehicleInput = z.infer<typeof CreateVehicleSchema>;

export const UpdateVehicleSchema = z
  .object({
    registrationNumber: z
      .string()
      .trim()
      .min(1, 'Registration number is required')
      .max(40)
      .optional(),
    vehicleType: z.string().trim().min(1, 'Vehicle type is required').max(60).optional(),
    capacity: z.string().trim().max(60).nullable().optional(),
    status: VehicleStatusSchema.optional(),
  })
  .refine(
    (v) =>
      v.registrationNumber !== undefined ||
      v.vehicleType !== undefined ||
      v.capacity !== undefined ||
      v.status !== undefined,
    { message: 'At least one vehicle field must be provided' },
  );
export type UpdateVehicleInput = z.infer<typeof UpdateVehicleSchema>;

export const VehicleQuerySchema = PaginationQuerySchema.extend({
  status: VehicleStatusSchema.optional(),
  sortBy: z
    .enum(['registration_number', 'vehicle_type', 'created_at', 'updated_at'])
    .default('created_at'),
});
export type VehicleQuery = z.infer<typeof VehicleQuerySchema>;

export const VehicleSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  registrationNumber: z.string(),
  vehicleType: z.string(),
  capacity: z.string().nullable(),
  status: VehicleStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type VehicleSummary = z.infer<typeof VehicleSummarySchema>;
