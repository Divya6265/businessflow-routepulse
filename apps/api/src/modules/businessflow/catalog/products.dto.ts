import { createZodDto } from 'nestjs-zod';
import {
  CreateProductSchema,
  CreateVariantSchema,
  DeleteVariantSchema,
  ProductQuerySchema,
  SetDefaultVariantSchema,
  UpdateProductSchema,
  UpdateVariantSchema,
} from '@workspace/shared';

export class ProductQueryDto extends createZodDto(ProductQuerySchema) {}
export class CreateProductDto extends createZodDto(CreateProductSchema) {}
export class UpdateProductDto extends createZodDto(UpdateProductSchema) {}
export class CreateVariantDto extends createZodDto(CreateVariantSchema) {}
export class UpdateVariantDto extends createZodDto(UpdateVariantSchema) {}
export class DeleteVariantDto extends createZodDto(DeleteVariantSchema) {}
export class SetDefaultVariantDto extends createZodDto(SetDefaultVariantSchema) {}
