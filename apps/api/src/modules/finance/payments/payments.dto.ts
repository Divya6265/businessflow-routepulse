import { createZodDto } from 'nestjs-zod';
import {
  CreatePaymentSchema,
  PaymentQuerySchema,
  VoidPaymentSchema,
} from '@workspace/shared';

export class PaymentQueryDto extends createZodDto(PaymentQuerySchema) {}
export class CreatePaymentDto extends createZodDto(CreatePaymentSchema) {}
export class VoidPaymentDto extends createZodDto(VoidPaymentSchema) {}
