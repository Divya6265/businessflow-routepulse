import { Injectable } from '@nestjs/common';
import type {
  CatalogStatus,
  CreateCustomerInput,
  CustomerQuery,
  CustomerSummary,
  PaginationMeta,
  UpdateCustomerInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { customers } from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

function toCustomerSummary(row: typeof customers.$inferSelect): CustomerSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    email: row.email ?? null,
    phone: row.phone ?? null,
    billingAddress: row.billingAddress ?? null,
    shippingAddress: row.shippingAddress ?? null,
    status: row.status as CatalogStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async list(
    companyId: string,
    query: CustomerQuery,
  ): Promise<{ data: CustomerSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(customers.companyId, companyId), isNull(customers.deletedAt)];

      if (query.status) {
        conditions.push(eq(customers.status, query.status));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(customers.name, pattern),
            ilike(customers.email, pattern),
            ilike(customers.phone, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(customers)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'created_at'
          ? customers.createdAt
          : query.sortBy === 'updated_at'
            ? customers.updatedAt
            : customers.name;

      const rows = await tx
        .select()
        .from(customers)
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(customers.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(toCustomerSummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<CustomerSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(customers)
        .where(
          and(eq(customers.companyId, companyId), eq(customers.id, id), isNull(customers.deletedAt)),
        )
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Customer not found.');
      }
      return toCustomerSummary(row);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateCustomerInput,
    ipAddress?: string | null,
  ): Promise<CustomerSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [created] = await tx
        .insert(customers)
        .values({
          companyId,
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          billingAddress: input.billingAddress ?? null,
          shippingAddress: input.shippingAddress ?? null,
          status: input.status,
        })
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'customer.created',
        entityType: 'customer',
        entityId: created.id,
        newValues: { name: created.name, email: created.email, status: created.status },
        ipAddress: ipAddress ?? null,
      });

      return toCustomerSummary(created);
    });
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateCustomerInput,
    ipAddress?: string | null,
  ): Promise<CustomerSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(customers)
        .where(
          and(eq(customers.companyId, companyId), eq(customers.id, id), isNull(customers.deletedAt)),
        )
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Customer not found.');
      }

      const [updated] = await tx
        .update(customers)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.billingAddress !== undefined ? { billingAddress: input.billingAddress } : {}),
          ...(input.shippingAddress !== undefined ? { shippingAddress: input.shippingAddress } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(customers.companyId, companyId), eq(customers.id, id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'customer.updated',
        entityType: 'customer',
        entityId: updated.id,
        oldValues: { name: existing.name, status: existing.status },
        newValues: { name: updated.name, status: updated.status },
        ipAddress: ipAddress ?? null,
      });

      return toCustomerSummary(updated);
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
        .from(customers)
        .where(
          and(eq(customers.companyId, companyId), eq(customers.id, id), isNull(customers.deletedAt)),
        )
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Customer not found.');
      }

      const now = new Date();
      await tx
        .update(customers)
        .set({ deletedAt: now, status: 'INACTIVE', updatedAt: now })
        .where(and(eq(customers.companyId, companyId), eq(customers.id, id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'customer.deleted',
        entityType: 'customer',
        entityId: id,
        oldValues: { name: existing.name, status: existing.status },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
