import { createZodDto } from 'nestjs-zod';
import {
  AddRouteStopSchema,
  AssignRouteSchema,
  CreateRouteSchema,
  ReorderRouteStopsSchema,
  RouteQuerySchema,
  UpdateRouteSchema,
} from '@workspace/shared';

export class RouteQueryDto extends createZodDto(RouteQuerySchema) {}
export class CreateRouteDto extends createZodDto(CreateRouteSchema) {}
export class UpdateRouteDto extends createZodDto(UpdateRouteSchema) {}
export class AssignRouteDto extends createZodDto(AssignRouteSchema) {}
export class AddRouteStopDto extends createZodDto(AddRouteStopSchema) {}
export class ReorderRouteStopsDto extends createZodDto(ReorderRouteStopsSchema) {}
