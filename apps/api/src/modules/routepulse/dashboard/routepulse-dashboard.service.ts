import { Injectable } from '@nestjs/common';
import type {
  DashboardDeliveryItem,
  DeliveryStatus,
  DeliveryStatusCounts,
  RoutePulseDashboardQuery,
  RoutePulseDashboardSummary,
} from '@workspace/shared';
import { and, asc, desc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  deliveries,
  deliveryAssignments,
  drivers,
  salesOrders,
  vehicles,
} from '../../../infrastructure/database/schema';

interface DashboardDeliveryBaseRow {
  id: string;
  deliveryNumber: string;
  deliveryDate: string;
  status: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerName: string;
  failureReason: string | null;
  updatedAt: Date;
  createdAt: Date;
}

interface LatestAssignmentInfo {
  driverName: string;
  vehicleRegistration: string;
}

const ACTION_NEEDED_STATUSES: DeliveryStatus[] = ['PENDING', 'ASSIGNED', 'FAILED'];

function createEmptyDeliveryStatusCounts(): DeliveryStatusCounts {
  return {
    PENDING: 0,
    ASSIGNED: 0,
    IN_TRANSIT: 0,
    DELIVERED: 0,
    FAILED: 0,
    RETURNED: 0,
    CANCELLED: 0,
  };
}

function isDeliveryStatusKey(
  value: string,
  counts: DeliveryStatusCounts,
): value is DeliveryStatus {
  return Object.hasOwn(counts, value);
}

