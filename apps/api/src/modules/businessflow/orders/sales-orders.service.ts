import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  calculateOrderHeaderTotals,
  type CreateSalesOrderInput,
  type PaginationMeta,
  type SalesOrderDetail,
  type SalesOrderItemSummary,
  type SalesOrderLineInput,
  type SalesOrderQuery,
  type SalesOrderStatus,
  type SalesOrderSummary,
  type UpdateSalesOrderInput,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  productVariants,
  products,
  salesOrderItems,
  salesOrders,
  warehouses,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { InventoryService } from '../inventory/inventory.service';

function generateOrderNumber(prefix: 'SO', orderDate: string): string {
  const compactDate = orderDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${compactDate}-${suffix}`;
}

export type SalesOrderDeliveryReader = (
  companyId: string,
  salesOrderId: string,
) => Promise<{
  deliveries: unknown[];
  remainingByOrderItemId: Record<string, number>;
}>;

export type SalesOrderInvoiceReader = (
  companyId: string,
  salesOrderId: string,
) => Promise<unknown[]>;

@Injectable()
export class SalesOrdersService {
  private deliveryReader?: SalesOrderDeliveryReader;
  private invoiceReader?: SalesOrderInvoiceReader;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
    private readonly inventoryService: InventoryService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  registerDeliveryReader(reader: SalesOrderDeliveryReader): void {
    this.deliveryReader = reader;
  }

  registerInvoiceReader(reader: SalesOrderInvoiceReader): void {
    this.invoiceReader = reader;
  }

  private computeTotalsOrThrow(items: readonly SalesOrderLineInput[]) {
    try {
      return calculateOrderHeaderTotals(
        items.map((item) => ({
          quantity: item.quantity,
          unitAmount: item.unitPrice,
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
    order: typeof salesOrders.$inferSelect,
  ): Promise<SalesOrderDetail> {
    const [customer] = await tx
      .select({ name: customers.name })
      .from(customers)
      .where(and(eq(customers.companyId, companyId), eq(customers.id, order.customerId)))
      .limit(1);

    const [wh] = await tx
      .select({ name: warehouses.name })
      .from(warehouses)
      .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, order.warehouseId)))
      .limit(1);

    const itemRows = await tx
      .select({
        id: salesOrderItems.id,
        salesOrderId: salesOrderItems.salesOrderId,
        productVariantId: salesOrderItems.productVariantId,
        productNameSnapshot: salesOrderItems.productNameSnapshot,
        skuSnapshot: salesOrderItems.skuSnapshot,
        quantity: salesOrderItems.quantity,
        unitPrice: salesOrderItems.unitPrice,
        discountAmount: salesOrderItems.discountAmount,
        taxAmount: salesOrderItems.taxAmount,
        totalAmount: salesOrderItems.totalAmount,
        variantName: productVariants.name,
      })
      .from(salesOrderItems)
      .leftJoin(productVariants, eq(salesOrderItems.productVariantId, productVariants.id))
      .where(
        and(eq(salesOrderItems.companyId, companyId), eq(salesOrderItems.salesOrderId, order.id)),
      )
      .orderBy(asc(salesOrderItems.createdAt), asc(salesOrderItems.id));

    const items: SalesOrderItemSummary[] = itemRows.map((item) => ({
      id: item.id,
      salesOrderId: item.salesOrderId,
      productVariantId: item.productVariantId,
      productNameSnapshot: item.productNameSnapshot,
      variantNameSnapshot: item.variantName ?? item.skuSnapshot,
      skuSnapshot: item.skuSnapshot,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      taxAmount: item.taxAmount,
      totalAmount: item.totalAmount,
    }));

    return {
      id: order.id,
      companyId: order.companyId,
      customerId: order.customerId,
      customerName: customer?.name ?? 'Unknown Customer',
      warehouseId: order.warehouseId,
      warehouseName: wh?.name ?? 'Unknown Warehouse',
      orderNumber: order.orderNumber,
      orderDate: order.orderDate,
      status: order.status as SalesOrderStatus,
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
    query: SalesOrderQuery,
  ): Promise<{ data: SalesOrderSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(salesOrders.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(salesOrders.status, query.status));
      }
      if (query.customerId) {
        conditions.push(eq(salesOrders.customerId, query.customerId));
      }
      if (query.warehouseId) {
        conditions.push(eq(salesOrders.warehouseId, query.warehouseId));
      }
      if (query.from) {
        conditions.push(gte(salesOrders.orderDate, query.from));
      }
      if (query.to) {
        conditions.push(lte(salesOrders.orderDate, query.to));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(ilike(salesOrders.orderNumber, pattern), ilike(customers.name, pattern))!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(salesOrders)
        .innerJoin(customers, eq(salesOrders.customerId, customers.id))
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'order_date'
          ? salesOrders.orderDate
          : query.sortBy === 'order_number'
            ? salesOrders.orderNumber
            : salesOrders.createdAt;

      const rows = await tx
        .select({
          order: salesOrders,
          customerName: customers.name,
          warehouseName: warehouses.name,
        })
        .from(salesOrders)
        .innerJoin(customers, eq(salesOrders.customerId, customers.id))
        .innerJoin(warehouses, eq(salesOrders.warehouseId, warehouses.id))
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(salesOrders.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(({ order, customerName, warehouseName }) => ({
          id: order.id,
          companyId: order.companyId,
          customerId: order.customerId,
          customerName,
          warehouseId: order.warehouseId,
          warehouseName,
          orderNumber: order.orderNumber,
          orderDate: order.orderDate,
          status: order.status as SalesOrderStatus,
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

  async getById(companyId: string, id: string): Promise<SalesOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [order] = await tx
        .select()
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, id)))
        .limit(1);

      if (!order) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
      }

      return this.buildDetail(tx, companyId, order);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateSalesOrderInput,
    ipAddress?: string | null,
  ): Promise<SalesOrderDetail> {
    const calculated = this.computeTotalsOrThrow(input.items);

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [customer] = await tx
          .select({ id: customers.id })
          .from(customers)
          .where(
            and(
              eq(customers.companyId, companyId),
              eq(customers.id, input.customerId),
              eq(customers.status, 'ACTIVE'),
              isNull(customers.deletedAt),
            ),
          )
          .limit(1);

        if (!customer) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active customer not found.');
        }

        const [wh] = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.companyId, companyId),
              eq(warehouses.id, input.warehouseId),
              eq(warehouses.status, 'ACTIVE'),
            ),
          )
          .limit(1);

        if (!wh) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active warehouse not found.');
        }

        const variantMap = await this.loadActiveVariants(
          tx,
          companyId,
          input.items.map((item) => item.productVariantId),
        );

        const orderNumber = input.orderNumber?.trim() || generateOrderNumber('SO', input.orderDate);

        const [createdOrder] = await tx
          .insert(salesOrders)
          .values({
            companyId,
            customerId: input.customerId,
            warehouseId: input.warehouseId,
            orderNumber,
            orderDate: input.orderDate,
            status: 'DRAFT',
            subtotal: calculated.subtotal,
            taxAmount: calculated.taxAmount,
            discountAmount: calculated.discountAmount,
            totalAmount: calculated.totalAmount,
            notes: input.notes ?? null,
            createdBy: userId,
          })
          .returning();

        await tx.insert(salesOrderItems).values(
          input.items.map((item, index) => {
            const variant = variantMap.get(item.productVariantId)!;
            const lineTotals = calculated.lines[index]!;
            const nameSnapshot = variant.hasVariants
              ? `${variant.productName} — ${variant.name}`.slice(0, 160)
              : variant.productName.slice(0, 160);

            return {
              companyId,
              salesOrderId: createdOrder.id,
              productVariantId: item.productVariantId,
              productNameSnapshot: nameSnapshot,
              skuSnapshot: variant.sku,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: lineTotals.discountAmount,
              taxAmount: lineTotals.taxAmount,
              totalAmount: lineTotals.totalAmount,
            };
          }),
        );

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'sales_order.created',
          entityType: 'sales_order',
          entityId: createdOrder.id,
          newValues: {
            orderNumber: createdOrder.orderNumber,
            customerId: createdOrder.customerId,
            warehouseId: createdOrder.warehouseId,
            totalAmount: createdOrder.totalAmount,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildDetail(tx, companyId, createdOrder);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A sales order with this number already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateSalesOrderInput,
    ipAddress?: string | null,
  ): Promise<SalesOrderDetail> {
    const calculated = input.items ? this.computeTotalsOrThrow(input.items) : null;

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, id)))
        .for('update');

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
      }
      if (existing.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          'Confirmed sales orders cannot be edited; cancel and recreate instead.',
        );
      }

      if (input.customerId) {
        const [customer] = await tx
          .select({ id: customers.id })
          .from(customers)
          .where(
            and(
              eq(customers.companyId, companyId),
              eq(customers.id, input.customerId),
              eq(customers.status, 'ACTIVE'),
              isNull(customers.deletedAt),
            ),
          )
          .limit(1);
        if (!customer) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active customer not found.');
        }
      }

      if (input.warehouseId) {
        const [wh] = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.companyId, companyId),
              eq(warehouses.id, input.warehouseId),
              eq(warehouses.status, 'ACTIVE'),
            ),
          )
          .limit(1);
        if (!wh) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active warehouse not found.');
        }
      }

      if (input.items && calculated) {
        const variantMap = await this.loadActiveVariants(
          tx,
          companyId,
          input.items.map((item) => item.productVariantId),
        );

        await tx
          .delete(salesOrderItems)
          .where(
            and(eq(salesOrderItems.companyId, companyId), eq(salesOrderItems.salesOrderId, id)),
          );

        await tx.insert(salesOrderItems).values(
          input.items.map((item, index) => {
            const variant = variantMap.get(item.productVariantId)!;
            const lineTotals = calculated.lines[index]!;
            const nameSnapshot = variant.hasVariants
              ? `${variant.productName} — ${variant.name}`.slice(0, 160)
              : variant.productName.slice(0, 160);

            return {
              companyId,
              salesOrderId: id,
              productVariantId: item.productVariantId,
              productNameSnapshot: nameSnapshot,
              skuSnapshot: variant.sku,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: lineTotals.discountAmount,
              taxAmount: lineTotals.taxAmount,
              totalAmount: lineTotals.totalAmount,
            };
          }),
        );
      }

      const [updated] = await tx
        .update(salesOrders)
        .set({
          ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
          ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
          ...(input.orderDate !== undefined ? { orderDate: input.orderDate } : {}),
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
        .where(eq(salesOrders.id, id))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'sales_order.updated',
        entityType: 'sales_order',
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
    orderId: string,
    idempotencyKey?: string | null,
    ipAddress?: string | null,
  ): Promise<SalesOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const result = await this.idempotencyService.execute<SalesOrderDetail>({
        tx,
        companyId,
        endpoint: `POST:/businessflow/sales-orders/${orderId}/confirm`,
        idempotencyKey,
        requestPayload: { orderId },
        statusCode: 200,
        execute: async () => {
          const [order] = await tx
            .select()
            .from(salesOrders)
            .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, orderId)))
            .for('update');

          if (!order) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
          }
          if (order.status !== 'DRAFT') {
            throw new AppError(
              'INVALID_STATUS_TRANSITION',
              409,
              `Cannot confirm sales order in status ${order.status}.`,
            );
          }

          const items = await tx
            .select()
            .from(salesOrderItems)
            .where(
              and(
                eq(salesOrderItems.companyId, companyId),
                eq(salesOrderItems.salesOrderId, order.id),
              ),
            );

          await this.inventoryService.reserveStockInTx(tx, {
            companyId,
            userId,
            warehouseId: order.warehouseId,
            items: items.map((item) => ({
              productVariantId: item.productVariantId,
              quantity: item.quantity,
            })),
            referenceType: 'SALES_ORDER',
            referenceId: order.id,
            notes: `Reserved for ${order.orderNumber}`,
          });

          const [updated] = await tx
            .update(salesOrders)
            .set({ status: 'CONFIRMED', updatedAt: new Date() })
            .where(eq(salesOrders.id, order.id))
            .returning();

          await this.auditLogsService.record(tx, {
            companyId,
            userId,
            action: 'sales_order.confirmed',
            entityType: 'sales_order',
            entityId: order.id,
            oldValues: { status: order.status },
            newValues: { status: updated.status, warehouseId: order.warehouseId },
            ipAddress: ipAddress ?? null,
          });

          return this.buildDetail(tx, companyId, updated);
        },
      });

      return result.data;
    });
  }

  async cancel(
    companyId: string,
    userId: string,
    orderId: string,
    ipAddress?: string | null,
  ): Promise<SalesOrderDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [order] = await tx
        .select()
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, orderId)))
        .for('update');

      if (!order) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
      }

      if (order.status !== 'DRAFT' && order.status !== 'CONFIRMED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot cancel sales order in status ${order.status}.`,
        );
      }

      if (order.status === 'CONFIRMED') {
        const items = await tx
          .select()
          .from(salesOrderItems)
          .where(
            and(
              eq(salesOrderItems.companyId, companyId),
              eq(salesOrderItems.salesOrderId, order.id),
            ),
          );

        await this.inventoryService.releaseReservedStockInTx(tx, {
          companyId,
          userId,
          warehouseId: order.warehouseId,
          items: items.map((item) => ({
            productVariantId: item.productVariantId,
            quantity: item.quantity,
          })),
          referenceType: 'SALES_ORDER',
          referenceId: order.id,
          notes: `Released reservation for cancelled ${order.orderNumber}`,
        });
      }

      const [updated] = await tx
        .update(salesOrders)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(eq(salesOrders.id, order.id))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'sales_order.cancelled',
        entityType: 'sales_order',
        entityId: order.id,
        oldValues: { status: order.status },
        newValues: { status: updated.status },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, updated);
    });
  }

  async listDeliveries(companyId: string, orderId: string): Promise<unknown[]> {
    await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [order] = await tx
        .select({ id: salesOrders.id })
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, orderId)))
        .limit(1);

      if (!order) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
      }
    });

    if (!this.deliveryReader) {
      return [];
    }

    const result = await this.deliveryReader(companyId, orderId);
    return result.deliveries;
  }

  async listInvoices(companyId: string, orderId: string): Promise<unknown[]> {
    await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [order] = await tx
        .select({ id: salesOrders.id })
        .from(salesOrders)
        .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, orderId)))
        .limit(1);

      if (!order) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
      }
    });

    if (!this.invoiceReader) {
      return [];
    }

    return this.invoiceReader(companyId, orderId);
  }
}
