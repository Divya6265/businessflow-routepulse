import { Injectable, Optional } from '@nestjs/common';
import type {
  CatalogStatus,
  CreateWarehouseInput,
  PaginationMeta,
  UpdateWarehouseInput,
  WarehouseQuery,
  WarehouseSummary,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import {
  inventory,
  inventoryTransfers,
  purchaseOrders,
  salesOrders,
  stockMovements,
  warehouses,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { BillingService } from '../../billing/billing.service';

function toWarehouseSummary(row: typeof warehouses.$inferSelect): WarehouseSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    code: row.code,
    address: row.address ?? null,
    status: row.status as CatalogStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class WarehousesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly billingService?: BillingService,
  ) {}

  async list(
    companyId: string,
    query: WarehouseQuery,
  ): Promise<{ data: WarehouseSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(warehouses.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(warehouses.status, query.status));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(or(ilike(warehouses.name, pattern), ilike(warehouses.code, pattern))!);
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(warehouses)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'code'
          ? warehouses.code
          : query.sortBy === 'created_at'
            ? warehouses.createdAt
            : warehouses.name;

      const orderExpr = query.order === 'asc' ? asc(sortColumn) : desc(sortColumn);
      const offset = (query.page - 1) * query.limit;

      const rows = await tx
        .select()
        .from(warehouses)
        .where(whereClause)
        .orderBy(orderExpr, asc(warehouses.id))
        .limit(query.limit)
        .offset(offset);

      return {
        data: rows.map(toWarehouseSummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<WarehouseSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Warehouse not found.');
      }

      return toWarehouseSummary(row);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateWarehouseInput,
    ipAddress?: string | null,
  ): Promise<WarehouseSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        await this.billingService?.assertQuotaAvailable(tx, companyId, 'warehouses');
        const [created] = await tx
          .insert(warehouses)
          .values({
            companyId,
            name: input.name,
            code: input.code.toUpperCase(),
            address: input.address ?? null,
            status: input.status,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'warehouse.created',
          entityType: 'warehouse',
          entityId: created.id,
          newValues: { name: created.name, code: created.code, status: created.status },
          ipAddress: ipAddress ?? null,
        });

        return toWarehouseSummary(created);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          `Warehouse code "${input.code.toUpperCase()}" already exists in this company.`,
        );
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateWarehouseInput,
    ipAddress?: string | null,
  ): Promise<WarehouseSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(warehouses)
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)))
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Warehouse not found.');
        }

        const [updated] = await tx
          .update(warehouses)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.code !== undefined ? { code: input.code.toUpperCase() } : {}),
            ...(input.address !== undefined ? { address: input.address } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'warehouse.updated',
          entityType: 'warehouse',
          entityId: updated.id,
          oldValues: { name: existing.name, code: existing.code, status: existing.status },
          newValues: { name: updated.name, code: updated.code, status: updated.status },
          ipAddress: ipAddress ?? null,
        });

        return toWarehouseSummary(updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          'A warehouse with this code already exists in this company.',
        );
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
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)))
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Warehouse not found.');
      }

      const [invRef] = await tx
        .select({ id: inventory.id })
        .from(inventory)
        .where(and(eq(inventory.companyId, companyId), eq(inventory.warehouseId, id)))
        .limit(1);

      const [moveRef] = await tx
        .select({ id: stockMovements.id })
        .from(stockMovements)
        .where(and(eq(stockMovements.companyId, companyId), eq(stockMovements.warehouseId, id)))
        .limit(1);

      const [transferRef] = await tx
        .select({ id: inventoryTransfers.id })
        .from(inventoryTransfers)
        .where(
          and(
            eq(inventoryTransfers.companyId, companyId),
            or(
              eq(inventoryTransfers.sourceWarehouseId, id),
              eq(inventoryTransfers.destinationWarehouseId, id),
            ),
          ),
        )
        .limit(1);

      const [poRef] = await tx
        .select({ id: purchaseOrders.id })
        .from(purchaseOrders)
        .where(
          and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.defaultWarehouseId, id)),
        )
        .limit(1);

      const [soRef] = await tx
        .select({ id: salesOrders.id })
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.warehouseId, id)))
        .limit(1);

      if (invRef || moveRef || transferRef || poRef || soRef) {
        throw new AppError(
          'CONFLICT',
          409,
          'Warehouse cannot be deleted because it has inventory, movements, transfers, or orders. Deactivate it instead.',
        );
      }

      await tx
        .delete(warehouses)
        .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'warehouse.deleted',
        entityType: 'warehouse',
        entityId: id,
        oldValues: { name: existing.name, code: existing.code, status: existing.status },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
