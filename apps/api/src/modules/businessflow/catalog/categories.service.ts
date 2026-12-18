import { Injectable } from '@nestjs/common';
import type {
  CatalogStatus,
  CategoryQuery,
  CategorySummary,
  CreateCategoryInput,
  PaginationMeta,
  UpdateCategoryInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import { categories, products } from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

function toCategorySummary(row: typeof categories.$inferSelect): CategorySummary {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    description: row.description ?? null,
    parentId: row.parentId ?? null,
    status: row.status as CatalogStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async assertNoCycle(
    tx: DrizzleTx,
    companyId: string,
    categoryId: string,
    nextParentId: string,
  ): Promise<void> {
    if (nextParentId === categoryId) {
      throw new AppError('VALIDATION_ERROR', 422, 'A category cannot be its own parent.');
    }

    const visited = new Set<string>([categoryId]);
    let currentId: string | null = nextParentId;

    while (currentId) {
      if (visited.has(currentId)) {
        throw new AppError('VALIDATION_ERROR', 422, 'Category hierarchy cycle detected.');
      }
      visited.add(currentId);

      const [parentRow] = await tx
        .select({ parentId: categories.parentId })
        .from(categories)
        .where(and(eq(categories.companyId, companyId), eq(categories.id, currentId)))
        .limit(1);

      if (!parentRow) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Parent category not found.');
      }
      currentId = parentRow.parentId ?? null;
    }
  }

  async list(
    companyId: string,
    query: CategoryQuery,
  ): Promise<{ data: CategorySummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(categories.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(categories.status, query.status));
      }
      if (query.parentId) {
        conditions.push(eq(categories.parentId, query.parentId));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(or(ilike(categories.name, pattern), ilike(categories.description, pattern))!);
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(categories)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'created_at'
          ? categories.createdAt
          : query.sortBy === 'updated_at'
            ? categories.updatedAt
            : categories.name;

      const rows = await tx
        .select()
        .from(categories)
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(categories.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(toCategorySummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<CategorySummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(categories)
        .where(and(eq(categories.companyId, companyId), eq(categories.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Category not found.');
      }
      return toCategorySummary(row);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateCategoryInput,
    ipAddress?: string | null,
  ): Promise<CategorySummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        if (input.parentId) {
          const [parent] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(and(eq(categories.companyId, companyId), eq(categories.id, input.parentId)))
            .limit(1);

          if (!parent) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Parent category not found.');
          }
        }

        const [created] = await tx
          .insert(categories)
          .values({
            companyId,
            name: input.name,
            description: input.description ?? null,
            parentId: input.parentId ?? null,
            status: input.status,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'category.created',
          entityType: 'category',
          entityId: created.id,
          newValues: { name: created.name, parentId: created.parentId, status: created.status },
          ipAddress: ipAddress ?? null,
        });

        return toCategorySummary(created);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A category with this name already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateCategoryInput,
    ipAddress?: string | null,
  ): Promise<CategorySummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(categories)
          .where(and(eq(categories.companyId, companyId), eq(categories.id, id)))
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Category not found.');
        }

        if (input.parentId !== undefined && input.parentId !== null) {
          await this.assertNoCycle(tx, companyId, id, input.parentId);
        }

        const [updated] = await tx
          .update(categories)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(categories.companyId, companyId), eq(categories.id, id)))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'category.updated',
          entityType: 'category',
          entityId: updated.id,
          oldValues: {
            name: existing.name,
            parentId: existing.parentId,
            status: existing.status,
          },
          newValues: {
            name: updated.name,
            parentId: updated.parentId,
            status: updated.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return toCategorySummary(updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A category with this name already exists.');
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
      const [existing] = await tx
        .select()
        .from(categories)
        .where(and(eq(categories.companyId, companyId), eq(categories.id, id)))
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Category not found.');
      }

      const [child] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.companyId, companyId), eq(categories.parentId, id)))
        .limit(1);

      if (child) {
        throw new AppError(
          'CONFLICT',
          409,
          'Category cannot be deleted while it has child categories.',
        );
      }

      const [productRef] = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.companyId, companyId),
            eq(products.categoryId, id),
            isNull(products.deletedAt),
          ),
        )
        .limit(1);

      if (productRef) {
        throw new AppError(
          'CONFLICT',
          409,
          'Category cannot be deleted while products are assigned to it. Deactivate it instead.',
        );
      }

      await tx
        .delete(categories)
        .where(and(eq(categories.companyId, companyId), eq(categories.id, id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'category.deleted',
        entityType: 'category',
        entityId: id,
        oldValues: { name: existing.name },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
