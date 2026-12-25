import { createZodDto } from 'nestjs-zod';
import { RoutePulseDashboardQuerySchema } from '@workspace/shared';

export class RoutePulseDashboardQueryDto extends createZodDto(RoutePulseDashboardQuerySchema) {}
