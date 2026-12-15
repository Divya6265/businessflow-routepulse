import { z } from 'zod';
import { CatalogStatusSchema, ProductTypeSchema } from '../common/enums';
import { MoneyStringSchema } from '../common/money';
import { PaginationQuerySchema } from '../common/pagination.schema';

// Categories
export const CategoryQuerySchema = PaginationQuerySchema.extend({
  status: CatalogStatusSchema.optional(),
  parentId: z.string().uuid().optional(),
  sortBy: z.enum(['name', 'created_at', 'updated_at']).default('name'),
});
export type CategoryQuery = z.infer<typeof CategoryQuerySchema>;

export const CreateCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(120),
  description: z.string().trim().max(500).nullable().optional(),
  parentId: z.string().uuid('Invalid parent category ID').nullable().optional(),
  status: CatalogStatusSchema.default('ACTIVE'),
});
export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;

export const UpdateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    parentId: z.string().uuid('Invalid parent category ID').nullable().optional(),
    status: CatalogStatusSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.description !== undefined ||
      v.parentId !== undefined ||
      v.status !== undefined,
    { message: 'At least one category field must be provided' },
  );
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;

export const CategorySummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  parentId: z.string().uuid().nullable(),
  status: CatalogStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CategorySummary = z.infer<typeof CategorySummarySchema>;

// Products & Variants
export const VariantAttributesSchema = z
  .record(z.string().trim().min(1).max(64), z.string().trim().min(1).max(120))
  .default({});
export type VariantAttributes = z.infer<typeof VariantAttributesSchema>;

export const CreateProductVariantInputSchema = z.object({
  name: z.string().trim().min(1, 'Variant name is required').max(120),
  sku: z.string().trim().min(1, 'SKU is required').max(80),
  barcode: z.string().trim().max(80).nullable().optional(),
  attributes: VariantAttributesSchema.optional(),
  sellingPrice: MoneyStringSchema,
  costPrice: MoneyStringSchema,
  isDefault: z.boolean().default(false),
  status: CatalogStatusSchema.default('ACTIVE'),
});
export type CreateProductVariantInput = z.infer<typeof CreateProductVariantInputSchema>;

export const CreateProductSchema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required').max(160),
    description: z.string().trim().max(1000).nullable().optional(),
    categoryId: z.string().uuid('Invalid category ID').nullable().optional(),
    productType: ProductTypeSchema.default('STOCKED'),
    status: CatalogStatusSchema.default('ACTIVE'),
    hasVariants: z.boolean(),
    sku: z.string().trim().min(1).max(80).optional(),
    barcode: z.string().trim().max(80).nullable().optional(),
    sellingPrice: MoneyStringSchema.optional(),
    costPrice: MoneyStringSchema.optional(),
    variants: z.array(CreateProductVariantInputSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.hasVariants) {
      if (!data.sku) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sku'],
          message: 'SKU is required for products without custom variants',
        });
      }
      if (!data.sellingPrice) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sellingPrice'],
          message: 'Selling price is required for simple products',
        });
      }
      if (!data.costPrice) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['costPrice'],
          message: 'Cost price is required for simple products',
        });
      }
      if (data.variants && data.variants.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['variants'],
          message: 'Simple products manage an internal default variant automatically',
        });
      }
      return;
    }

    const variants = data.variants ?? [];
    if (variants.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['variants'],
        message: 'At least one variant is required when hasVariants is true',
      });
      return;
    }

    const seenSkus = new Set<string>();
    let activeDefaultCount = 0;

    variants.forEach((variant, index) => {
      const normalizedSku = variant.sku.trim();
      if (seenSkus.has(normalizedSku)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['variants', index, 'sku'],
          message: `Duplicate SKU "${normalizedSku}" within product`,
        });
      }
      seenSkus.add(normalizedSku);

      if (variant.isDefault && variant.status !== 'ACTIVE') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['variants', index, 'isDefault'],
          message: 'An inactive variant cannot be the default variant',
        });
      }

      if (variant.isDefault && variant.status === 'ACTIVE') {
        activeDefaultCount += 1;
      }
    });

    if (activeDefaultCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['variants'],
        message: 'Exactly one active variant must be marked as default',
      });
    }
  });
