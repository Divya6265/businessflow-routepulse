import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import type { SalesOrderStatus } from '@workspace/shared';
import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  processedEvents,
  salesOrderItems,
  salesOrders,
  warehouses,
} from '../../../infrastructure/database/schema';
import {
  OutboxWorker,
  type DomainEventJobPayload,
} from '../../../infrastructure/outbox/outbox.worker';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { InventoryService, type StockLineDelta } from '../inventory/inventory.service';

export const SALES_FULFILLMENT_CONSUMER = 'businessflow.sales_fulfillment';

export const DELIVERY_EVENT_TYPES = [
  'routepulse.delivery.created.v1',
  'routepulse.delivery.delivered.v1',
  'routepulse.delivery.failed.v1',
  'routepulse.delivery.returned.v1',
  'routepulse.delivery.cancelled.v1',
] as const;

const DELIVERABLE_SO_STATUSES = new Set<string>([
  'CONFIRMED',
  'PROCESSING',
  'PARTIALLY_DELIVERED',
]);

export interface OrderCustomerSnapshot {
  id: string;
  name: string;
  phone: string | null;
  shippingAddress: string | null;
  billingAddress: string | null;
}

export interface OrderItemForDelivery {
  id: string;
  salesOrderId: string;
  productVariantId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  quantity: number;
}

export interface OrderForDelivery {
  id: string;
  companyId: string;
  orderNumber: string;
  status: SalesOrderStatus;
  warehouseId: string;
  customer: OrderCustomerSnapshot;
  items: OrderItemForDelivery[];
}

export interface DeductReservedStockOnDispatchInput {
  companyId: string;
  userId: string;
  warehouseId: string;
  deliveryId: string;
  deliveryNumber: string;
  items: readonly StockLineDelta[];
}

export interface ReturnStockFromFailedDeliveryInput {
  companyId: string;
  userId: string;
  warehouseId: string;
  deliveryId: string;
  deliveryNumber: string;
  items: readonly StockLineDelta[];
  notes?: string | null;
}

@Injectable()
export class SalesFulfillmentService implements OnModuleInit {
  private readonly logger = new Logger(SalesFulfillmentService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly outboxWorker?: OutboxWorker,
  ) {}

  onModuleInit(): void {
    if (!this.outboxWorker) {
      this.logger.warn(
        'OutboxWorker is not available; skipping domain event handler registration for SalesFulfillmentService.',
      );
      return;
    }

    this.outboxWorker.registerDomainEventHandler(
      SALES_FULFILLMENT_CONSUMER,
      [...DELIVERY_EVENT_TYPES],
      (jobPayload) => this.applyDeliveryStatusEvent(jobPayload),
    );
  }

