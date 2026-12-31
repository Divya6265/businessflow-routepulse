import { createZodDto } from 'nestjs-zod';
import { NotificationQuerySchema } from '@workspace/shared';

export class NotificationQueryDto extends createZodDto(NotificationQuerySchema) {}
