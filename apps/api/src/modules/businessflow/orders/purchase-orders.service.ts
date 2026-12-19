import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  calculateOrderHeaderTotals,
  type CreatePurchaseOrderInput,
  type PaginationMeta,
  type PurchaseOrderDetail,
  type PurchaseOrderItemSummary,
  type PurchaseOrderLineInput,
  type PurchaseOrderQuery,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
  type ReceivePurchaseOrderInput,
  type UpdatePurchaseOrderInput,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  productVariants,
  products,
  purchaseOrderItems,
  purchaseOrders,
  suppliers,
  warehouses,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { InventoryService } from '../inventory/inventory.service';

function generateOrderNumber(prefix: 'PO' | 'SO', orderDate: string): string {
  const compactDate = orderDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${compactDate}-${suffix}`;
}

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
    private readonly inventoryService: InventoryService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  private computeTotalsOrThrow(items: readonly PurchaseOrderLineInput[]) {
    try {
      return calculateOrderHeaderTotals(
        items.map((item) => ({
          quantity: item.quantity,
          unitAmount: item.unitCost,
          discountAmount: item.discountAmount ?? '0.00',
          taxAmount: item.taxAmount ?? '0.00',
        })),
      );
    } catch (error) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        error instanceof Error ? error.message : 'Invalid order monetary calculation.',
      );
    }
  }

  private async loadActiveVariants(
    tx: DrizzleTx,
    companyId: string,
    variantIds: readonly string[],
  ) {
    const uniqueIds = Array.from(new Set(variantIds));
    const rows = await tx
      .select({
        id: productVariants.id,
        name: productVariants.name,
        sku: productVariants.sku,
        productName: products.name,
        hasVariants: products.hasVariants,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(
        and(
          eq(productVariants.companyId, companyId),
          inArray(productVariants.id, uniqueIds),
          eq(productVariants.status, 'ACTIVE'),
          isNull(productVariants.deletedAt),
          eq(products.status, 'ACTIVE'),
          isNull(products.deletedAt),
        ),
      );

    if (rows.length !== uniqueIds.length) {
      throw new AppError(
        'RESOURCE_NOT_FOUND',
        404,
        'One or more active product variants were not found in this company.',
      );
    }
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async buildDetail(
    tx: DrizzleTx,
    companyId: string,
    order: typeof purchaseOrders.$inferSelect,
  ): Promise<PurchaseOrderDetail> {
    const [supplier] = await tx
      .select({ name: suppliers.name })
      .from(suppliers)
      .where(and(eq(suppliers.companyId, companyId), eq(suppliers.id, order.supplierId)))
      .limit(1);

    let defaultWarehouseName: string | null = null;
    if (order.defaultWarehouseId) {
      const [wh] = await tx
        .select({ name: warehouses.name })
        .from(warehouses)
        .where(
          and(eq(warehouses.companyId, companyId), eq(warehouses.id, order.defaultWarehouseId)),
        )
        .limit(1);
      defaultWarehouseName = wh?.name ?? null;
    }

    const itemRows = await tx
      .select({
        id: purchaseOrderItems.id,
        purchaseOrderId: purchaseOrderItems.purchaseOrderId,
        productVariantId: purchaseOrderItems.productVariantId,
        productNameSnapshot: purchaseOrderItems.productNameSnapshot,
        skuSnapshot: purchaseOrderItems.skuSnapshot,
        quantity: purchaseOrderItems.quantity,
        receivedQuantity: purchaseOrderItems.receivedQuantity,
        unitCost: purchaseOrderItems.unitCost,
        discountAmount: purchaseOrderItems.discountAmount,
        taxAmount: purchaseOrderItems.taxAmount,
        totalAmount: purchaseOrderItems.totalAmount,
        variantName: productVariants.name,
      })
      .from(purchaseOrderItems)
      .leftJoin(productVariants, eq(purchaseOrderItems.productVariantId, productVariants.id))
      .where(
        and(
          eq(purchaseOrderItems.companyId, companyId),
          eq(purchaseOrderItems.purchaseOrderId, order.id),
        ),
      )
      .orderBy(asc(purchaseOrderItems.createdAt), asc(purchaseOrderItems.id));

    const items: PurchaseOrderItemSummary[] = itemRows.map((item) => ({
      id: item.id,
      purchaseOrderId: item.purchaseOrderId,
      productVariantId: item.productVariantId,
      productNameSnapshot: item.productNameSnapshot,
      variantNameSnapshot: item.variantName ?? item.skuSnapshot,
      skuSnapshot: item.skuSnapshot,
      quantity: item.quantity,
      receivedQuantity: item.receivedQuantity,
      unitCost: item.unitCost,
      discountAmount: item.discountAmount,
      taxAmount: item.taxAmount,
      totalAmount: item.totalAmount,
    }));

    return {
      id: order.id,
      companyId: order.companyId,
      supplierId: order.supplierId,
      supplierName: supplier?.name ?? 'Unknown Supplier',
      defaultWarehouseId: order.defaultWarehouseId ?? null,
      defaultWarehouseName,
      orderNumber: order.orderNumber,
      orderDate: order.orderDate,
      expectedDate: order.expectedDate ?? null,
      status: order.status as PurchaseOrderStatus,
      subtotal: order.subtotal,
      taxAmount: order.taxAmount,
      discountAmount: order.discountAmount,
      totalAmount: order.totalAmount,
      notes: order.notes ?? null,
      createdBy: order.createdBy ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      items,
    };
  }

  async list(
    companyId: string,
    query: PurchaseOrderQuery,
  ): Promise<{ data: PurchaseOrderSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(purchaseOrders.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(purchaseOrders.status, query.status));
      }
      if (query.supplierId) {
        conditions.push(eq(purchaseOrders.supplierId, query.supplierId));
      }
      if (query.from) {
        conditions.push(gte(purchaseOrders.orderDate, query.from));
      }
      if (query.to) {
        conditions.push(lte(purchaseOrders.orderDate, query.to));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(ilike(purchaseOrders.orderNumber, pattern), ilike(suppliers.name, pattern))!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'order_date'
          ? purchaseOrders.orderDate
          : query.sortBy === 'order_number'
            ? purchaseOrders.orderNumber
            : purchaseOrders.createdAt;

      const rows = await tx
        .select({
          order: purchaseOrders,
          supplierName: suppliers.name,
          defaultWarehouseName: warehouses.name,
        })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
        .leftJoin(warehouses, eq(purchaseOrders.defaultWarehouseId, warehouses.id))
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(purchaseOrders.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(({ order, supplierName, defaultWarehouseName }) => ({
          id: order.id,
          companyId: order.companyId,
          supplierId: order.supplierId,
          supplierName,
          defaultWarehouseId: order.defaultWarehouseId ?? null,
          defaultWarehouseName: defaultWarehouseName ?? null,
          orderNumber: order.orderNumber,
          orderDate: order.orderDate,
          expectedDate: order.expectedDate ?? null,
          status: order.status as PurchaseOrderStatus,
          subtotal: order.subtotal,
          taxAmount: order.taxAmount,
          discountAmount: order.discountAmount,
          totalAmount: order.totalAmount,
          notes: order.notes ?? null,
          createdBy: order.createdBy ?? null,
          createdAt: order.createdAt.toISOString(),
          updatedAt: order.updatedAt.toISOString(),
        })),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<PurchaseOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [order] = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.id, id)))
        .limit(1);

      if (!order) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Purchase order not found.');
      }

      return this.buildDetail(tx, companyId, order);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreatePurchaseOrderInput,
    ipAddress?: string | null,
  ): Promise<PurchaseOrderDetail> {
    const calculated = this.computeTotalsOrThrow(input.items);

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [supplier] = await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(
            and(
              eq(suppliers.companyId, companyId),
              eq(suppliers.id, input.supplierId),
              eq(suppliers.status, 'ACTIVE'),
              isNull(suppliers.deletedAt),
            ),
          )
          .limit(1);

        if (!supplier) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active supplier not found.');
        }

        if (input.defaultWarehouseId) {
          const [wh] = await tx
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(
              and(
                eq(warehouses.companyId, companyId),
                eq(warehouses.id, input.defaultWarehouseId),
                eq(warehouses.status, 'ACTIVE'),
              ),
            )
            .limit(1);
          if (!wh) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active default warehouse not found.');
          }
        }

        const variantMap = await this.loadActiveVariants(
          tx,
          companyId,
          input.items.map((item) => item.productVariantId),
        );

        const orderNumber = input.orderNumber?.trim() || generateOrderNumber('PO', input.orderDate);

        const [createdOrder] = await tx
          .insert(purchaseOrders)
          .values({
            companyId,
            supplierId: input.supplierId,
            defaultWarehouseId: input.defaultWarehouseId ?? null,
            orderNumber,
            orderDate: input.orderDate,
            expectedDate: input.expectedDate ?? null,
            status: 'DRAFT',
            subtotal: calculated.subtotal,
            taxAmount: calculated.taxAmount,
            discountAmount: calculated.discountAmount,
            totalAmount: calculated.totalAmount,
            notes: input.notes ?? null,
            createdBy: userId,
          })
          .returning();

        await tx.insert(purchaseOrderItems).values(
          input.items.map((item, index) => {
            const variant = variantMap.get(item.productVariantId)!;
            const lineTotals = calculated.lines[index]!;
            const nameSnapshot = variant.hasVariants
              ? `${variant.productName} — ${variant.name}`.slice(0, 160)
              : variant.productName.slice(0, 160);

            return {
              companyId,
              purchaseOrderId: createdOrder.id,
              productVariantId: item.productVariantId,
              productNameSnapshot: nameSnapshot,
              skuSnapshot: variant.sku,
              quantity: item.quantity,
              receivedQuantity: 0,
              unitCost: item.unitCost,
              discountAmount: lineTotals.discountAmount,
              taxAmount: lineTotals.taxAmount,
              totalAmount: lineTotals.totalAmount,
            };
          }),
        );

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'purchase_order.created',
          entityType: 'purchase_order',
          entityId: createdOrder.id,
          newValues: {
            orderNumber: createdOrder.orderNumber,
            supplierId: createdOrder.supplierId,
            totalAmount: createdOrder.totalAmount,
            itemCount: input.items.length,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildDetail(tx, companyId, createdOrder);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A purchase order with this number already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdatePurchaseOrderInput,
    ipAddress?: string | null,
  ): Promise<PurchaseOrderDetail> {
    const calculated = input.items ? this.computeTotalsOrThrow(input.items) : null;

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.id, id)))
        .for('update');

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Purchase order not found.');
      }
      if (existing.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          'Only DRAFT purchase orders can be edited.',
        );
      }

      if (input.supplierId) {
        const [supplier] = await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(
            and(
              eq(suppliers.companyId, companyId),
              eq(suppliers.id, input.supplierId),
              eq(suppliers.status, 'ACTIVE'),
              isNull(suppliers.deletedAt),
            ),
          )
          .limit(1);
        if (!supplier) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active supplier not found.');
        }
      }

      if (input.defaultWarehouseId !== undefined && input.defaultWarehouseId !== null) {
        const [wh] = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.companyId, companyId),
              eq(warehouses.id, input.defaultWarehouseId),
              eq(warehouses.status, 'ACTIVE'),
            ),
          )
          .limit(1);
        if (!wh) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active default warehouse not found.');
        }
      }

      if (input.items && calculated) {
        const variantMap = await this.loadActiveVariants(
          tx,
          companyId,
          input.items.map((item) => item.productVariantId),
        );

        await tx
          .delete(purchaseOrderItems)
          .where(
            and(
              eq(purchaseOrderItems.companyId, companyId),
              eq(purchaseOrderItems.purchaseOrderId, id),
            ),
          );

        await tx.insert(purchaseOrderItems).values(
          input.items.map((item, index) => {
            const variant = variantMap.get(item.productVariantId)!;
            const lineTotals = calculated.lines[index]!;
            const nameSnapshot = variant.hasVariants
              ? `${variant.productName} — ${variant.name}`.slice(0, 160)
              : variant.productName.slice(0, 160);

            return {
              companyId,
              purchaseOrderId: id,
              productVariantId: item.productVariantId,
              productNameSnapshot: nameSnapshot,
              skuSnapshot: variant.sku,
              quantity: item.quantity,
              receivedQuantity: 0,
              unitCost: item.unitCost,
              discountAmount: lineTotals.discountAmount,
              taxAmount: lineTotals.taxAmount,
              totalAmount: lineTotals.totalAmount,
            };
          }),
        );
      }

      const [updated] = await tx
        .update(purchaseOrders)
        .set({
          ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
          ...(input.defaultWarehouseId !== undefined
            ? { defaultWarehouseId: input.defaultWarehouseId }
            : {}),
          ...(input.orderDate !== undefined ? { orderDate: input.orderDate } : {}),
          ...(input.expectedDate !== undefined ? { expectedDate: input.expectedDate } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(calculated
            ? {
                subtotal: calculated.subtotal,
                taxAmount: calculated.taxAmount,
                discountAmount: calculated.discountAmount,
                totalAmount: calculated.totalAmount,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(purchaseOrders.id, id))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'purchase_order.updated',
        entityType: 'purchase_order',
        entityId: id,
        oldValues: { totalAmount: existing.totalAmount },
        newValues: { totalAmount: updated.totalAmount },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, updated);
    });
  }

  async confirm(
    companyId: string,
    userId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<PurchaseOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.id, id)))
        .for('update');

      if (!po) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Purchase order not found.');
      }
      if (po.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot confirm purchase order in status ${po.status}.`,
        );
      }

      const [updated] = await tx
        .update(purchaseOrders)
        .set({ status: 'CONFIRMED', updatedAt: new Date() })
        .where(eq(purchaseOrders.id, id))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'purchase_order.confirmed',
        entityType: 'purchase_order',
        entityId: id,
        oldValues: { status: po.status },
        newValues: { status: updated.status },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, updated);
    });
  }

  async cancel(
    companyId: string,
    userId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<PurchaseOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.id, id)))
        .for('update');

      if (!po) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Purchase order not found.');
      }
      if (po.status !== 'DRAFT' && po.status !== 'CONFIRMED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot cancel purchase order in status ${po.status}.`,
        );
      }

      const [updated] = await tx
        .update(purchaseOrders)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(eq(purchaseOrders.id, id))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'purchase_order.cancelled',
        entityType: 'purchase_order',
        entityId: id,
        oldValues: { status: po.status },
        newValues: { status: updated.status },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, updated);
    });
  }

  async receive(
    companyId: string,
    userId: string,
    orderId: string,
    input: ReceivePurchaseOrderInput,
    idempotencyKey?: string | null,
    ipAddress?: string | null,
  ): Promise<PurchaseOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const result = await this.idempotencyService.execute<PurchaseOrderDetail>({
        tx,
        companyId,
        endpoint: `POST:/businessflow/purchase-orders/${orderId}/receive`,
        idempotencyKey,
        requestPayload: { orderId, ...input },
        statusCode: 200,
        execute: async () => {
          const [po] = await tx
            .select()
            .from(purchaseOrders)
            .where(and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.id, orderId)))
            .for('update');

          if (!po) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Purchase order not found.');
          }
          if (po.status !== 'CONFIRMED' && po.status !== 'PARTIALLY_RECEIVED') {
            throw new AppError(
              'INVALID_STATUS_TRANSITION',
              409,
              `Cannot receive goods for purchase order in status ${po.status}.`,
            );
          }

          const targetWarehouseId = input.warehouseId ?? po.defaultWarehouseId;
          if (!targetWarehouseId) {
            throw new AppError(
              'VALIDATION_ERROR',
              422,
              'Receiving warehouse is required when purchase order has no default warehouse.',
            );
          }

          const [wh] = await tx
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(
              and(
                eq(warehouses.companyId, companyId),
                eq(warehouses.id, targetWarehouseId),
                eq(warehouses.status, 'ACTIVE'),
              ),
            )
            .limit(1);
          if (!wh) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active receiving warehouse not found.');
          }

          const allItems = await tx
            .select()
            .from(purchaseOrderItems)
            .where(
              and(
                eq(purchaseOrderItems.companyId, companyId),
                eq(purchaseOrderItems.purchaseOrderId, po.id),
              ),
            )
            .orderBy(asc(purchaseOrderItems.id))
            .for('update');

          const itemById = new Map(allItems.map((row) => [row.id, row]));
          const stockDeltas: Array<{ productVariantId: string; quantity: number }> = [];
          const now = new Date();

          for (const receiveLine of input.items) {
            const poItem = itemById.get(receiveLine.purchaseOrderItemId);
            if (!poItem) {
              throw new AppError(
                'RESOURCE_NOT_FOUND',
                404,
                `Purchase order item ${receiveLine.purchaseOrderItemId} not found on this order.`,
              );
            }

            const nextReceived = poItem.receivedQuantity + receiveLine.quantity;
            if (nextReceived > poItem.quantity) {
              throw new AppError(
                'CONFLICT',
                409,
                `Cannot over-receive SKU ${poItem.skuSnapshot} (ordered: ${poItem.quantity}, already received: ${poItem.receivedQuantity}, requested: ${receiveLine.quantity}).`,
              );
            }

            await tx
              .update(purchaseOrderItems)
              .set({ receivedQuantity: nextReceived, updatedAt: now })
              .where(eq(purchaseOrderItems.id, poItem.id));

            poItem.receivedQuantity = nextReceived;
            stockDeltas.push({
              productVariantId: poItem.productVariantId,
              quantity: receiveLine.quantity,
            });
          }

          await this.inventoryService.receiveStockInTx(tx, {
            companyId,
            userId,
            warehouseId: targetWarehouseId,
            items: stockDeltas,
            referenceType: 'PURCHASE_ORDER',
            referenceId: po.id,
            notes: input.notes ?? `Receipt for ${po.orderNumber}`,
          });

          const fullyReceived = allItems.every((item) => item.receivedQuantity === item.quantity);
          const nextStatus: PurchaseOrderStatus = fullyReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

          const [updated] = await tx
            .update(purchaseOrders)
            .set({ status: nextStatus, updatedAt: now })
            .where(eq(purchaseOrders.id, po.id))
            .returning();

          await this.auditLogsService.record(tx, {
            companyId,
            userId,
            action: 'purchase_order.received',
            entityType: 'purchase_order',
            entityId: po.id,
            oldValues: { status: po.status },
            newValues: {
              status: nextStatus,
              warehouseId: targetWarehouseId,
              itemsReceived: input.items.length,
            },
            ipAddress: ipAddress ?? null,
          });

          return this.buildDetail(tx, companyId, updated);
        },
      });

      return result.data;
    });
  }
}
