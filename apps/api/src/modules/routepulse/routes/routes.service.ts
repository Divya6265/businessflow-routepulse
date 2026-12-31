import { randomBytes } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import type {
  AddRouteStopInput,
  AssignRouteInput,
  CreateRouteInput,
  DeliveryStatus,
  PaginationMeta,
  ReorderRouteStopsInput,
  RouteDetail,
  RouteQuery,
  RouteStatus,
  RouteStopSummary,
  RouteSummary,
  UpdateRouteInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  deliveries,
  drivers,
  routeStops,
  routes,
  salesOrders,
  vehicles,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { NotificationsService } from '../../notifications/notifications.service';

const EDITABLE_ROUTE_STATUSES = new Set<string>(['DRAFT', 'PLANNED']);
const CANCELLABLE_ROUTE_STATUSES = new Set<string>(['DRAFT', 'PLANNED']);
const ACTIVE_ROUTE_STATUSES: RouteStatus[] = ['DRAFT', 'PLANNED', 'IN_PROGRESS'];
const TERMINAL_DELIVERY_STATUSES = new Set<string>(['DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED']);
const NON_PLANNABLE_DELIVERY_STATUSES = new Set<string>(['DELIVERED', 'RETURNED', 'CANCELLED']);

function generateRouteNumber(routeDate: string): string {
  const compactDate = routeDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `RTE-${compactDate}-${suffix}`;
}

function isRestrictedToOwnDriver(actorPermissions: readonly string[]): boolean {
  return (
    actorPermissions.includes('routepulse.route.view') &&
    !actorPermissions.includes('routepulse.route.update') &&
    !actorPermissions.includes('routepulse.route.create') &&
    actorPermissions.includes('routepulse.delivery.update_status')
  );
}

@Injectable()
export class RoutesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly idempotencyService: IdempotencyService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async lockRoute(tx: DrizzleTx, companyId: string, routeId: string) {
    const [route] = await tx
      .select()
      .from(routes)
      .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
      .for('update');

    if (!route) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Route not found.');
    }
    return route;
  }

  private async assertDriverAndVehicleActive(
    tx: DrizzleTx,
    companyId: string,
    driverId: string,
    vehicleId: string,
  ) {
    const [driver] = await tx
      .select({ id: drivers.id, name: drivers.name, status: drivers.status })
      .from(drivers)
      .where(and(eq(drivers.companyId, companyId), eq(drivers.id, driverId), isNull(drivers.deletedAt)));

    if (!driver) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
    }
    if (driver.status !== 'ACTIVE') {
      throw new AppError('VALIDATION_ERROR', 422, 'Inactive driver cannot be assigned to a route.');
    }

    const [vehicle] = await tx
      .select({
        id: vehicles.id,
        registrationNumber: vehicles.registrationNumber,
        status: vehicles.status,
      })
      .from(vehicles)
      .where(
        and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId), isNull(vehicles.deletedAt)),
      );

    if (!vehicle) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Vehicle not found.');
    }
    if (vehicle.status !== 'ACTIVE') {
      throw new AppError('VALIDATION_ERROR', 422, 'Inactive or maintenance vehicle cannot be assigned to a route.');
    }

    return { driver, vehicle };
  }

  private async assertDriverActiveOptional(
    tx: DrizzleTx,
    companyId: string,
    driverId: string | null | undefined,
  ) {
    if (!driverId) return;
    const [driver] = await tx
      .select({ id: drivers.id, status: drivers.status })
      .from(drivers)
      .where(and(eq(drivers.companyId, companyId), eq(drivers.id, driverId), isNull(drivers.deletedAt)));

    if (!driver) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
    }
    if (driver.status !== 'ACTIVE') {
      throw new AppError('VALIDATION_ERROR', 422, 'Inactive driver cannot be assigned to a route.');
    }
  }

  private async assertVehicleActiveOptional(
    tx: DrizzleTx,
    companyId: string,
    vehicleId: string | null | undefined,
  ) {
    if (!vehicleId) return;
    const [vehicle] = await tx
      .select({ id: vehicles.id, status: vehicles.status })
      .from(vehicles)
      .where(
        and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId), isNull(vehicles.deletedAt)),
      );

    if (!vehicle) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Vehicle not found.');
    }
    if (vehicle.status !== 'ACTIVE') {
      throw new AppError('VALIDATION_ERROR', 422, 'Inactive or maintenance vehicle cannot be assigned to a route.');
    }
  }

  private async assertDeliveryPlannable(
    tx: DrizzleTx,
    companyId: string,
    deliveryId: string,
    excludeRouteId?: string,
  ) {
    const [delivery] = await tx
      .select({
        id: deliveries.id,
        deliveryNumber: deliveries.deliveryNumber,
        status: deliveries.status,
      })
      .from(deliveries)
      .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, deliveryId)))
      .for('update');

    if (!delivery) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
    }
    if (NON_PLANNABLE_DELIVERY_STATUSES.has(delivery.status)) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        `Delivery ${delivery.deliveryNumber} cannot be added to a route while status is ${delivery.status}.`,
      );
    }

    const activeConditions = [
      eq(routeStops.companyId, companyId),
      eq(routeStops.deliveryId, deliveryId),
      inArray(routes.status, ACTIVE_ROUTE_STATUSES),
    ];
    if (excludeRouteId) {
      activeConditions.push(ne(routeStops.routeId, excludeRouteId));
    }

    const [existingActive] = await tx
      .select({ routeNumber: routes.routeNumber })
      .from(routeStops)
      .innerJoin(
        routes,
        and(eq(routes.companyId, routeStops.companyId), eq(routes.id, routeStops.routeId)),
      )
      .where(and(...activeConditions))
      .limit(1);

    if (existingActive) {
      throw new AppError(
        'CONFLICT',
        409,
        `Delivery ${delivery.deliveryNumber} is already assigned to active route ${existingActive.routeNumber}.`,
      );
    }

    return delivery;
  }

  private async hydrateSummaries(
    tx: DrizzleTx,
    companyId: string,
    rows: (typeof routes.$inferSelect)[],
  ): Promise<RouteSummary[]> {
    if (rows.length === 0) return [];

    const routeIds = rows.map((r) => r.id);
    const driverIds = [...new Set(rows.map((r) => r.driverId).filter((v): v is string => !!v))];
    const vehicleIds = [...new Set(rows.map((r) => r.vehicleId).filter((v): v is string => !!v))];

    const [driverRows, vehicleRows, stopStats] = await Promise.all([
      driverIds.length > 0
        ? tx
            .select({ id: drivers.id, name: drivers.name })
            .from(drivers)
            .where(and(eq(drivers.companyId, companyId), inArray(drivers.id, driverIds)))
        : Promise.resolve([]),
      vehicleIds.length > 0
        ? tx
            .select({ id: vehicles.id, registrationNumber: vehicles.registrationNumber })
            .from(vehicles)
            .where(and(eq(vehicles.companyId, companyId), inArray(vehicles.id, vehicleIds)))
        : Promise.resolve([]),
      tx
        .select({
          routeId: routeStops.routeId,
          stopCount: sql<number>`count(*)::int`,
          completedStopCount: sql<number>`count(*) filter (where ${deliveries.status} in ('DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED'))::int`,
        })
        .from(routeStops)
        .innerJoin(
          deliveries,
          and(
            eq(deliveries.companyId, routeStops.companyId),
            eq(deliveries.id, routeStops.deliveryId),
          ),
        )
        .where(and(eq(routeStops.companyId, companyId), inArray(routeStops.routeId, routeIds)))
        .groupBy(routeStops.routeId),
    ]);

    const driverMap = new Map(driverRows.map((d) => [d.id, d.name]));
    const vehicleMap = new Map(vehicleRows.map((v) => [v.id, v.registrationNumber]));
    const statsMap = new Map(stopStats.map((s) => [s.routeId, s]));

    return rows.map((row) => {
      const stats = statsMap.get(row.id);
      return {
        id: row.id,
        companyId: row.companyId,
        routeNumber: row.routeNumber,
        name: row.name,
        routeDate: row.routeDate,
        status: row.status as RouteStatus,
        driverId: row.driverId ?? null,
        driverName: row.driverId ? (driverMap.get(row.driverId) ?? null) : null,
        vehicleId: row.vehicleId ?? null,
        vehicleRegistrationNumber: row.vehicleId ? (vehicleMap.get(row.vehicleId) ?? null) : null,
        stopCount: stats?.stopCount ?? 0,
        completedStopCount: stats?.completedStopCount ?? 0,
        notes: row.notes ?? null,
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        createdBy: row.createdBy ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  private async buildDetail(
    tx: DrizzleTx,
    companyId: string,
    routeRow: typeof routes.$inferSelect,
  ): Promise<RouteDetail> {
    const [summary] = await this.hydrateSummaries(tx, companyId, [routeRow]);
    const stopRows = await tx
      .select({
        stop: routeStops,
        deliveryNumber: deliveries.deliveryNumber,
        salesOrderId: deliveries.salesOrderId,
        salesOrderNumber: salesOrders.orderNumber,
        customerName: customers.name,
        deliveryAddressSnapshot: deliveries.deliveryAddressSnapshot,
        recipientName: deliveries.recipientName,
        recipientPhone: deliveries.recipientPhone,
        deliveryStatus: deliveries.status,
      })
      .from(routeStops)
      .innerJoin(
        deliveries,
        and(
          eq(deliveries.companyId, routeStops.companyId),
          eq(deliveries.id, routeStops.deliveryId),
        ),
      )
      .innerJoin(
        salesOrders,
        and(
          eq(salesOrders.companyId, deliveries.companyId),
          eq(salesOrders.id, deliveries.salesOrderId),
        ),
      )
      .innerJoin(
        customers,
        and(eq(customers.companyId, salesOrders.companyId), eq(customers.id, salesOrders.customerId)),
      )
      .where(and(eq(routeStops.companyId, companyId), eq(routeStops.routeId, routeRow.id)))
      .orderBy(asc(routeStops.stopSequence), asc(routeStops.createdAt));

    const stops: RouteStopSummary[] = stopRows.map((row) => ({
      id: row.stop.id,
      routeId: row.stop.routeId,
      deliveryId: row.stop.deliveryId,
      deliveryNumber: row.deliveryNumber,
      salesOrderId: row.salesOrderId,
      salesOrderNumber: row.salesOrderNumber,
      customerName: row.customerName,
      deliveryAddressSnapshot: row.deliveryAddressSnapshot ?? null,
      recipientName: row.recipientName ?? null,
      recipientPhone: row.recipientPhone ?? null,
      deliveryStatus: row.deliveryStatus as DeliveryStatus,
      stopSequence: row.stop.stopSequence,
      estimatedArrivalAt: row.stop.estimatedArrivalAt
        ? row.stop.estimatedArrivalAt.toISOString()
        : null,
      notes: row.stop.notes ?? null,
      createdAt: row.stop.createdAt.toISOString(),
      updatedAt: row.stop.updatedAt.toISOString(),
    }));

    return {
      ...summary!,
      stops,
    };
  }

  async list(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    query: RouteQuery,
  ): Promise<{ data: RouteSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(routes.companyId, companyId)];

      if (isRestrictedToOwnDriver(actorPermissions)) {
        const ownDrivers = await tx
          .select({ id: drivers.id })
          .from(drivers)
          .where(
            and(
              eq(drivers.companyId, companyId),
              eq(drivers.userId, actorUserId),
              isNull(drivers.deletedAt),
            ),
          );
        const ownDriverIds = ownDrivers.map((d) => d.id);
        if (ownDriverIds.length === 0) {
          return {
            data: [],
            meta: {
              page: query.page,
              limit: query.limit,
              total: 0,
              totalPages: 0,
            },
          };
        }
        conditions.push(inArray(routes.driverId, ownDriverIds));
      }

      if (query.status) {
        conditions.push(eq(routes.status, query.status));
      }
      if (query.routeDate) {
        conditions.push(eq(routes.routeDate, query.routeDate));
      }
      if (query.driverId) {
        conditions.push(eq(routes.driverId, query.driverId));
      }
      if (query.vehicleId) {
        conditions.push(eq(routes.vehicleId, query.vehicleId));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(or(ilike(routes.routeNumber, pattern), ilike(routes.name, pattern))!);
      }

      const sortColumn =
        query.sortBy === 'route_number'
          ? routes.routeNumber
          : query.sortBy === 'name'
            ? routes.name
            : query.sortBy === 'route_date'
              ? routes.routeDate
              : query.sortBy === 'status'
                ? routes.status
                : routes.createdAt;
      const orderExpr = query.order === 'asc' ? asc(sortColumn) : desc(sortColumn);

      const whereClause = and(...conditions);
      const [countRow] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(routes)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(routes)
        .where(whereClause)
        .orderBy(orderExpr, desc(routes.id))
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

  async getById(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    routeId: string,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [route] = await tx
        .select()
        .from(routes)
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)));

      if (!route) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Route not found.');
      }

      if (isRestrictedToOwnDriver(actorPermissions)) {
        if (!route.driverId) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'You are only permitted to view routes assigned to you.',
          );
        }
        const [driver] = await tx
          .select({ userId: drivers.userId })
          .from(drivers)
          .where(
            and(
              eq(drivers.companyId, companyId),
              eq(drivers.id, route.driverId),
              isNull(drivers.deletedAt),
            ),
          );
        if (!driver || driver.userId !== actorUserId) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'You are only permitted to view routes assigned to you.',
          );
        }
      }

      return this.buildDetail(tx, companyId, route);
    });
  }

  async create(
    companyId: string,
    actorUserId: string,
    input: CreateRouteInput,
    idempotencyKey?: string,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const result = await this.idempotencyService.execute({
        tx,
        companyId,
        endpoint: 'POST /api/v1/routepulse/routes',
        idempotencyKey,
        requestPayload: input,
        statusCode: 201,
        execute: async () => {
          await this.assertDriverActiveOptional(tx, companyId, input.driverId);
          await this.assertVehicleActiveOptional(tx, companyId, input.vehicleId);

          const routeNumber = generateRouteNumber(input.routeDate);
          const [created] = await tx
            .insert(routes)
            .values({
              companyId,
              routeNumber,
              name: input.name,
              routeDate: input.routeDate,
              status: 'DRAFT',
              driverId: input.driverId ?? null,
              vehicleId: input.vehicleId ?? null,
              notes: input.notes ?? null,
              createdBy: actorUserId,
            })
            .returning();

          if (input.deliveryIds && input.deliveryIds.length > 0) {
            let seq = 1;
            for (const deliveryId of input.deliveryIds) {
              await this.assertDeliveryPlannable(tx, companyId, deliveryId);
              await tx.insert(routeStops).values({
                companyId,
                routeId: created!.id,
                deliveryId,
                stopSequence: seq++,
              });
            }
          }

          await this.auditLogsService.record(tx, {
            companyId,
            userId: actorUserId,
            action: 'routepulse.route.created',
            entityType: 'route',
            entityId: created!.id,
            newValues: {
              routeNumber: created!.routeNumber,
              name: created!.name,
              routeDate: created!.routeDate,
              stopCount: input.deliveryIds?.length ?? 0,
            },
            ipAddress,
          });

          return this.buildDetail(tx, companyId, created!);
        },
      });
      return result.data;
    });
  }

  async update(
    companyId: string,
    actorUserId: string,
    routeId: string,
    input: UpdateRouteInput,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (!EDITABLE_ROUTE_STATUSES.has(route.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Route cannot be updated while status is ${route.status}.`,
        );
      }

      const [updated] = await tx
        .update(routes)
        .set({
          name: input.name ?? route.name,
          routeDate: input.routeDate ?? route.routeDate,
          notes: input.notes !== undefined ? input.notes : route.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.updated',
        entityType: 'route',
        entityId: routeId,
        oldValues: { name: route.name, routeDate: route.routeDate, notes: route.notes },
        newValues: { name: updated!.name, routeDate: updated!.routeDate, notes: updated!.notes },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async remove(
    companyId: string,
    actorUserId: string,
    routeId: string,
    ipAddress?: string | null,
  ): Promise<{ deleted: true; id: string }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (route.status !== 'DRAFT') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Only DRAFT routes can be deleted. Cancel planned routes instead.',
        );
      }

      await tx
        .delete(routes)
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.deleted',
        entityType: 'route',
        entityId: routeId,
        oldValues: { routeNumber: route.routeNumber, name: route.name },
        ipAddress,
      });

      return { deleted: true, id: routeId };
    });
  }

  async assign(
    companyId: string,
    actorUserId: string,
    routeId: string,
    input: AssignRouteInput,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (!EDITABLE_ROUTE_STATUSES.has(route.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Route assignment cannot be changed while status is ${route.status}.`,
        );
      }

      await this.assertDriverAndVehicleActive(tx, companyId, input.driverId, input.vehicleId);

      const [updated] = await tx
        .update(routes)
        .set({
          driverId: input.driverId,
          vehicleId: input.vehicleId,
          updatedAt: new Date(),
        })
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.assigned',
        entityType: 'route',
        entityId: routeId,
        oldValues: { driverId: route.driverId, vehicleId: route.vehicleId },
        newValues: { driverId: input.driverId, vehicleId: input.vehicleId },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async addStop(
    companyId: string,
    actorUserId: string,
    routeId: string,
    input: AddRouteStopInput,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (!EDITABLE_ROUTE_STATUSES.has(route.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Stops cannot be added while route status is ${route.status}.`,
        );
      }

      const delivery = await this.assertDeliveryPlannable(tx, companyId, input.deliveryId, routeId);

      const [maxRow] = await tx
        .select({ maxSeq: sql<number>`coalesce(max(${routeStops.stopSequence}), 0)::int` })
        .from(routeStops)
        .where(and(eq(routeStops.companyId, companyId), eq(routeStops.routeId, routeId)));

      const nextSequence = (maxRow?.maxSeq ?? 0) + 1;

      try {
        await tx.insert(routeStops).values({
          companyId,
          routeId,
          deliveryId: input.deliveryId,
          stopSequence: nextSequence,
          estimatedArrivalAt: input.estimatedArrivalAt
            ? new Date(input.estimatedArrivalAt)
            : null,
          notes: input.notes ?? null,
        });
      } catch (err) {
        const pg = extractPgError(err);
        if (pg?.code === '23505') {
          throw new AppError(
            'CONFLICT',
            409,
            `Delivery ${delivery.deliveryNumber} is already on this route.`,
          );
        }
        throw err;
      }

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.stop_added',
        entityType: 'route',
        entityId: routeId,
        newValues: { deliveryId: input.deliveryId, stopSequence: nextSequence },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, route);
    });
  }

  async removeStop(
    companyId: string,
    actorUserId: string,
    routeId: string,
    stopId: string,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (!EDITABLE_ROUTE_STATUSES.has(route.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Stops cannot be removed while route status is ${route.status}.`,
        );
      }

      const [stop] = await tx
        .select()
        .from(routeStops)
        .where(
          and(
            eq(routeStops.companyId, companyId),
            eq(routeStops.routeId, routeId),
            eq(routeStops.id, stopId),
          ),
        );

      if (!stop) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Route stop not found.');
      }

      await tx
        .delete(routeStops)
        .where(and(eq(routeStops.companyId, companyId), eq(routeStops.id, stopId)));

      const remaining = await tx
        .select({ id: routeStops.id })
        .from(routeStops)
        .where(and(eq(routeStops.companyId, companyId), eq(routeStops.routeId, routeId)))
        .orderBy(asc(routeStops.stopSequence), asc(routeStops.createdAt));

      let seq = 1;
      for (const item of remaining) {
        await tx
          .update(routeStops)
          .set({ stopSequence: seq++, updatedAt: new Date() })
          .where(and(eq(routeStops.companyId, companyId), eq(routeStops.id, item.id)));
      }

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.stop_removed',
        entityType: 'route',
        entityId: routeId,
        oldValues: { stopId, deliveryId: stop.deliveryId },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, route);
    });
  }

  async reorderStops(
    companyId: string,
    actorUserId: string,
    routeId: string,
    input: ReorderRouteStopsInput,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (!EDITABLE_ROUTE_STATUSES.has(route.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Stops cannot be reordered while route status is ${route.status}.`,
        );
      }

      const existing = await tx
        .select({ id: routeStops.id })
        .from(routeStops)
        .where(and(eq(routeStops.companyId, companyId), eq(routeStops.routeId, routeId)));

      const existingIds = new Set(existing.map((s) => s.id));
      if (
        existing.length !== input.stopIds.length ||
        input.stopIds.some((id) => !existingIds.has(id))
      ) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Reorder payload must include every stop on the route exactly once.',
        );
      }

      const now = new Date();
      for (let i = 0; i < input.stopIds.length; i++) {
        await tx
          .update(routeStops)
          .set({ stopSequence: i + 1, updatedAt: now })
          .where(
            and(
              eq(routeStops.companyId, companyId),
              eq(routeStops.routeId, routeId),
              eq(routeStops.id, input.stopIds[i]!),
            ),
          );
      }

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.stops_reordered',
        entityType: 'route',
        entityId: routeId,
        newValues: { stopIds: input.stopIds },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, route);
    });
  }

  async plan(
    companyId: string,
    actorUserId: string,
    routeId: string,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (route.status !== 'DRAFT') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Only DRAFT routes can be planned (current status: ${route.status}).`,
        );
      }
      if (!route.driverId || !route.vehicleId) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Assign both a driver and a vehicle before planning the route.',
        );
      }
      await this.assertDriverAndVehicleActive(tx, companyId, route.driverId, route.vehicleId);

      const [stopCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(routeStops)
        .where(and(eq(routeStops.companyId, companyId), eq(routeStops.routeId, routeId)));

      if ((stopCount?.count ?? 0) === 0) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Add at least one delivery stop before planning the route.',
        );
      }

      const [updated] = await tx
        .update(routes)
        .set({ status: 'PLANNED', updatedAt: new Date() })
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.planned',
        entityType: 'route',
        entityId: routeId,
        oldValues: { status: route.status },
        newValues: { status: 'PLANNED' },
        ipAddress,
      });

      await this.notificationsService?.createInTx(tx, {
        companyId,
        userId: route.createdBy ?? actorUserId,
        title: `Route ${updated!.routeNumber} planned`,
        message: `Route "${updated!.name}" is planned and ready for dispatch.`,
        type: 'INFO',
        linkHref: `/routepulse/routes/${routeId}`,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async start(
    companyId: string,
    actorUserId: string,
    routeId: string,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (route.status !== 'PLANNED') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Only PLANNED routes can be started (current status: ${route.status}).`,
        );
      }
      if (!route.driverId || !route.vehicleId) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Route must have an assigned driver and vehicle to start.',
        );
      }
      await this.assertDriverAndVehicleActive(tx, companyId, route.driverId, route.vehicleId);

      try {
        const [updated] = await tx
          .update(routes)
          .set({ status: 'IN_PROGRESS', startedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId: actorUserId,
          action: 'routepulse.route.started',
          entityType: 'route',
          entityId: routeId,
          oldValues: { status: route.status },
          newValues: { status: 'IN_PROGRESS' },
          ipAddress,
        });

        return this.buildDetail(tx, companyId, updated!);
      } catch (err) {
        const pg = extractPgError(err);
        if (pg?.code === '23505') {
          throw new AppError(
            'CONFLICT',
            409,
            'Assigned driver or vehicle already has another route IN_PROGRESS.',
          );
        }
        throw err;
      }
    });
  }

  async complete(
    companyId: string,
    actorUserId: string,
    routeId: string,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (route.status !== 'IN_PROGRESS') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Only IN_PROGRESS routes can be completed (current status: ${route.status}).`,
        );
      }

      const stopStatuses = await tx
        .select({
          deliveryNumber: deliveries.deliveryNumber,
          status: deliveries.status,
        })
        .from(routeStops)
        .innerJoin(
          deliveries,
          and(
            eq(deliveries.companyId, routeStops.companyId),
            eq(deliveries.id, routeStops.deliveryId),
          ),
        )
        .where(and(eq(routeStops.companyId, companyId), eq(routeStops.routeId, routeId)));

      const openStops = stopStatuses.filter((s) => !TERMINAL_DELIVERY_STATUSES.has(s.status));
      if (openStops.length > 0) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Cannot complete route while ${openStops.length} delivery stop(s) are still open.`,
        );
      }

      const [updated] = await tx
        .update(routes)
        .set({ status: 'COMPLETED', completedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.completed',
        entityType: 'route',
        entityId: routeId,
        oldValues: { status: route.status },
        newValues: { status: 'COMPLETED' },
        ipAddress,
      });

      await this.notificationsService?.createInTx(tx, {
        companyId,
        userId: route.createdBy ?? actorUserId,
        title: `Route ${updated!.routeNumber} completed`,
        message: `All stops on route "${updated!.name}" have reached a terminal status.`,
        type: 'SUCCESS',
        linkHref: `/routepulse/routes/${routeId}`,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }

  async cancel(
    companyId: string,
    actorUserId: string,
    routeId: string,
    ipAddress?: string | null,
  ): Promise<RouteDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const route = await this.lockRoute(tx, companyId, routeId);
      if (!CANCELLABLE_ROUTE_STATUSES.has(route.status)) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          `Route cannot be cancelled while status is ${route.status}.`,
        );
      }

      const [updated] = await tx
        .update(routes)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(and(eq(routes.companyId, companyId), eq(routes.id, routeId)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'routepulse.route.cancelled',
        entityType: 'route',
        entityId: routeId,
        oldValues: { status: route.status },
        newValues: { status: 'CANCELLED' },
        ipAddress,
      });

      return this.buildDetail(tx, companyId, updated!);
    });
  }
}
