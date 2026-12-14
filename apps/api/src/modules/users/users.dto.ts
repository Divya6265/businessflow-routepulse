import { createZodDto } from 'nestjs-zod';
import { ChangePasswordSchema, UpdateProfileSchema } from '@workspace/shared';

export class UpdateProfileDto extends createZodDto(UpdateProfileSchema) {}
export class ChangePasswordDto extends createZodDto(ChangePasswordSchema) {}
