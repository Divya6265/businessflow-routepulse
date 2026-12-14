import { createZodDto } from 'nestjs-zod';
import {
  AssignRolePermissionsSchema,
  CreateRoleSchema,
  UpdateRoleSchema,
} from '@workspace/shared';

export class CreateRoleDto extends createZodDto(CreateRoleSchema) {}
export class UpdateRoleDto extends createZodDto(UpdateRoleSchema) {}
export class AssignRolePermissionsDto extends createZodDto(AssignRolePermissionsSchema) {}
