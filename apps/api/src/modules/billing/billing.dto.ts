import { createZodDto } from 'nestjs-zod';
import {
  ChangePlanSchema,
  CreateRazorpayOrderSchema,
  VerifyRazorpayPaymentSchema,
} from '@workspace/shared';

export class ChangePlanDto extends createZodDto(ChangePlanSchema) {}
export class CreateRazorpayOrderDto extends createZodDto(CreateRazorpayOrderSchema) {}
export class VerifyRazorpayPaymentDto extends createZodDto(VerifyRazorpayPaymentSchema) {}
