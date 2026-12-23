import { randomBytes } from 'node:crypto';
import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import type {
  AllowedPodMimeType,
  AssignDeliveryInput,
  AttachDeliveryEvidenceInput,
  CompleteDeliveryInput,
  CreateDeliveryInput,
  DeliveryAssignmentStatus,
  DeliveryAssignmentSummary,
  DeliveryAttachmentSummary,
  DeliveryAttachmentType,
  DeliveryDetail,
  DeliveryItemSummary,
  DeliveryQuery,
  DeliveryStatus,
  DeliverySummary,
  FailDeliveryInput,
  PaginationMeta,
  PresignDeliveryAttachmentInput,
  PresignedUploadResponse,
  ProofOfDeliverySummary,
  ReturnDeliveryInput,
  UpdateDeliveryInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  deliveries,
  deliveryAssignments,
  deliveryAttachments,
  deliveryItems,
  drivers,
  files,
  productVariants,
  proofOfDelivery,
  salesOrderItems,
  salesOrders,
  vehicles,
  warehouses,
} from '../../../infrastructure/database/schema';
import { OutboxService } from '../../../infrastructure/outbox/outbox.service';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { SalesFulfillmentService } from '../../businessflow/orders/sales-fulfillment.service';
import { SalesOrdersService } from '../../businessflow/orders/sales-orders.service';
import { FilesService } from '../../files/files.service';

export interface SalesOrderDeliveriesResult {
  deliveries: DeliverySummary[];
  remainingByOrderItemId: Record<string, number>;
}

interface DeliveryBaseRow {
  delivery: typeof deliveries.$inferSelect;
  salesOrderNumber: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
}

const ASSIGNABLE_STATUSES = new Set<string>(['PENDING', 'ASSIGNED', 'FAILED']);
const UPDATABLE_STATUSES = new Set<string>(['PENDING', 'ASSIGNED']);
const CANCELLABLE_STATUSES = new Set<string>(['PENDING', 'ASSIGNED']);
const NON_ALLOCATING_STATUSES: DeliveryStatus[] = ['CANCELLED', 'RETURNED'];

function generateDeliveryNumber(deliveryDate: string): string {
  const compactDate = deliveryDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `DLV-${compactDate}-${suffix}`;
}

function isRestrictedToOwnDriver(actorPermissions: readonly string[]): boolean {
  return (
    actorPermissions.includes('routepulse.delivery.update_status') &&
    !actorPermissions.includes('routepulse.delivery.assign')
  );
}

