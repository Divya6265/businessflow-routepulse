import { createZodDto } from 'nestjs-zod';
import {
  CreateInvoiceFromSalesOrderSchema,
  CreateInvoiceSchema,
  InvoiceQuerySchema,
  UpdateInvoiceSchema,
  VoidInvoiceSchema,
} from '@workspace/shared';

export class InvoiceQueryDto extends createZodDto(InvoiceQuerySchema) {}
export class CreateInvoiceDto extends createZodDto(CreateInvoiceSchema) {}
export class CreateInvoiceFromSalesOrderDto extends createZodDto(
  CreateInvoiceFromSalesOrderSchema,
) {}
export class UpdateInvoiceDto extends createZodDto(UpdateInvoiceSchema) {}
export class VoidInvoiceDto extends createZodDto(VoidInvoiceSchema) {}
