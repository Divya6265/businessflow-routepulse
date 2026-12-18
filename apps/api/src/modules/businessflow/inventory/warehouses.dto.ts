import { createZodDto } from 'nestjs-zod';
import {
  CreateWarehouseSchema,
  UpdateWarehouseSchema,
  WarehouseQuerySchema,
} from '@workspace/shared';

export class WarehouseQueryDto extends createZodDto(WarehouseQuerySchema) {}
export class CreateWarehouseDto extends createZodDto(CreateWarehouseSchema) {}
export class UpdateWarehouseDto extends createZodDto(UpdateWarehouseSchema) {}
