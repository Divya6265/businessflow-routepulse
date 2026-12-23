import { createZodDto } from 'nestjs-zod';
import {
  AssignDeliverySchema,
  AttachDeliveryEvidenceSchema,
  CompleteDeliverySchema,
  CreateDeliverySchema,
  DeliveryQuerySchema,
  FailDeliverySchema,
  PresignDeliveryAttachmentSchema,
  ReturnDeliverySchema,
  UpdateDeliverySchema,
} from '@workspace/shared';

export class DeliveryQueryDto extends createZodDto(DeliveryQuerySchema) {}
export class CreateDeliveryDto extends createZodDto(CreateDeliverySchema) {}
export class UpdateDeliveryDto extends createZodDto(UpdateDeliverySchema) {}
export class AssignDeliveryDto extends createZodDto(AssignDeliverySchema) {}
export class CompleteDeliveryDto extends createZodDto(CompleteDeliverySchema) {}
export class FailDeliveryDto extends createZodDto(FailDeliverySchema) {}
export class ReturnDeliveryDto extends createZodDto(ReturnDeliverySchema) {}
export class PresignDeliveryAttachmentDto extends createZodDto(PresignDeliveryAttachmentSchema) {}
export class AttachDeliveryEvidenceDto extends createZodDto(AttachDeliveryEvidenceSchema) {}
