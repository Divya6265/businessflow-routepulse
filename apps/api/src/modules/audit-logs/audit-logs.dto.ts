import { createZodDto } from 'nestjs-zod';
import { AuditLogQuerySchema } from '@workspace/shared';

export class AuditLogQueryDto extends createZodDto(AuditLogQuerySchema) {}
