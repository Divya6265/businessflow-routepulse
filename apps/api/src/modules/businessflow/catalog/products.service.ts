import { Injectable } from '@nestjs/common';
import {
  normalizeMoneyString,
  type CatalogStatus,
  type CreateProductInput,
  type CreateVariantInput,
  type DeleteVariantInput,
  type PaginationMeta,
  type ProductDetail,
  type ProductQuery,
  type ProductSummary,
  type ProductType,
  type ProductVariantSummary,
  type UpdateProductInput,
  type UpdateVariantInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  categories,
  productVariants,
  products,
  purchaseOrderItems,
  purchaseOrders,
  salesOrderItems,
  salesOrders,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

function toVariantSummary(row: typeof productVariants.$inferSelect): ProductVariantSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    productId: row.productId,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode ?? null,
    attributes: (row.attributes ?? {}) as Record<string, string>,
    sellingPrice: row.sellingPrice,
    costPrice: row.costPrice,
    isDefault: row.isDefault,
    status: row.status as CatalogStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toProductSummary(
  product: typeof products.$inferSelect,
  categoryName: string | null,
  variants: ProductVariantSummary[],
): ProductSummary {
  const defaultVariant = variants.find((v) => v.isDefault && v.status === 'ACTIVE') ?? null;
  return {
    id: product.id,
    companyId: product.companyId,
    categoryId: product.categoryId ?? null,
    categoryName,
    name: product.name,
    description: product.description ?? null,
    productType: product.productType as ProductType,
    status: product.status as CatalogStatus,
    hasVariants: product.hasVariants,
    defaultVariant,
    variants,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async lockProductOrThrow(
    tx: DrizzleTx,
    companyId: string,
    productId: string,
  ): Promise<typeof products.$inferSelect> {
    const [locked] = await tx
      .select()
      .from(products)
      .where(
        and(eq(products.companyId, companyId), eq(products.id, productId), isNull(products.deletedAt)),
      )
      .for('update');

    if (!locked) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Product not found.');
    }
    return locked;
  }

  private async buildProductDetail(
    tx: DrizzleTx,
    companyId: string,
    product: typeof products.$inferSelect,
  ): Promise<ProductDetail> {
    let categoryName: string | null = null;
    if (product.categoryId) {
      const [cat] = await tx
        .select({ name: categories.name })
        .from(categories)
        .where(and(eq(categories.companyId, companyId), eq(categories.id, product.categoryId)))
        .limit(1);
      categoryName = cat?.name ?? null;
    }

    const variantRows = await tx
      .select()
      .from(productVariants)
      .where(
        and(
          eq(productVariants.companyId, companyId),
          eq(productVariants.productId, product.id),
          isNull(productVariants.deletedAt),
        ),
      )
      .orderBy(desc(productVariants.isDefault), asc(productVariants.name));

    return toProductSummary(product, categoryName, variantRows.map(toVariantSummary));
  }

  async list(
    companyId: string,
    query: ProductQuery,
  ): Promise<{ data: ProductSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(products.companyId, companyId), isNull(products.deletedAt)];

      if (query.status) {
        conditions.push(eq(products.status, query.status));
      }
      if (query.categoryId) {
        conditions.push(eq(products.categoryId, query.categoryId));
      }
      if (query.productType) {
        conditions.push(eq(products.productType, query.productType));
      }
      if (query.hasVariants !== undefined) {
        conditions.push(eq(products.hasVariants, query.hasVariants));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        const matchingVariantProducts = await tx
          .select({ productId: productVariants.productId })
          .from(productVariants)
          .where(
            and(
              eq(productVariants.companyId, companyId),
              isNull(productVariants.deletedAt),
              or(ilike(productVariants.sku, pattern), ilike(productVariants.name, pattern)),
            ),
          );
        const variantProductIds = Array.from(new Set(matchingVariantProducts.map((v) => v.productId)));

        if (variantProductIds.length > 0) {
          conditions.push(
            or(ilike(products.name, pattern), inArray(products.id, variantProductIds))!,
          );
        } else {
          conditions.push(ilike(products.name, pattern));
        }
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(products)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'name'
          ? products.name
          : query.sortBy === 'updated_at'
            ? products.updatedAt
            : products.createdAt;

      const productRows = await tx
        .select()
        .from(products)
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(products.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      if (productRows.length === 0) {
        return {
          data: [],
          meta: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
          },
        };
      }

      const productIds = productRows.map((p) => p.id);
      const categoryIds = Array.from(
        new Set(productRows.map((p) => p.categoryId).filter((id): id is string => Boolean(id))),
      );

      const catRows =
        categoryIds.length > 0
          ? await tx
              .select({ id: categories.id, name: categories.name })
              .from(categories)
              .where(and(eq(categories.companyId, companyId), inArray(categories.id, categoryIds)))
          : [];
      const catNameMap = new Map(catRows.map((c) => [c.id, c.name]));

      // Batched loading — zero N+1 queries
      const variantRows = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.companyId, companyId),
            inArray(productVariants.productId, productIds),
            isNull(productVariants.deletedAt),
          ),
        )
        .orderBy(desc(productVariants.isDefault), asc(productVariants.name));

      const variantsByProduct = new Map<string, ProductVariantSummary[]>();
      for (const variant of variantRows) {
        const list = variantsByProduct.get(variant.productId) ?? [];
        list.push(toVariantSummary(variant));
        variantsByProduct.set(variant.productId, list);
      }

      return {
        data: productRows.map((p) =>
          toProductSummary(
            p,
            p.categoryId ? (catNameMap.get(p.categoryId) ?? null) : null,
            variantsByProduct.get(p.id) ?? [],
          ),
        ),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<ProductDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [product] = await tx
        .select()
        .from(products)
        .where(
          and(eq(products.companyId, companyId), eq(products.id, id), isNull(products.deletedAt)),
        )
        .limit(1);

      if (!product) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Product not found.');
      }

      return this.buildProductDetail(tx, companyId, product);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateProductInput,
    ipAddress?: string | null,
  ): Promise<ProductDetail> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        if (input.categoryId) {
          const [cat] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(
              and(
                eq(categories.companyId, companyId),
                eq(categories.id, input.categoryId),
                eq(categories.status, 'ACTIVE'),
              ),
            )
            .limit(1);

          if (!cat) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active category not found.');
          }
        }

        const [createdProduct] = await tx
          .insert(products)
          .values({
            companyId,
            categoryId: input.categoryId ?? null,
            name: input.name,
            description: input.description ?? null,
            productType: input.productType,
            status: input.status,
            hasVariants: input.hasVariants,
          })
          .returning();

        if (!input.hasVariants) {
          await tx.insert(productVariants).values({
            companyId,
            productId: createdProduct.id,
            name: input.name,
            sku: input.sku!,
            barcode: input.barcode ?? null,
            attributes: {},
            sellingPrice: normalizeMoneyString(input.sellingPrice!),
            costPrice: normalizeMoneyString(input.costPrice!),
            isDefault: true,
            status: input.status,
          });
        } else {
          const variants = input.variants ?? [];
          await tx.insert(productVariants).values(
            variants.map((v) => ({
              companyId,
              productId: createdProduct.id,
              name: v.name,
              sku: v.sku,
              barcode: v.barcode ?? null,
              attributes: v.attributes ?? {},
              sellingPrice: normalizeMoneyString(v.sellingPrice),
              costPrice: normalizeMoneyString(v.costPrice),
              isDefault: v.isDefault,
              status: v.status,
            })),
          );
        }

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'product.created',
          entityType: 'product',
          entityId: createdProduct.id,
          newValues: {
            name: createdProduct.name,
            hasVariants: createdProduct.hasVariants,
            status: createdProduct.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildProductDetail(tx, companyId, createdProduct);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        if (pgErr.constraint === 'product_variants_product_default_uq') {
          throw new AppError(
            'DEFAULT_VARIANT_REQUIRED',
            409,
            'Exactly one active default variant is allowed per product.',
          );
        }
        throw new AppError('CONFLICT', 409, 'A product variant with this SKU already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateProductInput,
    ipAddress?: string | null,
  ): Promise<ProductDetail> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const existing = await this.lockProductOrThrow(tx, companyId, id);

        if (input.categoryId !== undefined && input.categoryId !== null) {
          const [cat] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(
              and(
                eq(categories.companyId, companyId),
                eq(categories.id, input.categoryId),
                eq(categories.status, 'ACTIVE'),
              ),
            )
            .limit(1);

          if (!cat) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active category not found.');
          }
        }

        const now = new Date();
        const [updated] = await tx
          .update(products)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.productType !== undefined ? { productType: input.productType } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            updatedAt: now,
          })
          .where(eq(products.id, id))
          .returning();

        // Sync single internal default variant for simple products
        if (!existing.hasVariants) {
          await tx
            .update(productVariants)
            .set({
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.sku !== undefined ? { sku: input.sku } : {}),
              ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
              ...(input.sellingPrice !== undefined
                ? { sellingPrice: normalizeMoneyString(input.sellingPrice) }
                : {}),
              ...(input.costPrice !== undefined
                ? { costPrice: normalizeMoneyString(input.costPrice) }
                : {}),
              ...(input.status !== undefined ? { status: input.status } : {}),
              updatedAt: now,
            })
            .where(
              and(
                eq(productVariants.companyId, companyId),
                eq(productVariants.productId, id),
                isNull(productVariants.deletedAt),
              ),
            );
        }

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'product.updated',
          entityType: 'product',
          entityId: id,
          oldValues: { name: existing.name, status: existing.status },
          newValues: { name: updated.name, status: updated.status },
          ipAddress: ipAddress ?? null,
        });

        return this.buildProductDetail(tx, companyId, updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A product variant with this SKU already exists.');
      }
      throw error;
    }
  }

  async delete(
    companyId: string,
    userId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<{ deleted: true }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const existing = await this.lockProductOrThrow(tx, companyId, id);

      const variants = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(and(eq(productVariants.companyId, companyId), eq(productVariants.productId, id)));

      const variantIds = variants.map((v) => v.id);
      if (variantIds.length > 0) {
        const [openPo] = await tx
          .select({ id: purchaseOrders.id })
          .from(purchaseOrderItems)
          .innerJoin(purchaseOrders, eq(purchaseOrderItems.purchaseOrderId, purchaseOrders.id))
          .where(
            and(
              eq(purchaseOrders.companyId, companyId),
              inArray(purchaseOrderItems.productVariantId, variantIds),
              inArray(purchaseOrders.status, ['DRAFT', 'CONFIRMED', 'PARTIALLY_RECEIVED']),
            ),
          )
          .limit(1);

        const [openSo] = await tx
          .select({ id: salesOrders.id })
          .from(salesOrderItems)
          .innerJoin(salesOrders, eq(salesOrderItems.salesOrderId, salesOrders.id))
          .where(
            and(
              eq(salesOrders.companyId, companyId),
              inArray(salesOrderItems.productVariantId, variantIds),
              inArray(salesOrders.status, [
                'DRAFT',
                'CONFIRMED',
                'PROCESSING',
                'PARTIALLY_DELIVERED',
              ]),
            ),
          )
          .limit(1);

        if (openPo || openSo) {
          throw new AppError(
            'CONFLICT',
            409,
            'Product cannot be deleted while referenced by open purchase or sales orders.',
          );
        }
      }

      const now = new Date();
      await tx
        .update(productVariants)
        .set({ deletedAt: now, status: 'INACTIVE', isDefault: false, updatedAt: now })
        .where(
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.productId, id),
            isNull(productVariants.deletedAt),
          ),
        );

      await tx
        .update(products)
        .set({ deletedAt: now, status: 'INACTIVE', updatedAt: now })
        .where(eq(products.id, id));

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'product.deleted',
        entityType: 'product',
        entityId: id,
        oldValues: { name: existing.name },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }

  async listVariants(companyId: string, productId: string): Promise<ProductVariantSummary[]> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [product] = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(eq(products.companyId, companyId), eq(products.id, productId), isNull(products.deletedAt)),
        )
        .limit(1);
      if (!product) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Product not found.');
      }

      const rows = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.productId, productId),
            isNull(productVariants.deletedAt),
          ),
        )
        .orderBy(desc(productVariants.isDefault), asc(productVariants.name));

      return rows.map(toVariantSummary);
    });
  }

  async createVariant(
    companyId: string,
    userId: string,
    productId: string,
    input: CreateVariantInput,
    ipAddress?: string | null,
  ): Promise<ProductVariantSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const product = await this.lockProductOrThrow(tx, companyId, productId);
        if (!product.hasVariants) {
          throw new AppError(
            'CONFLICT',
            409,
            'Cannot add variants to a simple product (hasVariants = false).',
          );
        }

        if (input.isDefault && input.status !== 'ACTIVE') {
          throw new AppError(
            'DEFAULT_VARIANT_REQUIRED',
            409,
            'An inactive variant cannot be marked as default.',
          );
        }

        const now = new Date();
        if (input.isDefault) {
          await tx
            .update(productVariants)
            .set({ isDefault: false, updatedAt: now })
            .where(
              and(
                eq(productVariants.companyId, companyId),
                eq(productVariants.productId, productId),
                eq(productVariants.isDefault, true),
                isNull(productVariants.deletedAt),
              ),
            );
        }

        const [created] = await tx
          .insert(productVariants)
          .values({
            companyId,
            productId,
            name: input.name,
            sku: input.sku,
            barcode: input.barcode ?? null,
            attributes: input.attributes ?? {},
            sellingPrice: normalizeMoneyString(input.sellingPrice),
            costPrice: normalizeMoneyString(input.costPrice),
            isDefault: input.isDefault,
            status: input.status,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'product_variant.created',
          entityType: 'product_variant',
          entityId: created.id,
          newValues: {
            productId,
            sku: created.sku,
            isDefault: created.isDefault,
            status: created.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return toVariantSummary(created);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A product variant with this SKU already exists.');
      }
      throw error;
    }
  }

  async setDefaultVariant(
    companyId: string,
    userId: string,
    productId: string,
    variantId: string,
    ipAddress?: string | null,
  ): Promise<ProductVariantSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const product = await this.lockProductOrThrow(tx, companyId, productId);
      if (!product.hasVariants) {
        throw new AppError(
          'CONFLICT',
          409,
          'Cannot switch default variant on a simple product (hasVariants = false).',
        );
      }

      const [target] = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.productId, productId),
            eq(productVariants.id, variantId),
            isNull(productVariants.deletedAt),
          ),
        )
        .limit(1);

      if (!target) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Variant not found.');
      }
      if (target.status !== 'ACTIVE') {
        throw new AppError(
          'DEFAULT_VARIANT_REQUIRED',
          409,
          'An inactive variant cannot be set as the default variant.',
        );
      }

      if (target.isDefault) {
        return toVariantSummary(target);
      }

      const now = new Date();
      // Clear previous default first so partial unique index never collides
      await tx
        .update(productVariants)
        .set({ isDefault: false, updatedAt: now })
        .where(
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.productId, productId),
            eq(productVariants.isDefault, true),
            isNull(productVariants.deletedAt),
          ),
        );

      const [updated] = await tx
        .update(productVariants)
        .set({ isDefault: true, updatedAt: now })
        .where(eq(productVariants.id, target.id))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'product_variant.default_changed',
        entityType: 'product_variant',
        entityId: target.id,
        newValues: { productId, sku: updated.sku },
        ipAddress: ipAddress ?? null,
      });

      return toVariantSummary(updated);
    });
  }

  async updateVariant(
    companyId: string,
    userId: string,
    productId: string,
    variantId: string,
    input: UpdateVariantInput,
    ipAddress?: string | null,
  ): Promise<ProductVariantSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const product = await this.lockProductOrThrow(tx, companyId, productId);
        if (!product.hasVariants) {
          throw new AppError(
            'CONFLICT',
            409,
            'Edit simple product details directly via PATCH /businessflow/products/:id.',
          );
        }

        const [target] = await tx
          .select()
          .from(productVariants)
          .where(
            and(
              eq(productVariants.companyId, companyId),
              eq(productVariants.productId, productId),
              eq(productVariants.id, variantId),
              isNull(productVariants.deletedAt),
            ),
          )
          .limit(1);

        if (!target) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Variant not found.');
        }

        const now = new Date();
        const deactivatingDefault = target.isDefault && input.status === 'INACTIVE';

        if (deactivatingDefault) {
          if (
            !input.replacementDefaultVariantId ||
            input.replacementDefaultVariantId === variantId
          ) {
            throw new AppError(
              'DEFAULT_VARIANT_REQUIRED',
              409,
              'Deactivating the default variant requires selecting an active replacementDefaultVariantId.',
            );
          }

          const [replacement] = await tx
            .select()
            .from(productVariants)
            .where(
              and(
                eq(productVariants.companyId, companyId),
                eq(productVariants.productId, productId),
                eq(productVariants.id, input.replacementDefaultVariantId),
                eq(productVariants.status, 'ACTIVE'),
                isNull(productVariants.deletedAt),
                ne(productVariants.id, variantId),
              ),
            )
            .limit(1);

          if (!replacement) {
            throw new AppError(
              'DEFAULT_VARIANT_REQUIRED',
              409,
              'Replacement default variant must be an active variant of the same product.',
            );
          }

          // Clear current default first, set replacement, then deactivate target
          await tx
            .update(productVariants)
            .set({ isDefault: false, status: 'INACTIVE', updatedAt: now })
            .where(eq(productVariants.id, target.id));

          await tx
            .update(productVariants)
            .set({ isDefault: true, updatedAt: now })
            .where(eq(productVariants.id, replacement.id));
        }

        const [updated] = await tx
          .update(productVariants)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.sku !== undefined ? { sku: input.sku } : {}),
            ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
            ...(input.attributes !== undefined ? { attributes: input.attributes } : {}),
            ...(input.sellingPrice !== undefined
              ? { sellingPrice: normalizeMoneyString(input.sellingPrice) }
              : {}),
            ...(input.costPrice !== undefined
              ? { costPrice: normalizeMoneyString(input.costPrice) }
              : {}),
            ...(input.status !== undefined && !deactivatingDefault ? { status: input.status } : {}),
            updatedAt: now,
          })
          .where(eq(productVariants.id, target.id))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'product_variant.updated',
          entityType: 'product_variant',
          entityId: updated.id,
          oldValues: { sku: target.sku, status: target.status, isDefault: target.isDefault },
          newValues: {
            sku: updated.sku,
            status: updated.status,
            isDefault: updated.isDefault,
            ...(deactivatingDefault
              ? { replacementDefaultVariantId: input.replacementDefaultVariantId }
              : {}),
          },
          ipAddress: ipAddress ?? null,
        });

        return toVariantSummary(updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A product variant with this SKU already exists.');
      }
      throw error;
    }
  }

  async deleteVariant(
    companyId: string,
    userId: string,
    productId: string,
    variantId: string,
    input: DeleteVariantInput,
    ipAddress?: string | null,
  ): Promise<{ deleted: true }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const product = await this.lockProductOrThrow(tx, companyId, productId);
      if (!product.hasVariants) {
        throw new AppError(
          'CONFLICT',
          409,
          'Cannot delete the internal default variant of a simple product.',
        );
      }

      const [target] = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.productId, productId),
            eq(productVariants.id, variantId),
            isNull(productVariants.deletedAt),
          ),
        )
        .limit(1);

      if (!target) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Variant not found.');
      }

      const now = new Date();
      if (target.isDefault) {
        if (
          !input.replacementDefaultVariantId ||
          input.replacementDefaultVariantId === variantId
        ) {
          throw new AppError(
            'DEFAULT_VARIANT_REQUIRED',
            409,
            'Deleting the default variant requires an active replacementDefaultVariantId.',
          );
        }

        const [replacement] = await tx
          .select()
          .from(productVariants)
          .where(
            and(
              eq(productVariants.companyId, companyId),
              eq(productVariants.productId, productId),
              eq(productVariants.id, input.replacementDefaultVariantId),
              eq(productVariants.status, 'ACTIVE'),
              isNull(productVariants.deletedAt),
              ne(productVariants.id, variantId),
            ),
          )
          .limit(1);

        if (!replacement) {
          throw new AppError(
            'DEFAULT_VARIANT_REQUIRED',
            409,
            'Replacement default variant must be an active variant of the same product.',
          );
        }

        await tx
          .update(productVariants)
          .set({ isDefault: false, status: 'INACTIVE', deletedAt: now, updatedAt: now })
          .where(eq(productVariants.id, target.id));

        await tx
          .update(productVariants)
          .set({ isDefault: true, updatedAt: now })
          .where(eq(productVariants.id, replacement.id));
      } else {
        await tx
          .update(productVariants)
          .set({ isDefault: false, status: 'INACTIVE', deletedAt: now, updatedAt: now })
          .where(eq(productVariants.id, target.id));
      }

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'product_variant.deleted',
        entityType: 'product_variant',
        entityId: target.id,
        oldValues: { productId, sku: target.sku, wasDefault: target.isDefault },
        newValues: target.isDefault
          ? { replacementDefaultVariantId: input.replacementDefaultVariantId }
          : undefined,
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