export type CreateProductInput = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    categoryId: z.string().uuid('Invalid category ID').nullable().optional(),
    productType: ProductTypeSchema.optional(),
    status: CatalogStatusSchema.optional(),
    sku: z.string().trim().min(1).max(80).optional(),
    barcode: z.string().trim().max(80).nullable().optional(),
    sellingPrice: MoneyStringSchema.optional(),
    costPrice: MoneyStringSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.description !== undefined ||
      v.categoryId !== undefined ||
      v.productType !== undefined ||
      v.status !== undefined ||
      v.sku !== undefined ||
      v.barcode !== undefined ||
      v.sellingPrice !== undefined ||
      v.costPrice !== undefined,
    { message: 'At least one product field must be provided' },
  );
export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;

export const CreateVariantSchema = CreateProductVariantInputSchema;
export type CreateVariantInput = z.infer<typeof CreateVariantSchema>;

export const UpdateVariantSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    sku: z.string().trim().min(1).max(80).optional(),
    barcode: z.string().trim().max(80).nullable().optional(),
    attributes: VariantAttributesSchema.optional(),
    sellingPrice: MoneyStringSchema.optional(),
    costPrice: MoneyStringSchema.optional(),
    status: CatalogStatusSchema.optional(),
    replacementDefaultVariantId: z.string().uuid('Invalid replacement variant ID').optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.sku !== undefined ||
      v.barcode !== undefined ||
      v.attributes !== undefined ||
      v.sellingPrice !== undefined ||
      v.costPrice !== undefined ||
      v.status !== undefined,
    { message: 'At least one variant field must be provided' },
  );
export type UpdateVariantInput = z.infer<typeof UpdateVariantSchema>;

export const DeleteVariantSchema = z.object({
  replacementDefaultVariantId: z.string().uuid('Invalid replacement variant ID').optional(),
});
export type DeleteVariantInput = z.infer<typeof DeleteVariantSchema>;

export const SetDefaultVariantSchema = z.object({
  variantId: z.string().uuid('Invalid variant ID'),
});
export type SetDefaultVariantInput = z.infer<typeof SetDefaultVariantSchema>;

export const ProductQuerySchema = PaginationQuerySchema.extend({
  status: CatalogStatusSchema.optional(),
  categoryId: z.string().uuid().optional(),
  productType: ProductTypeSchema.optional(),
  hasVariants: z.coerce.boolean().optional(),
  sortBy: z.enum(['name', 'created_at', 'updated_at']).default('created_at'),
});
export type ProductQuery = z.infer<typeof ProductQuerySchema>;

export const ProductVariantSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  productId: z.string().uuid(),
  name: z.string(),
  sku: z.string(),
  barcode: z.string().nullable(),
  attributes: z.record(z.string(), z.string()),
  sellingPrice: z.string(),
  costPrice: z.string(),
  isDefault: z.boolean(),
  status: CatalogStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ProductVariantSummary = z.infer<typeof ProductVariantSummarySchema>;

export const ProductSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  categoryId: z.string().uuid().nullable(),
  categoryName: z.string().nullable(),
  name: z.string(),
  description: z.string().nullable(),
  productType: ProductTypeSchema,
  status: CatalogStatusSchema,
  hasVariants: z.boolean(),
  defaultVariant: ProductVariantSummarySchema.nullable(),
  variants: z.array(ProductVariantSummarySchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ProductSummary = z.infer<typeof ProductSummarySchema>;

export const ProductDetailSchema = ProductSummarySchema;
export type ProductDetail = z.infer<typeof ProductDetailSchema>;
