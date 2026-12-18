import { createZodDto } from 'nestjs-zod';
import {
  CreateCustomerSchema,
  CustomerQuerySchema,
  UpdateCustomerSchema,
} from '@workspace/shared';

export class CustomerQueryDto extends createZodDto(CustomerQuerySchema) {}
export class CreateCustomerDto extends createZodDto(CreateCustomerSchema) {}
export class UpdateCustomerDto extends createZodDto(UpdateCustomerSchema) {}
