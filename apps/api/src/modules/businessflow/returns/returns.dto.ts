import { createZodDto } from 'nestjs-zod';
import {
  CreateSalesReturnSchema,
  ReceiveSalesReturnSchema,
  RefundSalesReturnSchema,
  RejectSalesReturnSchema,
  SalesReturnQuerySchema,
} from '@workspace/shared';

export class SalesReturnQueryDto extends createZodDto(SalesReturnQuerySchema) {}
export class CreateSalesReturnDto extends createZodDto(CreateSalesReturnSchema) {}
export class RejectSalesReturnDto extends createZodDto(RejectSalesReturnSchema) {}
export class ReceiveSalesReturnDto extends createZodDto(ReceiveSalesReturnSchema) {}
export class RefundSalesReturnDto extends createZodDto(RefundSalesReturnSchema) {}
