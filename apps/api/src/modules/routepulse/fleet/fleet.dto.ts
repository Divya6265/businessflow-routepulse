import { createZodDto } from 'nestjs-zod';
import {
  CreateDriverSchema,
  CreateVehicleSchema,
  DriverQuerySchema,
  UpdateDriverSchema,
  UpdateVehicleSchema,
  VehicleQuerySchema,
} from '@workspace/shared';

export class DriverQueryDto extends createZodDto(DriverQuerySchema) {}
export class CreateDriverDto extends createZodDto(CreateDriverSchema) {}
export class UpdateDriverDto extends createZodDto(UpdateDriverSchema) {}

export class VehicleQueryDto extends createZodDto(VehicleQuerySchema) {}
export class CreateVehicleDto extends createZodDto(CreateVehicleSchema) {}
export class UpdateVehicleDto extends createZodDto(UpdateVehicleSchema) {}