  async getOrderForDelivery(
    tx: DrizzleTx,
    companyId: string,
    salesOrderId: string,
  ): Promise<OrderForDelivery> {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, salesOrderId)))
      .for('update');

    if (!order) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
    }

    if (!DELIVERABLE_SO_STATUSES.has(order.status)) {
      throw new AppError(
        'INVALID_STATUS_TRANSITION',
        409,
        `Sales order in status ${order.status} is not eligible for delivery.`,
      );
    }

    const [customer] = await tx
      .select({
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        shippingAddress: customers.shippingAddress,
        billingAddress: customers.billingAddress,
      })
      .from(customers)
      .where(and(eq(customers.companyId, companyId), eq(customers.id, order.customerId)))
      .limit(1);

    if (!customer) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Customer for sales order not found.');
    }

    const items = await tx
      .select({
        id: salesOrderItems.id,
        salesOrderId: salesOrderItems.salesOrderId,
        productVariantId: salesOrderItems.productVariantId,
        productNameSnapshot: salesOrderItems.productNameSnapshot,
        skuSnapshot: salesOrderItems.skuSnapshot,
        quantity: salesOrderItems.quantity,
      })
      .from(salesOrderItems)
      .where(
        and(eq(salesOrderItems.companyId, companyId), eq(salesOrderItems.salesOrderId, order.id)),
      )
      .orderBy(asc(salesOrderItems.createdAt), asc(salesOrderItems.id));

    return {
      id: order.id,
      companyId: order.companyId,
      orderNumber: order.orderNumber,
      status: order.status as SalesOrderStatus,
      warehouseId: order.warehouseId,
      customer,
      items,
    };
  }

  async deductReservedStockOnDispatch(
    tx: DrizzleTx,
    input: DeductReservedStockOnDispatchInput,
  ): Promise<void> {
    await this.inventoryService.deductReservedStockInTx(tx, {
      companyId: input.companyId,
      userId: input.userId,
      warehouseId: input.warehouseId,
      items: input.items,
      referenceType: 'DELIVERY',
      referenceId: input.deliveryId,
      notes: `Dispatched via delivery ${input.deliveryNumber}`,
    });
  }

  async returnStockFromFailedDelivery(
    tx: DrizzleTx,
    input: ReturnStockFromFailedDeliveryInput,
  ): Promise<void> {
    const [wh] = await tx
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(
        and(
          eq(warehouses.companyId, input.companyId),
          eq(warehouses.id, input.warehouseId),
          eq(warehouses.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    if (!wh) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active return warehouse not found.');
    }

    await this.inventoryService.returnStockInTx(tx, {
      companyId: input.companyId,
      userId: input.userId,
      warehouseId: wh.id,
      items: input.items,
      referenceType: 'DELIVERY_RETURN',
      referenceId: input.deliveryId,
      notes: input.notes ?? `Returned from failed delivery ${input.deliveryNumber}`,
    });
  }

  async applyDeliveryStatusEvent(jobPayload: DomainEventJobPayload): Promise<void> {
    const companyId = jobPayload.companyId;
    if (!companyId) {
      throw new Error(
        `Missing companyId for domain event ${jobPayload.eventType} (outboxEventId=${jobPayload.outboxEventId}).`,
      );
    }

    await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [inserted] = await tx
        .insert(processedEvents)
        .values({
          companyId,
          eventId: jobPayload.outboxEventId,
          consumerName: SALES_FULFILLMENT_CONSUMER,
        })
        .onConflictDoNothing({
          target: [
            processedEvents.companyId,
            processedEvents.eventId,
            processedEvents.consumerName,
          ],
        })
        .returning({ id: processedEvents.id });

      if (!inserted) {
        return;
      }

      if (jobPayload.eventType === 'routepulse.delivery.created.v1') {
        const salesOrderId = this.extractSalesOrderId(jobPayload);
        const order = await this.lockOrderOrThrow(tx, companyId, salesOrderId, jobPayload);

        if (order.status === 'CONFIRMED') {
          await tx
            .update(salesOrders)
            .set({ status: 'PROCESSING', updatedAt: new Date() })
            .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, order.id)));

          await this.auditLogsService.record(tx, {
            companyId,
            userId: null,
            action: 'sales_order.status_synced',
            entityType: 'sales_order',
            entityId: order.id,
            oldValues: { status: order.status },
            newValues: {
              status: 'PROCESSING',
              sourceEvent: jobPayload.eventType,
              outboxEventId: jobPayload.outboxEventId,
              deliveryId:
                typeof jobPayload.payload.deliveryId === 'string'
                  ? jobPayload.payload.deliveryId
                  : jobPayload.aggregateId,
            },
          });
        }
        return;
      }

      if (jobPayload.eventType === 'routepulse.delivery.delivered.v1') {
        const salesOrderId = this.extractSalesOrderId(jobPayload);
        const allItemsDelivered = jobPayload.payload.allItemsDelivered === true;
        const anyItemDelivered = jobPayload.payload.anyItemDelivered === true;
        const order = await this.lockOrderOrThrow(tx, companyId, salesOrderId, jobPayload);

        const canTransition =
          order.status === 'CONFIRMED' ||
          order.status === 'PROCESSING' ||
          order.status === 'PARTIALLY_DELIVERED';

        let nextStatus: SalesOrderStatus | null = null;
        if (canTransition) {
          if (allItemsDelivered) {
            nextStatus = 'DELIVERED';
          } else if (anyItemDelivered && order.status !== 'PARTIALLY_DELIVERED') {
            nextStatus = 'PARTIALLY_DELIVERED';
          }
        }

        if (nextStatus) {
          await tx
            .update(salesOrders)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, order.id)));

          await this.auditLogsService.record(tx, {
            companyId,
            userId: null,
            action: 'sales_order.status_synced',
            entityType: 'sales_order',
            entityId: order.id,
            oldValues: { status: order.status },
            newValues: {
              status: nextStatus,
              allItemsDelivered,
              anyItemDelivered,
              sourceEvent: jobPayload.eventType,
              outboxEventId: jobPayload.outboxEventId,
              deliveryId:
                typeof jobPayload.payload.deliveryId === 'string'
                  ? jobPayload.payload.deliveryId
                  : jobPayload.aggregateId,
            },
          });
        }
        return;
      }

      // routepulse.delivery.failed.v1, returned.v1, and cancelled.v1 do not
      // automatically revert sales order status in MVP; processed_events is recorded cleanly.
    });
  }

  private extractSalesOrderId(jobPayload: DomainEventJobPayload): string {
    const salesOrderId = jobPayload.payload.salesOrderId;
    if (typeof salesOrderId !== 'string' || salesOrderId.length === 0) {
      throw new Error(
        `Invalid salesOrderId in ${jobPayload.eventType} (outboxEventId=${jobPayload.outboxEventId}).`,
      );
    }
    return salesOrderId;
  }

  private async lockOrderOrThrow(
    tx: DrizzleTx,
    companyId: string,
    salesOrderId: string,
    jobPayload: DomainEventJobPayload,
  ) {
    const [order] = await tx
      .select({ id: salesOrders.id, status: salesOrders.status })
      .from(salesOrders)
      .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, salesOrderId)))
      .for('update');

    if (!order) {
      throw new AppError(
        'RESOURCE_NOT_FOUND',
        404,
        `Sales order ${salesOrderId} not found for event ${jobPayload.eventType} (outboxEventId=${jobPayload.outboxEventId}).`,
      );
    }

    return order;
  }
}
