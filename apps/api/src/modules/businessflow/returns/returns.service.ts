import { randomBytes } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import {
  formatMinorUnitsToMoney,
  parseMoneyToMinorUnits,
  RETURN_ELIGIBLE_SO_STATUSES,
  type CreateSalesReturnInput,
  type PaginationMeta,
  type ReceiveSalesReturnInput,
  type RefundMethod,
  type RefundSalesReturnInput,
  type RejectSalesReturnInput,
  type ReturnReason,
  type ReturnStatus,
  type SalesReturnDetail,
  type SalesReturnItemSummary,
  type SalesReturnQuery,
  type SalesReturnSummary,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  salesOrderItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
  warehouses,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { InventoryService } from '../inventory/inventory.service';

const ELIGIBLE_SO_STATUS_SET = new Set<string>(RETURN_ELIGIBLE_SO_STATUSES);
const ALLOCATING_RETURN_STATUSES: ReturnStatus[] = ['REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED'];
const CANCELLABLE_RETURN_STATUSES = new Set<string>(['REQUESTED', 'APPROVED']);

function generateReturnNumber(): string {
  const compactDate = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `RMA-${compactDate}-${suffix}`;
}

@Injectable()
export class ReturnsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly idempotencyService: IdempotencyService,
    private readonly auditLogsService: AuditLogsService,
    private readonly inventoryService: InventoryService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async lockReturn(tx: DrizzleTx, companyId: string, returnId: string) {
    const [row] = await tx
      .select()
      .from(salesReturns)
      .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)))
      .for('update');

    if (!row) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales return not found.');
    }
    return row;
  }

  private async hydrateSummaries(
    tx: DrizzleTx,
    companyId: string,
    rows: (typeof salesReturns.$inferSelect)[],
  ): Promise<SalesReturnSummary[]> {
    if (rows.length === 0) return [];

    const returnIds = rows.map((r) => r.id);
    const soIds = [...new Set(rows.map((r) => r.salesOrderId))];
    const customerIds = [...new Set(rows.map((r) => r.customerId))];
    const warehouseIds = [...new Set(rows.map((r) => r.warehouseId))];

    const [soRows, customerRows, warehouseRows, itemTotals] = await Promise.all([
      tx
        .select({ id: salesOrders.id, orderNumber: salesOrders.orderNumber })
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), inArray(salesOrders.id, soIds))),
      tx
        .select({ id: customers.id, name: customers.name })
        .from(customers)
        .where(and(eq(customers.companyId, companyId), inArray(customers.id, customerIds))),
      tx
        .select({ id: warehouses.id, name: warehouses.name })
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), inArray(warehouses.id, warehouseIds))),
      tx
        .select({
          salesReturnId: salesReturnItems.salesReturnId,
          itemCount: sql<number>`count(*)::int`,
          totalQuantity: sql<number>`coalesce(sum(${salesReturnItems.quantity}), 0)::int`,
        })
        .from(salesReturnItems)
        .where(
          and(
            eq(salesReturnItems.companyId, companyId),
            inArray(salesReturnItems.salesReturnId, returnIds),
          ),
        )
        .groupBy(salesReturnItems.salesReturnId),
    ]);

    const soMap = new Map(soRows.map((s) => [s.id, s.orderNumber]));
    const customerMap = new Map(customerRows.map((c) => [c.id, c.name]));
    const warehouseMap = new Map(warehouseRows.map((w) => [w.id, w.name]));
    const totalsMap = new Map(itemTotals.map((t) => [t.salesReturnId, t]));

    return rows.map((row) => {
      const totals = totalsMap.get(row.id);
      return {
        id: row.id,
        companyId: row.companyId,
        returnNumber: row.returnNumber,
        salesOrderId: row.salesOrderId,
        salesOrderNumber: soMap.get(row.salesOrderId) ?? '',
        customerId: row.customerId,
        customerName: customerMap.get(row.customerId) ?? '',
        warehouseId: row.warehouseId,
        warehouseName: warehouseMap.get(row.warehouseId) ?? '',
        status: row.status as ReturnStatus,
        reason: row.reason as ReturnReason,
        notes: row.notes ?? null,
        refundAmount: row.refundAmount,
        refundMethod: (row.refundMethod as RefundMethod | null) ?? null,
        refundReference: row.refundReference ?? null,
        itemCount: totals?.itemCount ?? 0,
        totalQuantity: totals?.totalQuantity ?? 0,
        requestedAt: row.requestedAt.toISOString(),
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
        refundedAt: row.refundedAt ? row.refundedAt.toISOString() : null,
        createdBy: row.createdBy ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  private async buildDetail(
    tx: DrizzleTx,
    companyId: string,
    row: typeof salesReturns.$inferSelect,
  ): Promise<SalesReturnDetail> {
    const [summary] = await this.hydrateSummaries(tx, companyId, [row]);
    const itemRows = await tx
      .select()
      .from(salesReturnItems)
      .where(
        and(
          eq(salesReturnItems.companyId, companyId),
          eq(salesReturnItems.salesReturnId, row.id),
        ),
      )
      .orderBy(asc(salesReturnItems.createdAt));

    const items: SalesReturnItemSummary[] = itemRows.map((item) => ({
      id: item.id,
      salesReturnId: item.salesReturnId,
      salesOrderItemId: item.salesOrderItemId,
      productVariantId: item.productVariantId,
      productNameSnapshot: item.productNameSnapshot,
      skuSnapshot: item.skuSnapshot,
      quantity: item.quantity,
      unitPriceSnapshot: item.unitPriceSnapshot,
      lineTotal: item.lineTotal,
      restock: item.restock,
    }));

    return { ...summary!, items };
  }

  async list(
    companyId: string,
    query: SalesReturnQuery,
  ): Promise<{ data: SalesReturnSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(salesReturns.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(salesReturns.status, query.status));
      }
      if (query.salesOrderId) {
        conditions.push(eq(salesReturns.salesOrderId, query.salesOrderId));
      }
      if (query.customerId) {
        conditions.push(eq(salesReturns.customerId, query.customerId));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(ilike(salesReturns.returnNumber, pattern), ilike(salesReturns.refundReference, pattern))!,
        );
      }

      const sortColumn =
        query.sortBy === 'return_number'
          ? salesReturns.returnNumber
          : query.sortBy === 'status'
            ? salesReturns.status
            : query.sortBy === 'refund_amount'
              ? salesReturns.refundAmount
              : salesReturns.createdAt;
      const orderExpr = query.order === 'asc' ? asc(sortColumn) : desc(sortColumn);

      const whereClause = and(...conditions);
      const [countRow] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(salesReturns)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(salesReturns)
        .where(whereClause)
        .orderBy(orderExpr, desc(salesReturns.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const data = await this.hydrateSummaries(tx, companyId, rows);
      const total = countRow?.total ?? 0;

      return {
        data,
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, returnId: string): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(salesReturns)
        .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)));
      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales return not found.');
      }
      return this.buildDetail(tx, companyId, row);
    });
  }

  async create(
    companyId: string,
    actorUserId: string,
    input: CreateSalesReturnInput,
    idempotencyKey?: string,
    ipAddress?: string | null,
  ): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const result = await this.idempotencyService.execute({
        tx,
        companyId,
        endpoint: 'POST /api/v1/businessflow/returns',
        idempotencyKey,
        requestPayload: input,
        statusCode: 201,
        execute: async () => {
          const [so] = await tx
            .select()
            .from(salesOrders)
            .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, input.salesOrderId)))
            .for('update');

          if (!so) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
          }
          if (!ELIGIBLE_SO_STATUS_SET.has(so.status)) {
            throw new AppError(
              'VALIDATION_ERROR',
              422,
              `Sales order ${so.orderNumber} is not eligible for return while status is ${so.status}.`,
            );
          }

          const targetWarehouseId = input.warehouseId ?? so.warehouseId;
          const [warehouse] = await tx
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, targetWarehouseId)));
          if (!warehouse) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Return warehouse not found.');
          }

          const soItems = await tx
            .select()
            .from(salesOrderItems)
            .where(
              and(
                eq(salesOrderItems.companyId, companyId),
                eq(salesOrderItems.salesOrderId, so.id),
              ),
            );
          const soItemMap = new Map(soItems.map((i) => [i.id, i]));

          const alreadyReturnedRows = await tx
            .select({
              salesOrderItemId: salesReturnItems.salesOrderItemId,
              qty: sql<number>`coalesce(sum(${salesReturnItems.quantity}), 0)::int`,
            })
            .from(salesReturnItems)
            .innerJoin(
              salesReturns,
              and(
                eq(salesReturns.companyId, salesReturnItems.companyId),
                eq(salesReturns.id, salesReturnItems.salesReturnId),
              ),
            )
            .where(
              and(
                eq(salesReturns.companyId, companyId),
                eq(salesReturns.salesOrderId, so.id),
                inArray(salesReturns.status, ALLOCATING_RETURN_STATUSES),
              ),
            )
            .groupBy(salesReturnItems.salesOrderItemId);

          const returnedMap = new Map(alreadyReturnedRows.map((r) => [r.salesOrderItemId, r.qty]));

          let totalRefundMinor = 0n;
          const itemPayloads: Array<{
            salesOrderItemId: string;
            productVariantId: string;
            productNameSnapshot: string;
            skuSnapshot: string;
            quantity: number;
            unitPriceSnapshot: string;
            lineTotal: string;
            restock: boolean;
          }> = [];

          for (const reqItem of input.items) {
            const soItem = soItemMap.get(reqItem.salesOrderItemId);
            if (!soItem) {
              throw new AppError(
                'RESOURCE_NOT_FOUND',
                404,
                'Sales order item does not belong to this sales order.',
              );
            }
            const already = returnedMap.get(soItem.id) ?? 0;
            const remaining = soItem.quantity - already;
            if (reqItem.quantity > remaining) {
              throw new AppError(
                'VALIDATION_ERROR',
                422,
                `Return quantity for ${soItem.skuSnapshot} exceeds remaining returnable quantity (${remaining}).`,
              );
            }

            const unitMinor = parseMoneyToMinorUnits(soItem.unitPrice);
            const lineMinor = unitMinor * BigInt(reqItem.quantity);
            totalRefundMinor += lineMinor;

            itemPayloads.push({
              salesOrderItemId: soItem.id,
              productVariantId: soItem.productVariantId,
              productNameSnapshot: soItem.productNameSnapshot,
              skuSnapshot: soItem.skuSnapshot,
              quantity: reqItem.quantity,
              unitPriceSnapshot: formatMinorUnitsToMoney(unitMinor),
              lineTotal: formatMinorUnitsToMoney(lineMinor),
              restock: reqItem.restock ?? true,
            });
          }

          const [created] = await tx
            .insert(salesReturns)
            .values({
              companyId,
              returnNumber: generateReturnNumber(),
              salesOrderId: so.id,
              customerId: so.customerId,
              warehouseId: targetWarehouseId,
              status: 'REQUESTED',
              reason: input.reason,
              notes: input.notes ?? null,
              refundAmount: formatMinorUnitsToMoney(totalRefundMinor),
              createdBy: actorUserId,
            })
            .returning();

          await tx.insert(salesReturnItems).values(
            itemPayloads.map((p) => ({
              companyId,
              salesReturnId: created!.id,
              ...p,
            })),
          );

          await this.auditLogsService.record(tx, {
            companyId,
            userId: actorUserId,
            action: 'sales.return.created',
            entityType: 'sales_return',
            entityId: created!.id,
            newValues: {
              returnNumber: created!.returnNumber,
              salesOrderId: so.id,
              reason: input.reason,
              refundAmount: created!.refundAmount,
            },
            ipAddress,
          });

          return this.buildDetail(tx, companyId, created!);
        },
      });
      return result.data;
    });
  }

  async approve(
    companyId: string,
    actorUserId: string,
    returnId: string,
    ipAddress?: string | null,
  ): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const row = await this.lockReturn(tx, companyId, returnId);
      if (row.status !== 'REQUESTED') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Only REQUESTED returns can be approved (current status: ${row.status}).`,
        );
      }
      const [updated] = await tx
        .update(salesReturns)
        .set({ status: 'APPROVED', approvedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'sales.return.approved',
        entityType: 'sales_return',
        entityId: returnId,
        oldValues: { status: row.status },
        newValues: { status: 'APPROVED' },
        ipAddress,
      });

      await this.notificationsService?.createInTx(tx, {
        companyId,
        userId: row.createdBy ?? actorUserId,
        title: `RMA ${updated!.returnNumber} approved`,
        message: `Return request ${updated!.returnNumber} has been approved and is ready to receive.`,
        type: 'SUCCESS',
        linkHref: `/businessflow/returns/${returnId}`,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async reject(
    companyId: string,
    actorUserId: string,
    returnId: string,
    input: RejectSalesReturnInput,
    ipAddress?: string | null,
  ): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const row = await this.lockReturn(tx, companyId, returnId);
      if (row.status !== 'REQUESTED') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Only REQUESTED returns can be rejected (current status: ${row.status}).`,
        );
      }
      const [updated] = await tx
        .update(salesReturns)
        .set({
          status: 'REJECTED',
          notes: input.reason ? `${row.notes ? `${row.notes}\n` : ''}Rejected: ${input.reason}` : row.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'sales.return.rejected',
        entityType: 'sales_return',
        entityId: returnId,
        oldValues: { status: row.status },
        newValues: { status: 'REJECTED', reason: input.reason ?? null },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async cancel(
    companyId: string,
    actorUserId: string,
    returnId: string,
    ipAddress?: string | null,
  ): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const row = await this.lockReturn(tx, companyId, returnId);
      if (!CANCELLABLE_RETURN_STATUSES.has(row.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Return cannot be cancelled while status is ${row.status}.`,
        );
      }
      const [updated] = await tx
        .update(salesReturns)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'sales.return.cancelled',
        entityType: 'sales_return',
        entityId: returnId,
        oldValues: { status: row.status },
        newValues: { status: 'CANCELLED' },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async receive(
    companyId: string,
    actorUserId: string,
    returnId: string,
    input: ReceiveSalesReturnInput,
    ipAddress?: string | null,
  ): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const row = await this.lockReturn(tx, companyId, returnId);
      if (row.status !== 'APPROVED') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Only APPROVED returns can be received (current status: ${row.status}).`,
        );
      }

      const targetWarehouseId = input.warehouseId ?? row.warehouseId;
      const items = await tx
        .select()
        .from(salesReturnItems)
        .where(
          and(
            eq(salesReturnItems.companyId, companyId),
            eq(salesReturnItems.salesReturnId, returnId),
          ),
        );

      const restockItems = items
        .filter((i) => i.restock)
        .map((i) => ({ productVariantId: i.productVariantId, quantity: i.quantity }));

      if (restockItems.length > 0) {
        await this.inventoryService.returnStockInTx(tx, {
          companyId,
          userId: actorUserId,
          warehouseId: targetWarehouseId,
          items: restockItems,
          referenceType: 'SALES_RETURN',
          referenceId: returnId,
          notes: input.notes ?? `RMA ${row.returnNumber} received`,
        });
      }

      const [updated] = await tx
        .update(salesReturns)
        .set({
          status: 'RECEIVED',
          warehouseId: targetWarehouseId,
          receivedAt: new Date(),
          notes: input.notes !== undefined ? input.notes : row.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'sales.return.received',
        entityType: 'sales_return',
        entityId: returnId,
        oldValues: { status: row.status },
        newValues: {
          status: 'RECEIVED',
          warehouseId: targetWarehouseId,
          restockedItems: restockItems.length,
        },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async refund(
    companyId: string,
    actorUserId: string,
    returnId: string,
    input: RefundSalesReturnInput,
    idempotencyKey?: string,
    ipAddress?: string | null,
  ): Promise<SalesReturnDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const result = await this.idempotencyService.execute({
        tx,
        companyId,
        endpoint: `POST /api/v1/businessflow/returns/${returnId}/refund`,
        idempotencyKey,
        requestPayload: input,
        statusCode: 200,
        execute: async () => {
          const row = await this.lockReturn(tx, companyId, returnId);
          if (row.status !== 'RECEIVED') {
            throw new AppError(
              'VALIDATION_ERROR',
              422,
              `Only RECEIVED returns can be refunded (current status: ${row.status}).`,
            );
          }

          const maxRefundMinor = parseMoneyToMinorUnits(row.refundAmount);
          const actualRefundMinor = input.refundAmount
            ? parseMoneyToMinorUnits(input.refundAmount)
            : maxRefundMinor;

          if (actualRefundMinor > maxRefundMinor) {
            throw new AppError(
              'VALIDATION_ERROR',
              422,
              `Refund amount cannot exceed return value (${row.refundAmount}).`,
            );
          }

          const [updated] = await tx
            .update(salesReturns)
            .set({
              status: 'REFUNDED',
              refundAmount: formatMinorUnitsToMoney(actualRefundMinor),
              refundMethod: input.refundMethod,
              refundReference: input.refundReference ?? null,
              refundedAt: new Date(),
              notes: input.notes !== undefined ? input.notes : row.notes,
              updatedAt: new Date(),
            })
            .where(and(eq(salesReturns.companyId, companyId), eq(salesReturns.id, returnId)))
            .returning();

          await this.auditLogsService.record(tx, {
            companyId,
            userId: actorUserId,
            action: 'sales.return.refunded',
            entityType: 'sales_return',
            entityId: returnId,
            oldValues: { status: row.status, refundAmount: row.refundAmount },
            newValues: {
              status: 'REFUNDED',
              refundAmount: updated!.refundAmount,
              refundMethod: input.refundMethod,
              refundReference: input.refundReference ?? null,
            },
            ipAddress,
          });

          await this.notificationsService?.createInTx(tx, {
            companyId,
            userId: row.createdBy ?? actorUserId,
            title: `Refund issued for ${updated!.returnNumber}`,
            message: `Refund of $${updated!.refundAmount} via ${input.refundMethod} has been recorded.`,
            type: 'SUCCESS',
            linkHref: `/businessflow/returns/${returnId}`,
          });

          return this.buildDetail(tx, companyId, updated!);
        },
      });
      return result.data;
    });
  }
}
