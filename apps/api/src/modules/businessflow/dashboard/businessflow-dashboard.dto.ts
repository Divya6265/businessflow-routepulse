import { createZodDto } from 'nestjs-zod';
import { BusinessFlowDashboardQuerySchema } from '@workspace/shared';

export class BusinessFlowDashboardQueryDto extends createZodDto(
  BusinessFlowDashboardQuerySchema,
) {}