@Injectable()
export class RoutePulseDashboardService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getSummary(
    companyId: string,
    query: RoutePulseDashboardQuery,
  ): Promise<RoutePulseDashboardSummary> {
    const recentLimit = query.recentLimit;

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const statusRows = await tx
        .select({
          status: deliveries.status,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(deliveries)
        .where(eq(deliveries.companyId, companyId))
        .groupBy(deliveries.status);

      const deliveriesByStatus = createEmptyDeliveryStatusCounts();
      for (const row of statusRows) {
        if (isDeliveryStatusKey(row.status, deliveriesByStatus)) {
          deliveriesByStatus[row.status] = Number(row.count);
        }
      }

      const totalDeliveries =
        deliveriesByStatus.PENDING +
        deliveriesByStatus.ASSIGNED +
        deliveriesByStatus.IN_TRANSIT +
        deliveriesByStatus.DELIVERED +
        deliveriesByStatus.FAILED +
        deliveriesByStatus.RETURNED +
        deliveriesByStatus.CANCELLED;

      const terminalCount =
        deliveriesByStatus.DELIVERED + deliveriesByStatus.FAILED + deliveriesByStatus.RETURNED;
      const completionRatePercent =
        terminalCount === 0
          ? null
          : Math.round((deliveriesByStatus.DELIVERED / terminalCount) * 1000) / 10;

      const [driverCounts] = await tx
        .select({
          activeDrivers: sql<number>`COUNT(*) FILTER (WHERE ${drivers.status} = 'ACTIVE')::int`,
          availableDrivers: sql<number>`COUNT(*) FILTER (WHERE ${drivers.status} = 'ACTIVE' AND ${drivers.availabilityStatus} = 'AVAILABLE')::int`,
          onDeliveryDrivers: sql<number>`COUNT(*) FILTER (WHERE ${drivers.status} = 'ACTIVE' AND ${drivers.availabilityStatus} = 'ON_DELIVERY')::int`,
        })
        .from(drivers)
        .where(and(eq(drivers.companyId, companyId), isNull(drivers.deletedAt)));

      const [vehicleCounts] = await tx
        .select({
          activeVehicles: sql<number>`COUNT(*) FILTER (WHERE ${vehicles.status} = 'ACTIVE')::int`,
        })
        .from(vehicles)
        .where(and(eq(vehicles.companyId, companyId), isNull(vehicles.deletedAt)));

      const [inTransitVehicleCounts] = await tx
        .select({
          vehiclesInTransit: sql<number>`COUNT(DISTINCT ${deliveryAssignments.vehicleId})::int`,
        })
        .from(deliveryAssignments)
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.status, 'IN_TRANSIT'),
          ),
        );

      const actionPriority = sql<number>`CASE ${deliveries.status}
        WHEN 'FAILED' THEN 0
        WHEN 'PENDING' THEN 1
        WHEN 'ASSIGNED' THEN 2
        ELSE 3
      END`;

      const actionNeededRows = await this.fetchDeliveryRows(tx, companyId, {
        statuses: ACTION_NEEDED_STATUSES,
        orderBy: [
          actionPriority,
          asc(deliveries.deliveryDate),
          asc(deliveries.createdAt),
          asc(deliveries.id),
        ],
        limit: recentLimit,
      });

      const recentRows = await this.fetchDeliveryRows(tx, companyId, {
        orderBy: [desc(deliveries.updatedAt), desc(deliveries.createdAt), desc(deliveries.id)],
        limit: recentLimit,
      });

      const uniqueDeliveryIds = Array.from(
        new Set([...actionNeededRows.map((row) => row.id), ...recentRows.map((row) => row.id)]),
      );

      const latestAssignmentMap = await this.fetchLatestAssignmentsByDeliveryIds(
        tx,
        companyId,
        uniqueDeliveryIds,
      );

      return {
        totalDeliveries,
        deliveriesByStatus,
        activeDrivers: Number(driverCounts?.activeDrivers ?? 0),
        availableDrivers: Number(driverCounts?.availableDrivers ?? 0),
        onDeliveryDrivers: Number(driverCounts?.onDeliveryDrivers ?? 0),
        activeVehicles: Number(vehicleCounts?.activeVehicles ?? 0),
        vehiclesInTransit: Number(inTransitVehicleCounts?.vehiclesInTransit ?? 0),
        completionRatePercent,
        actionNeededDeliveries: actionNeededRows.map((row) =>
          this.mapDeliveryItem(row, latestAssignmentMap.get(row.id)),
        ),
        recentDeliveries: recentRows.map((row) =>
          this.mapDeliveryItem(row, latestAssignmentMap.get(row.id)),
        ),
      };
    });
  }

  private async fetchDeliveryRows(
    tx: DrizzleTx,
    companyId: string,
    options: {
      statuses?: DeliveryStatus[];
      orderBy: SQL[];
      limit: number;
    },
  ): Promise<DashboardDeliveryBaseRow[]> {
    const conditions: SQL[] = [eq(deliveries.companyId, companyId)];
    if (options.statuses && options.statuses.length > 0) {
      conditions.push(inArray(deliveries.status, options.statuses));
    }

    return tx
      .select({
        id: deliveries.id,
        deliveryNumber: deliveries.deliveryNumber,
        deliveryDate: deliveries.deliveryDate,
        status: deliveries.status,
        salesOrderId: deliveries.salesOrderId,
        salesOrderNumber: salesOrders.orderNumber,
        customerName: customers.name,
        failureReason: deliveries.failureReason,
        updatedAt: deliveries.updatedAt,
        createdAt: deliveries.createdAt,
      })
      .from(deliveries)
      .innerJoin(
        salesOrders,
        and(eq(salesOrders.companyId, deliveries.companyId), eq(salesOrders.id, deliveries.salesOrderId)),
      )
      .innerJoin(
        customers,
        and(eq(customers.companyId, salesOrders.companyId), eq(customers.id, salesOrders.customerId)),
      )
      .where(and(...conditions))
      .orderBy(...options.orderBy)
      .limit(options.limit);
  }

  private async fetchLatestAssignmentsByDeliveryIds(
    tx: DrizzleTx,
    companyId: string,
    deliveryIds: string[],
  ): Promise<Map<string, LatestAssignmentInfo>> {
    const latestMap = new Map<string, LatestAssignmentInfo>();
    if (deliveryIds.length === 0) {
      return latestMap;
    }

    const assignmentRows = await tx
      .select({
        deliveryId: deliveryAssignments.deliveryId,
        driverName: drivers.name,
        vehicleRegistration: vehicles.registrationNumber,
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
      );

    for (const assignment of assignmentRows) {
      if (!latestMap.has(assignment.deliveryId)) {
        latestMap.set(assignment.deliveryId, {
          driverName: assignment.driverName,
          vehicleRegistration: assignment.vehicleRegistration,
        });
      }
    }

    return latestMap;
  }

  private mapDeliveryItem(
    row: DashboardDeliveryBaseRow,
    latestAssignment: LatestAssignmentInfo | undefined,
  ): DashboardDeliveryItem {
    return {
      id: row.id,
      deliveryNumber: row.deliveryNumber,
      deliveryDate: row.deliveryDate,
      status: row.status as DeliveryStatus,
      salesOrderId: row.salesOrderId,
      salesOrderNumber: row.salesOrderNumber,
      customerName: row.customerName,
      driverName: latestAssignment?.driverName ?? null,
      vehicleRegistration: latestAssignment?.vehicleRegistration ?? null,
      failureReason: row.failureReason ?? null,
      updatedAt: row.updatedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
