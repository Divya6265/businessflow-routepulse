import { createZodDto } from 'nestjs-zod';
import {
  CreateSalesOrderSchema,
  SalesOrderQuerySchema,
  UpdateSalesOrderSchema,
} from '@workspace/shared';

export class SalesOrderQueryDto extends createZodDto(SalesOrderQuerySchema) {}
export class CreateSalesOrderDto extends createZodDto(CreateSalesOrderSchema) {}
export class UpdateSalesOrderDto extends createZodDto(UpdateSalesOrderSchema) {}
