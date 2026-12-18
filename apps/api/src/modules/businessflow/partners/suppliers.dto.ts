import { createZodDto } from 'nestjs-zod';
import {
  CreateSupplierSchema,
  SupplierQuerySchema,
  UpdateSupplierSchema,
} from '@workspace/shared';

export class SupplierQueryDto extends createZodDto(SupplierQuerySchema) {}
export class CreateSupplierDto extends createZodDto(CreateSupplierSchema) {}
export class UpdateSupplierDto extends createZodDto(UpdateSupplierSchema) {}
