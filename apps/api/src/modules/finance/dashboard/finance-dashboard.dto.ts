import { FinanceDashboardQuerySchema } from '@workspace/shared';
import { createZodDto } from 'nestjs-zod';

export class FinanceDashboardQueryDto extends createZodDto(FinanceDashboardQuerySchema) {}
