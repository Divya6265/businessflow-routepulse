import { Injectable } from '@nestjs/common';
import type {
  CatalogStatus,
  CreateSupplierInput,
  PaginationMeta,
  SupplierQuery,
  SupplierSummary,
  UpdateSupplierInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { suppliers } from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

function toSupplierSummary(row: typeof suppliers.$inferSelect): SupplierSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    email: row.email ?? null,
    phone: row.phone ?? null,
    address: row.address ?? null,
    status: row.status as CatalogStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class SuppliersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async list(
    companyId: string,
    query: SupplierQuery,
  ): Promise<{ data: SupplierSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(suppliers.companyId, companyId), isNull(suppliers.deletedAt)];

      if (query.status) {
        conditions.push(eq(suppliers.status, query.status));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(suppliers.name, pattern),
            ilike(suppliers.email, pattern),
            ilike(suppliers.phone, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(suppliers)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'created_at'
          ? suppliers.createdAt
          : query.sortBy === 'updated_at'
            ? suppliers.updatedAt
            : suppliers.name;

      const rows = await tx
        .select()
        .from(suppliers)
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(suppliers.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(toSupplierSummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<SupplierSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(suppliers)
        .where(
          and(eq(suppliers.companyId, companyId), eq(suppliers.id, id), isNull(suppliers.deletedAt)),
        )
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Supplier not found.');
      }
      return toSupplierSummary(row);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateSupplierInput,
    ipAddress?: string | null,
  ): Promise<SupplierSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [created] = await tx
        .insert(suppliers)
        .values({
          companyId,
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          address: input.address ?? null,
          status: input.status,
        })
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'supplier.created',
        entityType: 'supplier',
        entityId: created.id,
        newValues: { name: created.name, email: created.email, status: created.status },
        ipAddress: ipAddress ?? null,
      });

      return toSupplierSummary(created);
    });
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateSupplierInput,
    ipAddress?: string | null,
  ): Promise<SupplierSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(suppliers)
        .where(
          and(eq(suppliers.companyId, companyId), eq(suppliers.id, id), isNull(suppliers.deletedAt)),
        )
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Supplier not found.');
      }

      const [updated] = await tx
        .update(suppliers)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(suppliers.companyId, companyId), eq(suppliers.id, id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'supplier.updated',
        entityType: 'supplier',
        entityId: updated.id,
        oldValues: { name: existing.name, status: existing.status },
        newValues: { name: updated.name, status: updated.status },
        ipAddress: ipAddress ?? null,
      });

      return toSupplierSummary(updated);
    });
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
        .from(suppliers)
        .where(
          and(eq(suppliers.companyId, companyId), eq(suppliers.id, id), isNull(suppliers.deletedAt)),
        )
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Supplier not found.');
      }

      const now = new Date();
      await tx
        .update(suppliers)
        .set({ deletedAt: now, status: 'INACTIVE', updatedAt: now })
        .where(and(eq(suppliers.companyId, companyId), eq(suppliers.id, id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'supplier.deleted',
        entityType: 'supplier',
        entityId: id,
        oldValues: { name: existing.name, status: existing.status },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
