import { createZodDto } from 'nestjs-zod';
import {
  CategoryQuerySchema,
  CreateCategorySchema,
  UpdateCategorySchema,
} from '@workspace/shared';

export class CategoryQueryDto extends createZodDto(CategoryQuerySchema) {}
export class CreateCategoryDto extends createZodDto(CreateCategorySchema) {}
export class UpdateCategoryDto extends createZodDto(UpdateCategorySchema) {}
