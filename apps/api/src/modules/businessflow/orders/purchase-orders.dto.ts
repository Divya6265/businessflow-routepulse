import { createZodDto } from 'nestjs-zod';
import {
  CreatePurchaseOrderSchema,
  PurchaseOrderQuerySchema,
  ReceivePurchaseOrderSchema,
  UpdatePurchaseOrderSchema,
} from '@workspace/shared';

export class PurchaseOrderQueryDto extends createZodDto(PurchaseOrderQuerySchema) {}
export class CreatePurchaseOrderDto extends createZodDto(CreatePurchaseOrderSchema) {}
export class UpdatePurchaseOrderDto extends createZodDto(UpdatePurchaseOrderSchema) {}
export class ReceivePurchaseOrderDto extends createZodDto(ReceivePurchaseOrderSchema) {}