@Injectable()
export class DeliveriesService implements OnModuleInit {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly idempotencyService: IdempotencyService,
    private readonly outboxService: OutboxService,
    private readonly auditLogsService: AuditLogsService,
    private readonly salesFulfillmentService: SalesFulfillmentService,
    private readonly filesService: FilesService,
    @Optional() private readonly salesOrdersService?: SalesOrdersService,
  ) {}

  onModuleInit(): void {
    this.salesOrdersService?.registerDeliveryReader((companyId, salesOrderId) =>
      this.listBySalesOrder(companyId, salesOrderId),
    );
  }

  private async assertDriverOwnsActiveAssignment(
    tx: DrizzleTx,
    companyId: string,
    deliveryId: string,
    actorUserId: string,
  ): Promise<void> {
    const [active] = await tx
      .select({
        driverUserId: drivers.userId,
      })
      .from(deliveryAssignments)
      .innerJoin(
        drivers,
        and(
          eq(drivers.companyId, deliveryAssignments.companyId),
          eq(drivers.id, deliveryAssignments.driverId),
          isNull(drivers.deletedAt),
        ),
      )
      .where(
        and(
          eq(deliveryAssignments.companyId, companyId),
          eq(deliveryAssignments.deliveryId, deliveryId),
          inArray(deliveryAssignments.status, ['ASSIGNED', 'IN_TRANSIT']),
        ),
      )
      .orderBy(
        desc(deliveryAssignments.assignedAt),
        desc(deliveryAssignments.createdAt),
        desc(deliveryAssignments.id),
      )
      .limit(1);

    if (!active || active.driverUserId !== actorUserId) {
      throw new AppError(
        'PERMISSION_DENIED',
        403,
        'You are only permitted to access or update deliveries assigned to you.',
      );
    }
  }

  private async assertDriverOwnsCurrentAssignment(
    tx: DrizzleTx,
    companyId: string,
    deliveryId: string,
    actorUserId: string,
  ): Promise<void> {
    const [current] = await tx
      .select({
        driverUserId: drivers.userId,
      })
      .from(deliveryAssignments)
      .innerJoin(
        drivers,
        and(
          eq(drivers.companyId, deliveryAssignments.companyId),
          eq(drivers.id, deliveryAssignments.driverId),
          isNull(drivers.deletedAt),
        ),
      )
      .where(
        and(
          eq(deliveryAssignments.companyId, companyId),
          eq(deliveryAssignments.deliveryId, deliveryId),
          ne(deliveryAssignments.status, 'CANCELLED'),
        ),
      )
      .orderBy(
        desc(deliveryAssignments.assignedAt),
        desc(deliveryAssignments.createdAt),
        desc(deliveryAssignments.id),
      )
      .limit(1);

    if (!current || current.driverUserId !== actorUserId) {
      throw new AppError(
        'PERMISSION_DENIED',
        403,
        'You are only permitted to access deliveries assigned to you.',
      );
    }
  }

  private async hydrateDeliverySummaries(
    tx: DrizzleTx,
    companyId: string,
    rows: DeliveryBaseRow[],
  ): Promise<DeliverySummary[]> {
    if (rows.length === 0) {
      return [];
    }

    const deliveryIds = rows.map((row) => row.delivery.id);

    const [itemTotals, assignmentRows] = await Promise.all([
      tx
        .select({
          deliveryId: deliveryItems.deliveryId,
          itemCount: sql<number>`count(*)::int`,
          totalQuantity: sql<number>`coalesce(sum(${deliveryItems.quantity}), 0)::int`,
        })
        .from(deliveryItems)
        .where(
          and(
            eq(deliveryItems.companyId, companyId),
            inArray(deliveryItems.deliveryId, deliveryIds),
          ),
        )
        .groupBy(deliveryItems.deliveryId),
      tx
        .select({
          deliveryId: deliveryAssignments.deliveryId,
          driverId: deliveryAssignments.driverId,
          driverName: drivers.name,
          vehicleId: deliveryAssignments.vehicleId,
          vehicleRegistrationNumber: vehicles.registrationNumber,
        })
        .from(deliveryAssignments)
        .innerJoin(
          drivers,
          and(
            eq(drivers.companyId, deliveryAssignments.companyId),
            eq(drivers.id, deliveryAssignments.driverId),
          ),
        )
        .innerJoin(
          vehicles,
          and(
            eq(vehicles.companyId, deliveryAssignments.companyId),
            eq(vehicles.id, deliveryAssignments.vehicleId),
          ),
        )
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            inArray(deliveryAssignments.deliveryId, deliveryIds),
            ne(deliveryAssignments.status, 'CANCELLED'),
          ),
        )
        .orderBy(
          desc(deliveryAssignments.assignedAt),
          desc(deliveryAssignments.createdAt),
          desc(deliveryAssignments.id),
        ),
    ]);

    const itemTotalsMap = new Map(itemTotals.map((t) => [t.deliveryId, t]));
    const currentAssignmentMap = new Map<
      string,
      {
        driverId: string;
        driverName: string;
        vehicleId: string;
        vehicleRegistrationNumber: string;
      }
    >();

    for (const assignment of assignmentRows) {
      if (!currentAssignmentMap.has(assignment.deliveryId)) {
        currentAssignmentMap.set(assignment.deliveryId, {
          driverId: assignment.driverId,
          driverName: assignment.driverName,
          vehicleId: assignment.vehicleId,
          vehicleRegistrationNumber: assignment.vehicleRegistrationNumber,
        });
      }
    }

    return rows.map((row) => {
      const totals = itemTotalsMap.get(row.delivery.id);
      const current = currentAssignmentMap.get(row.delivery.id);
      return {
        id: row.delivery.id,
        companyId: row.delivery.companyId,
        salesOrderId: row.delivery.salesOrderId,
        salesOrderNumber: row.salesOrderNumber,
        customerId: row.customerId,
        customerName: row.customerName,
        warehouseId: row.warehouseId,
        warehouseName: row.warehouseName,
        deliveryNumber: row.delivery.deliveryNumber,
        deliveryDate: row.delivery.deliveryDate,
        status: row.delivery.status as DeliveryStatus,
        deliveryAddressSnapshot: row.delivery.deliveryAddressSnapshot,
        recipientName: row.delivery.recipientName ?? null,
        recipientPhone: row.delivery.recipientPhone ?? null,
        failureReason: row.delivery.failureReason ?? null,
        notes: row.delivery.notes ?? null,
        currentDriverId: current?.driverId ?? null,
        currentDriverName: current?.driverName ?? null,
        currentVehicleId: current?.vehicleId ?? null,
        currentVehicleRegistrationNumber: current?.vehicleRegistrationNumber ?? null,
        itemCount: totals ? Number(totals.itemCount) : 0,
        totalQuantity: totals ? Number(totals.totalQuantity) : 0,
        createdBy: row.delivery.createdBy ?? null,
        createdAt: row.delivery.createdAt.toISOString(),
        updatedAt: row.delivery.updatedAt.toISOString(),
      };
    });
  }

  private async loadBaseRow(
    tx: DrizzleTx,
    companyId: string,
    deliveryId: string,
  ): Promise<DeliveryBaseRow | null> {
    const [row] = await tx
      .select({
        delivery: deliveries,
        salesOrderNumber: salesOrders.orderNumber,
        customerId: customers.id,
        customerName: customers.name,
        warehouseId: warehouses.id,
        warehouseName: warehouses.name,
      })
      .from(deliveries)
      .innerJoin(
        salesOrders,
        and(
          eq(salesOrders.companyId, deliveries.companyId),
          eq(salesOrders.id, deliveries.salesOrderId),
        ),
      )
      .innerJoin(
        customers,
        and(
          eq(customers.companyId, salesOrders.companyId),
          eq(customers.id, salesOrders.customerId),
        ),
      )
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.companyId, salesOrders.companyId),
          eq(warehouses.id, salesOrders.warehouseId),
        ),
      )
      .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, deliveryId)))
      .limit(1);

    return row ?? null;
  }

  private async buildDetail(
    tx: DrizzleTx,
    companyId: string,
    deliveryId: string,
  ): Promise<DeliveryDetail> {
    const baseRow = await this.loadBaseRow(tx, companyId, deliveryId);
    if (!baseRow) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
    }

    const [summary] = await this.hydrateDeliverySummaries(tx, companyId, [baseRow]);

    const [itemRows, assignmentRows, podRows, attachmentRows] = await Promise.all([
      tx
        .select({
          id: deliveryItems.id,
          deliveryId: deliveryItems.deliveryId,
          salesOrderItemId: deliveryItems.salesOrderItemId,
          productVariantId: deliveryItems.productVariantId,
          productNameSnapshot: deliveryItems.productNameSnapshot,
          skuSnapshot: deliveryItems.skuSnapshot,
          quantity: deliveryItems.quantity,
          variantName: productVariants.name,
        })
        .from(deliveryItems)
        .leftJoin(
          productVariants,
          and(
            eq(productVariants.companyId, deliveryItems.companyId),
            eq(productVariants.id, deliveryItems.productVariantId),
          ),
        )
        .where(
          and(eq(deliveryItems.companyId, companyId), eq(deliveryItems.deliveryId, deliveryId)),
        )
        .orderBy(asc(deliveryItems.createdAt), asc(deliveryItems.id)),
      tx
        .select({
          id: deliveryAssignments.id,
          deliveryId: deliveryAssignments.deliveryId,
          driverId: deliveryAssignments.driverId,
          driverName: drivers.name,
          vehicleId: deliveryAssignments.vehicleId,
          vehicleRegistrationNumber: vehicles.registrationNumber,
          createdBy: deliveryAssignments.createdBy,
          assignedAt: deliveryAssignments.assignedAt,
          startedAt: deliveryAssignments.startedAt,
          completedAt: deliveryAssignments.completedAt,
          status: deliveryAssignments.status,
        })
        .from(deliveryAssignments)
        .innerJoin(
          drivers,
          and(
            eq(drivers.companyId, deliveryAssignments.companyId),
            eq(drivers.id, deliveryAssignments.driverId),
          ),
        )
        .innerJoin(
          vehicles,
          and(
            eq(vehicles.companyId, deliveryAssignments.companyId),
            eq(vehicles.id, deliveryAssignments.vehicleId),
          ),
        )
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.deliveryId, deliveryId),
          ),
        )
        .orderBy(
          desc(deliveryAssignments.assignedAt),
          desc(deliveryAssignments.createdAt),
          desc(deliveryAssignments.id),
        ),
      tx
        .select({
          pod: proofOfDelivery,
          signatureFileId: files.id,
          signatureStorageKey: files.storageKey,
        })
        .from(proofOfDelivery)
        .leftJoin(
          files,
          and(
            eq(files.companyId, proofOfDelivery.companyId),
            eq(files.id, proofOfDelivery.recipientSignatureFileId),
            isNull(files.deletedAt),
          ),
        )
        .where(
          and(
            eq(proofOfDelivery.companyId, companyId),
            eq(proofOfDelivery.deliveryId, deliveryId),
          ),
        )
        .limit(1),
      tx
        .select({
          id: deliveryAttachments.id,
          deliveryId: deliveryAttachments.deliveryId,
          fileId: deliveryAttachments.fileId,
          attachmentType: deliveryAttachments.attachmentType,
          createdAt: deliveryAttachments.createdAt,
          fileName: files.originalName,
          mimeType: files.mimeType,
          fileSize: files.fileSize,
          storageKey: files.storageKey,
          uploadedBy: files.uploadedBy,
        })
        .from(deliveryAttachments)
        .innerJoin(
          files,
          and(
            eq(files.companyId, deliveryAttachments.companyId),
            eq(files.id, deliveryAttachments.fileId),
          ),
        )
        .where(
          and(
            eq(deliveryAttachments.companyId, companyId),
            eq(deliveryAttachments.deliveryId, deliveryId),
          ),
        )
        .orderBy(asc(deliveryAttachments.createdAt), asc(deliveryAttachments.id)),
    ]);

    const items: DeliveryItemSummary[] = itemRows.map((item) => ({
      id: item.id,
      deliveryId: item.deliveryId,
      salesOrderItemId: item.salesOrderItemId,
      productVariantId: item.productVariantId,
      productNameSnapshot: item.productNameSnapshot,
      variantNameSnapshot: item.variantName ?? item.skuSnapshot,
      skuSnapshot: item.skuSnapshot,
      quantity: item.quantity,
    }));

    const assignments: DeliveryAssignmentSummary[] = assignmentRows.map((row) => ({
      id: row.id,
      deliveryId: row.deliveryId,
      driverId: row.driverId,
      driverName: row.driverName,
      vehicleId: row.vehicleId,
      vehicleRegistrationNumber: row.vehicleRegistrationNumber,
      assignedBy: row.createdBy ?? null,
      assignedAt: row.assignedAt.toISOString(),
      startedAt: row.startedAt ? row.startedAt.toISOString() : null,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      status: row.status as DeliveryAssignmentStatus,
    }));

    let podSummary: ProofOfDeliverySummary | null = null;
    const podEntry = podRows[0];
    if (podEntry) {
      let recipientSignatureUrl: string | null = null;
      if (podEntry.signatureFileId && podEntry.signatureStorageKey) {
        const [withUrl] = await this.filesService.attachDownloadUrls([
          { id: podEntry.signatureFileId, storageKey: podEntry.signatureStorageKey },
        ]);
        recipientSignatureUrl = withUrl?.downloadUrl ?? null;
      }

      podSummary = {
        id: podEntry.pod.id,
        deliveryId: podEntry.pod.deliveryId,
        deliveredAt: podEntry.pod.deliveredAt.toISOString(),
        receivedBy: podEntry.pod.receivedBy,
        recipientSignatureFileId: podEntry.pod.recipientSignatureFileId ?? null,
        recipientSignatureUrl,
        notes: podEntry.pod.notes ?? null,
        recordedBy: podEntry.pod.createdBy ?? null,
        createdAt: podEntry.pod.createdAt.toISOString(),
      };
    }

    const attachmentsWithUrls = await this.filesService.attachDownloadUrls(
      attachmentRows.map((row) => ({
        ...row,
        id: row.fileId,
        attachmentId: row.id,
      })),
    );

    const attachments: DeliveryAttachmentSummary[] = attachmentsWithUrls.map((row) => ({
      id: row.attachmentId,
      deliveryId: row.deliveryId,
      fileId: row.fileId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      fileSize: row.fileSize,
      attachmentType: row.attachmentType as DeliveryAttachmentType,
      downloadUrl: row.downloadUrl,
      uploadedBy: row.uploadedBy ?? null,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      ...summary,
      items,
      assignments,
      proofOfDelivery: podSummary,
      attachments,
    };
  }

  async list(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    query: DeliveryQuery,
  ): Promise<{ data: DeliverySummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(deliveries.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(deliveries.status, query.status));
      }
      if (query.salesOrderId) {
        conditions.push(eq(deliveries.salesOrderId, query.salesOrderId));
      }
      if (query.driverId) {
        conditions.push(
          sql`(
            SELECT da.driver_id
            FROM ${deliveryAssignments} da
            WHERE da.company_id = ${companyId}
              AND da.delivery_id = ${deliveries.id}
              AND da.status <> 'CANCELLED'
            ORDER BY da.assigned_at DESC, da.created_at DESC, da.id DESC
            LIMIT 1
          ) = ${query.driverId}`,
        );
      }
      if (query.vehicleId) {
        conditions.push(
          sql`(
            SELECT da.vehicle_id
            FROM ${deliveryAssignments} da
            WHERE da.company_id = ${companyId}
              AND da.delivery_id = ${deliveries.id}
              AND da.status <> 'CANCELLED'
            ORDER BY da.assigned_at DESC, da.created_at DESC, da.id DESC
            LIMIT 1
          ) = ${query.vehicleId}`,
        );
      }
      if (isRestrictedToOwnDriver(actorPermissions)) {
        conditions.push(
          sql`(
            SELECT d.user_id
            FROM ${deliveryAssignments} da
            INNER JOIN ${drivers} d
              ON d.company_id = da.company_id
             AND d.id = da.driver_id
            WHERE da.company_id = ${companyId}
              AND da.delivery_id = ${deliveries.id}
              AND da.status <> 'CANCELLED'
              AND d.deleted_at IS NULL
            ORDER BY da.assigned_at DESC, da.created_at DESC, da.id DESC
            LIMIT 1
          ) = ${actorUserId}`,
        );
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(deliveries.deliveryNumber, pattern),
            ilike(salesOrders.orderNumber, pattern),
            ilike(customers.name, pattern),
            ilike(deliveries.recipientName, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(deliveries)
        .innerJoin(
          salesOrders,
          and(
            eq(salesOrders.companyId, deliveries.companyId),
            eq(salesOrders.id, deliveries.salesOrderId),
          ),
        )
        .innerJoin(
          customers,
          and(
            eq(customers.companyId, salesOrders.companyId),
            eq(customers.id, salesOrders.customerId),
          ),
        )
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'delivery_number'
          ? deliveries.deliveryNumber
          : query.sortBy === 'delivery_date'
            ? deliveries.deliveryDate
            : query.sortBy === 'status'
              ? deliveries.status
              : deliveries.createdAt;

      const rows = await tx
        .select({
          delivery: deliveries,
          salesOrderNumber: salesOrders.orderNumber,
          customerId: customers.id,
          customerName: customers.name,
          warehouseId: warehouses.id,
          warehouseName: warehouses.name,
        })
        .from(deliveries)
        .innerJoin(
          salesOrders,
          and(
            eq(salesOrders.companyId, deliveries.companyId),
            eq(salesOrders.id, deliveries.salesOrderId),
          ),
        )
        .innerJoin(
          customers,
          and(
            eq(customers.companyId, salesOrders.companyId),
            eq(customers.id, salesOrders.customerId),
          ),
        )
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.companyId, salesOrders.companyId),
            eq(warehouses.id, salesOrders.warehouseId),
          ),
        )
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(deliveries.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const data = await this.hydrateDeliverySummaries(tx, companyId, rows);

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

  async getById(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    id: string,
  ): Promise<DeliveryDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [exists] = await tx
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .limit(1);

      if (!exists) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (isRestrictedToOwnDriver(actorPermissions)) {
        await this.assertDriverOwnsCurrentAssignment(tx, companyId, id, actorUserId);
      }

      return this.buildDetail(tx, companyId, id);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateDeliveryInput,
    idempotencyKey?: string | null,
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const result = await this.idempotencyService.execute<DeliveryDetail>({
          tx,
          companyId,
          endpoint: 'POST:/routepulse/deliveries',
          idempotencyKey,
          requestPayload: input,
          statusCode: 201,
          execute: async () => {
            const order = await this.salesFulfillmentService.getOrderForDelivery(
              tx,
              companyId,
              input.salesOrderId,
            );

            const orderItemMap = new Map(order.items.map((item) => [item.id, item]));

            const allocatedRows = await tx
              .select({
                salesOrderItemId: deliveryItems.salesOrderItemId,
                allocatedQuantity: sql<number>`coalesce(sum(${deliveryItems.quantity}), 0)::int`,
              })
              .from(deliveryItems)
              .innerJoin(
                deliveries,
                and(
                  eq(deliveries.companyId, deliveryItems.companyId),
                  eq(deliveries.id, deliveryItems.deliveryId),
                ),
              )
              .where(
                and(
                  eq(deliveryItems.companyId, companyId),
                  eq(deliveries.salesOrderId, order.id),
                  notInArray(deliveries.status, NON_ALLOCATING_STATUSES),
                ),
              )
              .groupBy(deliveryItems.salesOrderItemId);

            const allocatedMap = new Map(
              allocatedRows.map((row) => [row.salesOrderItemId, Number(row.allocatedQuantity)]),
            );

            const details: Array<{ field: string; message: string }> = [];
            input.items.forEach((reqItem, index) => {
              const orderItem = orderItemMap.get(reqItem.salesOrderItemId);
              if (!orderItem) {
                details.push({
                  field: `items.${index}.salesOrderItemId`,
                  message: 'Sales order item does not belong to this sales order.',
                });
                return;
              }

              const alreadyAllocated = allocatedMap.get(reqItem.salesOrderItemId) ?? 0;
              const remaining = orderItem.quantity - alreadyAllocated;
              if (reqItem.quantity > remaining) {
                details.push({
                  field: `items.${index}.quantity`,
                  message: `Requested quantity (${reqItem.quantity}) exceeds remaining allocatable quantity (${remaining}) for ${orderItem.skuSnapshot}.`,
                });
              }
            });

            if (details.length > 0) {
              throw new AppError(
                'VALIDATION_ERROR',
                422,
                'One or more delivery items exceed eligible sales order quantities.',
                details,
              );
            }

            const deliveryDate = input.deliveryDate ?? new Date().toISOString().slice(0, 10);
            const deliveryAddressSnapshot =
              input.deliveryAddressSnapshot?.trim() ||
              order.customer.shippingAddress?.trim() ||
              order.customer.billingAddress?.trim() ||
              'Address not provided';
            const recipientName = input.recipientName?.trim() || order.customer.name;
            const recipientPhone = input.recipientPhone?.trim() || order.customer.phone || null;
            const deliveryNumber = generateDeliveryNumber(deliveryDate);

            const [created] = await tx
              .insert(deliveries)
              .values({
                companyId,
                salesOrderId: order.id,
                deliveryNumber,
                deliveryDate,
                status: 'PENDING',
                deliveryAddressSnapshot,
                recipientName,
                recipientPhone,
                notes: input.notes ?? null,
                createdBy: userId,
              })
              .returning();

            await tx.insert(deliveryItems).values(
              input.items.map((reqItem) => {
                const orderItem = orderItemMap.get(reqItem.salesOrderItemId)!;
                return {
                  companyId,
                  deliveryId: created.id,
                  salesOrderItemId: orderItem.id,
                  productVariantId: orderItem.productVariantId,
                  productNameSnapshot: orderItem.productNameSnapshot,
                  skuSnapshot: orderItem.skuSnapshot,
                  quantity: reqItem.quantity,
                };
              }),
            );

            await this.outboxService.enqueue(tx, {
              companyId,
              eventType: 'routepulse.delivery.created.v1',
              aggregateType: 'delivery',
              aggregateId: created.id,
              payload: {
                deliveryId: created.id,
                deliveryNumber: created.deliveryNumber,
                salesOrderId: order.id,
                salesOrderNumber: order.orderNumber,
                status: created.status,
              },
            });

            await this.auditLogsService.record(tx, {
              companyId,
              userId,
              action: 'delivery.created',
              entityType: 'delivery',
              entityId: created.id,
              newValues: {
                deliveryNumber: created.deliveryNumber,
                salesOrderId: order.id,
                status: created.status,
                itemCount: input.items.length,
              },
              ipAddress: ipAddress ?? null,
            });

            return this.buildDetail(tx, companyId, created.id);
          },
        });

        return result.data;
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'A delivery with this number already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateDeliveryInput,
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .for('update');

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (!UPDATABLE_STATUSES.has(existing.status)) {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Delivery in status ${existing.status} cannot be updated.`,
        );
      }

      let nextAddress: string | undefined;
      if (input.deliveryAddressSnapshot !== undefined) {
        const trimmed = input.deliveryAddressSnapshot?.trim() ?? '';
        if (!trimmed) {
          throw new AppError('VALIDATION_ERROR', 422, 'Delivery address cannot be empty.', [
            { field: 'deliveryAddressSnapshot', message: 'A delivery address is required.' },
          ]);
        }
        nextAddress = trimmed;
      }

      const [updated] = await tx
        .update(deliveries)
        .set({
          ...(input.deliveryDate !== undefined ? { deliveryDate: input.deliveryDate } : {}),
          ...(nextAddress !== undefined ? { deliveryAddressSnapshot: nextAddress } : {}),
          ...(input.recipientName !== undefined
            ? { recipientName: input.recipientName?.trim() || null }
            : {}),
          ...(input.recipientPhone !== undefined
            ? { recipientPhone: input.recipientPhone?.trim() || null }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'delivery.updated',
        entityType: 'delivery',
        entityId: id,
        oldValues: {
          deliveryDate: existing.deliveryDate,
          deliveryAddressSnapshot: existing.deliveryAddressSnapshot,
          recipientName: existing.recipientName,
          recipientPhone: existing.recipientPhone,
          notes: existing.notes,
        },
        newValues: {
          deliveryDate: updated.deliveryDate,
          deliveryAddressSnapshot: updated.deliveryAddressSnapshot,
          recipientName: updated.recipientName,
          recipientPhone: updated.recipientPhone,
          notes: updated.notes,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, id);
    });
  }

  async assign(
    companyId: string,
    userId: string,
    id: string,
    input: AssignDeliveryInput,
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [delivery] = await tx
        .select()
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .for('update');

      if (!delivery) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (!ASSIGNABLE_STATUSES.has(delivery.status)) {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Delivery in status ${delivery.status} cannot be assigned.`,
        );
      }

      const [driver] = await tx
        .select()
        .from(drivers)
        .where(
          and(
            eq(drivers.companyId, companyId),
            eq(drivers.id, input.driverId),
            isNull(drivers.deletedAt),
          ),
        )
        .for('update');

      if (!driver) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
      }
      if (driver.status !== 'ACTIVE') {
        throw new AppError('CONFLICT', 409, 'Only ACTIVE drivers can be assigned to deliveries.');
      }

      const [vehicle] = await tx
        .select()
        .from(vehicles)
        .where(
          and(
            eq(vehicles.companyId, companyId),
            eq(vehicles.id, input.vehicleId),
            isNull(vehicles.deletedAt),
          ),
        )
        .for('update');

      if (!vehicle) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Vehicle not found.');
      }
      if (vehicle.status !== 'ACTIVE') {
        throw new AppError('CONFLICT', 409, 'Only ACTIVE vehicles can be assigned to deliveries.');
      }

      const [conflictingDriver] = await tx
        .select({ id: deliveryAssignments.id })
        .from(deliveryAssignments)
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.driverId, input.driverId),
            eq(deliveryAssignments.status, 'IN_TRANSIT'),
          ),
        )
        .limit(1);

      if (conflictingDriver) {
        throw new AppError(
          'CONFLICTING_ASSIGNMENT',
          409,
          'Driver is currently assigned to an IN_TRANSIT delivery.',
        );
      }

      const [conflictingVehicle] = await tx
        .select({ id: deliveryAssignments.id })
        .from(deliveryAssignments)
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.vehicleId, input.vehicleId),
            eq(deliveryAssignments.status, 'IN_TRANSIT'),
          ),
        )
        .limit(1);

      if (conflictingVehicle) {
        throw new AppError(
          'CONFLICTING_ASSIGNMENT',
          409,
          'Vehicle is currently assigned to an IN_TRANSIT delivery.',
        );
      }

      const now = new Date();
      await tx
        .update(deliveryAssignments)
        .set({ status: 'CANCELLED', updatedAt: now })
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.deliveryId, id),
            eq(deliveryAssignments.status, 'ASSIGNED'),
          ),
        );

      const [assignment] = await tx
        .insert(deliveryAssignments)
        .values({
          companyId,
          deliveryId: id,
          driverId: input.driverId,
          vehicleId: input.vehicleId,
          status: 'ASSIGNED',
          assignedAt: now,
          createdBy: userId,
        })
        .returning();

      await tx
        .update(deliveries)
        .set({
          status: 'ASSIGNED',
          ...(delivery.status === 'FAILED' ? { failureReason: null } : {}),
          updatedAt: now,
        })
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)));

      await this.outboxService.enqueue(tx, {
        companyId,
        eventType: 'routepulse.delivery.assigned.v1',
        aggregateType: 'delivery',
        aggregateId: id,
        payload: {
          deliveryId: id,
          deliveryNumber: delivery.deliveryNumber,
          salesOrderId: delivery.salesOrderId,
          assignmentId: assignment.id,
          driverId: input.driverId,
          vehicleId: input.vehicleId,
          assignedAt: now.toISOString(),
        },
      });

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'delivery.assigned',
        entityType: 'delivery',
        entityId: id,
        oldValues: { status: delivery.status },
        newValues: {
          status: 'ASSIGNED',
          assignmentId: assignment.id,
          driverId: input.driverId,
          vehicleId: input.vehicleId,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, id);
    });
  }

  async start(
    companyId: string,
    userId: string,
    id: string,
    actorPermissions: readonly string[],
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [delivery] = await tx
          .select()
          .from(deliveries)
          .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
          .for('update');

        if (!delivery) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
        }

        if (isRestrictedToOwnDriver(actorPermissions)) {
          await this.assertDriverOwnsActiveAssignment(tx, companyId, id, userId);
        }

        if (delivery.status !== 'ASSIGNED') {
          throw new AppError(
            'INVALID_STATUS_TRANSITION',
            409,
            `Delivery in status ${delivery.status} cannot be started.`,
          );
        }

        const [assignment] = await tx
          .select()
          .from(deliveryAssignments)
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.deliveryId, id),
              eq(deliveryAssignments.status, 'ASSIGNED'),
            ),
          )
          .orderBy(
            desc(deliveryAssignments.assignedAt),
            desc(deliveryAssignments.createdAt),
            desc(deliveryAssignments.id),
          )
          .for('update')
          .limit(1);

        if (!assignment) {
          throw new AppError(
            'INVALID_STATUS_TRANSITION',
            409,
            'Delivery has no active assignment to start.',
          );
        }

        const [driver] = await tx
          .select()
          .from(drivers)
          .where(
            and(
              eq(drivers.companyId, companyId),
              eq(drivers.id, assignment.driverId),
              isNull(drivers.deletedAt),
            ),
          )
          .for('update');

        if (!driver || driver.status !== 'ACTIVE') {
          throw new AppError('CONFLICT', 409, 'Assigned driver is no longer active.');
        }

        const [vehicle] = await tx
          .select()
          .from(vehicles)
          .where(
            and(
              eq(vehicles.companyId, companyId),
              eq(vehicles.id, assignment.vehicleId),
              isNull(vehicles.deletedAt),
            ),
          )
          .for('update');

        if (!vehicle || vehicle.status !== 'ACTIVE') {
          throw new AppError('CONFLICT', 409, 'Assigned vehicle is no longer active.');
        }

        const [conflictingDriver] = await tx
          .select({ id: deliveryAssignments.id })
          .from(deliveryAssignments)
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.driverId, assignment.driverId),
              eq(deliveryAssignments.status, 'IN_TRANSIT'),
            ),
          )
          .limit(1);

        if (conflictingDriver) {
          throw new AppError(
            'CONFLICTING_ASSIGNMENT',
            409,
            'Driver already has an active IN_TRANSIT delivery.',
          );
        }

        const [conflictingVehicle] = await tx
          .select({ id: deliveryAssignments.id })
          .from(deliveryAssignments)
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.vehicleId, assignment.vehicleId),
              eq(deliveryAssignments.status, 'IN_TRANSIT'),
            ),
          )
          .limit(1);

        if (conflictingVehicle) {
          throw new AppError(
            'CONFLICTING_ASSIGNMENT',
            409,
            'Vehicle already has an active IN_TRANSIT delivery.',
          );
        }

        const now = new Date();
        await tx
          .update(deliveryAssignments)
          .set({
            status: 'IN_TRANSIT',
            startedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.id, assignment.id),
            ),
          );

        await tx
          .update(drivers)
          .set({
            availabilityStatus: 'ON_DELIVERY',
            updatedAt: now,
          })
          .where(and(eq(drivers.companyId, companyId), eq(drivers.id, assignment.driverId)));

        // Guard against double-deducting inventory when rescheduling a FAILED delivery
        if (!delivery.dispatchedAt) {
          const [order] = await tx
            .select({ warehouseId: salesOrders.warehouseId })
            .from(salesOrders)
            .where(
              and(
                eq(salesOrders.companyId, companyId),
                eq(salesOrders.id, delivery.salesOrderId),
              ),
            )
            .limit(1);

          if (!order) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Originating sales order not found.');
          }

          const items = await tx
            .select({
              productVariantId: deliveryItems.productVariantId,
              quantity: deliveryItems.quantity,
            })
            .from(deliveryItems)
            .where(
              and(eq(deliveryItems.companyId, companyId), eq(deliveryItems.deliveryId, id)),
            );

          await this.salesFulfillmentService.deductReservedStockOnDispatch(tx, {
            companyId,
            userId,
            warehouseId: order.warehouseId,
            deliveryId: delivery.id,
            deliveryNumber: delivery.deliveryNumber,
            items,
          });
        }

        await tx
          .update(deliveries)
          .set({
            status: 'IN_TRANSIT',
            dispatchedAt: delivery.dispatchedAt ?? now,
            updatedAt: now,
          })
          .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)));

        await this.outboxService.enqueue(tx, {
          companyId,
          eventType: 'routepulse.delivery.in_transit.v1',
          aggregateType: 'delivery',
          aggregateId: id,
          payload: {
            deliveryId: id,
            deliveryNumber: delivery.deliveryNumber,
            salesOrderId: delivery.salesOrderId,
            assignmentId: assignment.id,
            driverId: assignment.driverId,
            vehicleId: assignment.vehicleId,
            startedAt: now.toISOString(),
          },
        });

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'delivery.started',
          entityType: 'delivery',
          entityId: id,
          oldValues: { status: delivery.status },
          newValues: {
            status: 'IN_TRANSIT',
            assignmentId: assignment.id,
            driverId: assignment.driverId,
            vehicleId: assignment.vehicleId,
            stockDeducted: !delivery.dispatchedAt,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildDetail(tx, companyId, id);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        if (pgErr.constraint === 'delivery_assignments_active_driver_uq') {
          throw new AppError(
            'CONFLICTING_ASSIGNMENT',
            409,
            'Driver already has an active IN_TRANSIT delivery.',
          );
        }
        if (pgErr.constraint === 'delivery_assignments_active_vehicle_uq') {
          throw new AppError(
            'CONFLICTING_ASSIGNMENT',
            409,
            'Vehicle already has an active IN_TRANSIT delivery.',
          );
        }
        throw new AppError(
          'CONFLICTING_ASSIGNMENT',
          409,
          'Driver or vehicle already has an active IN_TRANSIT delivery.',
        );
      }
      throw error;
    }
  }

  async complete(
    companyId: string,
    userId: string,
    id: string,
    input: CompleteDeliveryInput,
    actorPermissions: readonly string[],
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [delivery] = await tx
          .select()
          .from(deliveries)
          .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
          .for('update');

        if (!delivery) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
        }

        if (isRestrictedToOwnDriver(actorPermissions)) {
          await this.assertDriverOwnsActiveAssignment(tx, companyId, id, userId);
        }

        if (delivery.status !== 'IN_TRANSIT') {
          throw new AppError(
            'INVALID_STATUS_TRANSITION',
            409,
            `Delivery in status ${delivery.status} cannot be completed.`,
          );
        }

        const [assignment] = await tx
          .select()
          .from(deliveryAssignments)
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.deliveryId, id),
              eq(deliveryAssignments.status, 'IN_TRANSIT'),
            ),
          )
          .for('update')
          .limit(1);

        if (!assignment) {
          throw new AppError(
            'INVALID_STATUS_TRANSITION',
            409,
            'Delivery has no active IN_TRANSIT assignment to complete.',
          );
        }

        if (input.recipientSignatureFileId) {
          await this.filesService.getAuthorizedFile(tx, companyId, input.recipientSignatureFileId);
        }

        const now = new Date();
        const deliveredAtDate = new Date(input.deliveredAt);

        await tx.insert(proofOfDelivery).values({
          companyId,
          deliveryId: id,
          receivedBy: input.receivedBy,
          recipientSignatureFileId: input.recipientSignatureFileId ?? null,
          notes: input.notes ?? null,
          deliveredAt: deliveredAtDate,
          createdBy: userId,
        });

        await tx
          .update(deliveryAssignments)
          .set({
            status: 'COMPLETED',
            completedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.id, assignment.id),
            ),
          );

        await tx
          .update(drivers)
          .set({
            availabilityStatus: 'AVAILABLE',
            updatedAt: now,
          })
          .where(
            and(
              eq(drivers.companyId, companyId),
              eq(drivers.id, assignment.driverId),
              eq(drivers.availabilityStatus, 'ON_DELIVERY'),
            ),
          );

        await tx
          .update(deliveries)
          .set({
            status: 'DELIVERED',
            deliveredAt: deliveredAtDate,
            updatedAt: now,
          })
          .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)));

        const [soItems, deliveredTotals] = await Promise.all([
          tx
            .select({
              id: salesOrderItems.id,
              quantity: salesOrderItems.quantity,
            })
            .from(salesOrderItems)
            .where(
              and(
                eq(salesOrderItems.companyId, companyId),
                eq(salesOrderItems.salesOrderId, delivery.salesOrderId),
              ),
            ),
          tx
            .select({
              salesOrderItemId: deliveryItems.salesOrderItemId,
              deliveredQuantity: sql<number>`coalesce(sum(${deliveryItems.quantity}), 0)::int`,
            })
            .from(deliveryItems)
            .innerJoin(
              deliveries,
              and(
                eq(deliveries.companyId, deliveryItems.companyId),
                eq(deliveries.id, deliveryItems.deliveryId),
              ),
            )
            .where(
              and(
                eq(deliveryItems.companyId, companyId),
                eq(deliveries.salesOrderId, delivery.salesOrderId),
                eq(deliveries.status, 'DELIVERED'),
              ),
            )
            .groupBy(deliveryItems.salesOrderItemId),
        ]);

        const deliveredMap = new Map(
          deliveredTotals.map((row) => [row.salesOrderItemId, Number(row.deliveredQuantity)]),
        );
        const allItemsDelivered =
          soItems.length > 0 &&
          soItems.every((item) => (deliveredMap.get(item.id) ?? 0) >= item.quantity);

        await this.outboxService.enqueue(tx, {
          companyId,
          eventType: 'routepulse.delivery.delivered.v1',
          aggregateType: 'delivery',
          aggregateId: id,
          payload: {
            deliveryId: id,
            deliveryNumber: delivery.deliveryNumber,
            salesOrderId: delivery.salesOrderId,
            deliveredAt: deliveredAtDate.toISOString(),
            receivedBy: input.receivedBy,
            allItemsDelivered,
            anyItemDelivered: true,
          },
        });

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'delivery.completed',
          entityType: 'delivery',
          entityId: id,
          oldValues: { status: delivery.status },
          newValues: {
            status: 'DELIVERED',
            deliveredAt: deliveredAtDate.toISOString(),
            receivedBy: input.receivedBy,
            allItemsDelivered,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildDetail(tx, companyId, id);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          'Proof of delivery has already been recorded for this delivery.',
        );
      }
      throw error;
    }
  }

  async fail(
    companyId: string,
    userId: string,
    id: string,
    input: FailDeliveryInput,
    actorPermissions: readonly string[],
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [delivery] = await tx
        .select()
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .for('update');

      if (!delivery) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (isRestrictedToOwnDriver(actorPermissions)) {
        await this.assertDriverOwnsActiveAssignment(tx, companyId, id, userId);
      }

      if (delivery.status !== 'IN_TRANSIT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Delivery in status ${delivery.status} cannot be marked as failed.`,
        );
      }

      const [assignment] = await tx
        .select()
        .from(deliveryAssignments)
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.deliveryId, id),
            eq(deliveryAssignments.status, 'IN_TRANSIT'),
          ),
        )
        .for('update')
        .limit(1);

      const now = new Date();
      if (assignment) {
        await tx
          .update(deliveryAssignments)
          .set({
            status: 'COMPLETED',
            completedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(deliveryAssignments.companyId, companyId),
              eq(deliveryAssignments.id, assignment.id),
            ),
          );

        await tx
          .update(drivers)
          .set({
            availabilityStatus: 'AVAILABLE',
            updatedAt: now,
          })
          .where(
            and(
              eq(drivers.companyId, companyId),
              eq(drivers.id, assignment.driverId),
              eq(drivers.availabilityStatus, 'ON_DELIVERY'),
            ),
          );
      }

      await tx
        .update(deliveries)
        .set({
          status: 'FAILED',
          failureReason: input.failureReason,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          updatedAt: now,
        })
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)));

      // Intentionally does NOT auto-increase inventory; warehouse return requires explicit returnToWarehouse()
      await this.outboxService.enqueue(tx, {
        companyId,
        eventType: 'routepulse.delivery.failed.v1',
        aggregateType: 'delivery',
        aggregateId: id,
        payload: {
          deliveryId: id,
          deliveryNumber: delivery.deliveryNumber,
          salesOrderId: delivery.salesOrderId,
          failureReason: input.failureReason,
          failedAt: now.toISOString(),
        },
      });

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'delivery.failed',
        entityType: 'delivery',
        entityId: id,
        oldValues: { status: delivery.status },
        newValues: {
          status: 'FAILED',
          failureReason: input.failureReason,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, id);
    });
  }

  async returnToWarehouse(
    companyId: string,
    userId: string,
    id: string,
    input: ReturnDeliveryInput,
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [delivery] = await tx
        .select()
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .for('update');

      if (!delivery) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (delivery.status !== 'FAILED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Only FAILED deliveries can be returned to warehouse (current status: ${delivery.status}).`,
        );
      }

      let warehouseId = input.warehouseId;
      if (!warehouseId) {
        const [order] = await tx
          .select({ warehouseId: salesOrders.warehouseId })
          .from(salesOrders)
          .where(
            and(
              eq(salesOrders.companyId, companyId),
              eq(salesOrders.id, delivery.salesOrderId),
            ),
          )
          .limit(1);

        if (!order) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Originating sales order not found.');
        }
        warehouseId = order.warehouseId;
      }

      const items = await tx
        .select({
          productVariantId: deliveryItems.productVariantId,
          quantity: deliveryItems.quantity,
        })
        .from(deliveryItems)
        .where(and(eq(deliveryItems.companyId, companyId), eq(deliveryItems.deliveryId, id)));

      await this.salesFulfillmentService.returnStockFromFailedDelivery(tx, {
        companyId,
        userId,
        warehouseId,
        deliveryId: delivery.id,
        deliveryNumber: delivery.deliveryNumber,
        items,
        notes: input.notes ?? null,
      });

      const now = new Date();
      await tx
        .update(deliveries)
        .set({
          status: 'RETURNED',
          returnedAt: now,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          updatedAt: now,
        })
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)));

      await this.outboxService.enqueue(tx, {
        companyId,
        eventType: 'routepulse.delivery.returned.v1',
        aggregateType: 'delivery',
        aggregateId: id,
        payload: {
          deliveryId: id,
          deliveryNumber: delivery.deliveryNumber,
          salesOrderId: delivery.salesOrderId,
          warehouseId,
          returnedAt: now.toISOString(),
        },
      });

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'delivery.returned',
        entityType: 'delivery',
        entityId: id,
        oldValues: { status: delivery.status },
        newValues: {
          status: 'RETURNED',
          warehouseId,
          returnedAt: now.toISOString(),
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, id);
    });
  }

  async cancel(
    companyId: string,
    userId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<DeliveryDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [delivery] = await tx
        .select()
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)))
        .for('update');

      if (!delivery) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (!CANCELLABLE_STATUSES.has(delivery.status)) {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Delivery in status ${delivery.status} cannot be cancelled.`,
        );
      }

      const now = new Date();
      await tx
        .update(deliveryAssignments)
        .set({ status: 'CANCELLED', updatedAt: now })
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.deliveryId, id),
            eq(deliveryAssignments.status, 'ASSIGNED'),
          ),
        );

      await tx
        .update(deliveries)
        .set({ status: 'CANCELLED', updatedAt: now })
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, id)));

      await this.outboxService.enqueue(tx, {
        companyId,
        eventType: 'routepulse.delivery.cancelled.v1',
        aggregateType: 'delivery',
        aggregateId: id,
        payload: {
          deliveryId: id,
          deliveryNumber: delivery.deliveryNumber,
          salesOrderId: delivery.salesOrderId,
          cancelledAt: now.toISOString(),
        },
      });

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'delivery.cancelled',
        entityType: 'delivery',
        entityId: id,
        oldValues: { status: delivery.status },
        newValues: { status: 'CANCELLED' },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, id);
    });
  }

  async presignAttachment(
    companyId: string,
    userId: string,
    deliveryId: string,
    input: PresignDeliveryAttachmentInput,
    actorPermissions: readonly string[],
  ): Promise<PresignedUploadResponse> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [delivery] = await tx
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, deliveryId)))
        .limit(1);

      if (!delivery) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
      }

      if (isRestrictedToOwnDriver(actorPermissions)) {
        await this.assertDriverOwnsCurrentAssignment(tx, companyId, deliveryId, userId);
      }

      const result = await this.filesService.createPresignedDeliveryProofUpload(tx, {
        companyId,
        userId,
        deliveryId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSize: input.fileSize,
      });

      return {
        fileId: result.file.id,
        objectKey: result.file.storageKey,
        uploadUrl: result.uploadUrl,
        mimeType: result.file.mimeType as AllowedPodMimeType,
        fileSize: result.file.fileSize,
        expiresAt: new Date(Date.now() + result.expiresInSeconds * 1000).toISOString(),
      };
    });
  }

  async attachEvidence(
    companyId: string,
    userId: string,
    deliveryId: string,
    input: AttachDeliveryEvidenceInput,
    actorPermissions: readonly string[],
    ipAddress?: string | null,
  ): Promise<DeliveryAttachmentSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [delivery] = await tx
          .select({ id: deliveries.id })
          .from(deliveries)
          .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, deliveryId)))
          .limit(1);

        if (!delivery) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
        }

        if (isRestrictedToOwnDriver(actorPermissions)) {
          await this.assertDriverOwnsCurrentAssignment(tx, companyId, deliveryId, userId);
        }

        const file = await this.filesService.getAuthorizedFile(tx, companyId, input.fileId);

        const [attachment] = await tx
          .insert(deliveryAttachments)
          .values({
            companyId,
            deliveryId,
            fileId: file.id,
            attachmentType: input.attachmentType,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'delivery.attachment_added',
          entityType: 'delivery',
          entityId: deliveryId,
          newValues: {
            attachmentId: attachment.id,
            fileId: file.id,
            attachmentType: attachment.attachmentType,
          },
          ipAddress: ipAddress ?? null,
        });

        const [fileWithUrl] = await this.filesService.attachDownloadUrls([
          { id: file.id, storageKey: file.storageKey },
        ]);

        return {
          id: attachment.id,
          deliveryId: attachment.deliveryId,
          fileId: file.id,
          fileName: file.originalName,
          mimeType: file.mimeType,
          fileSize: file.fileSize,
          attachmentType: attachment.attachmentType as DeliveryAttachmentType,
          downloadUrl: fileWithUrl?.downloadUrl ?? null,
          uploadedBy: file.uploadedBy ?? null,
          createdAt: attachment.createdAt.toISOString(),
        };
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'This file is already attached to this delivery.');
      }
      throw error;
    }
  }

  async listBySalesOrder(
    companyId: string,
    salesOrderId: string,
  ): Promise<SalesOrderDeliveriesResult> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [soItems, rows] = await Promise.all([
        tx
          .select({
            id: salesOrderItems.id,
            quantity: salesOrderItems.quantity,
          })
          .from(salesOrderItems)
          .where(
            and(
              eq(salesOrderItems.companyId, companyId),
              eq(salesOrderItems.salesOrderId, salesOrderId),
            ),
          ),
        tx
          .select({
            delivery: deliveries,
            salesOrderNumber: salesOrders.orderNumber,
            customerId: customers.id,
            customerName: customers.name,
            warehouseId: warehouses.id,
            warehouseName: warehouses.name,
          })
          .from(deliveries)
          .innerJoin(
            salesOrders,
            and(
              eq(salesOrders.companyId, deliveries.companyId),
              eq(salesOrders.id, deliveries.salesOrderId),
            ),
          )
          .innerJoin(
            customers,
            and(
              eq(customers.companyId, salesOrders.companyId),
              eq(customers.id, salesOrders.customerId),
            ),
          )
          .innerJoin(
            warehouses,
            and(
              eq(warehouses.companyId, salesOrders.companyId),
              eq(warehouses.id, salesOrders.warehouseId),
            ),
          )
          .where(
            and(
              eq(deliveries.companyId, companyId),
              eq(deliveries.salesOrderId, salesOrderId),
            ),
          )
          .orderBy(desc(deliveries.createdAt), asc(deliveries.id)),
      ]);

      const summaries = await this.hydrateDeliverySummaries(tx, companyId, rows);

      const allocatedRows = await tx
        .select({
          salesOrderItemId: deliveryItems.salesOrderItemId,
          allocatedQuantity: sql<number>`coalesce(sum(${deliveryItems.quantity}), 0)::int`,
        })
        .from(deliveryItems)
        .innerJoin(
          deliveries,
          and(
            eq(deliveries.companyId, deliveryItems.companyId),
            eq(deliveries.id, deliveryItems.deliveryId),
          ),
        )
        .where(
          and(
            eq(deliveryItems.companyId, companyId),
            eq(deliveries.salesOrderId, salesOrderId),
            notInArray(deliveries.status, NON_ALLOCATING_STATUSES),
          ),
        )
        .groupBy(deliveryItems.salesOrderItemId);

      const allocatedMap = new Map(
        allocatedRows.map((row) => [row.salesOrderItemId, Number(row.allocatedQuantity)]),
      );
      const remainingByOrderItemId: Record<string, number> = {};
      for (const item of soItems) {
        remainingByOrderItemId[item.id] = Math.max(
          0,
          item.quantity - (allocatedMap.get(item.id) ?? 0),
        );
      }

      return {
        deliveries: summaries,
        remainingByOrderItemId,
      };
    });
  }
}
