import { Injectable } from '@nestjs/common';
import type {
  ActiveDriverLocation,
  DriverAvailabilityStatus,
  DriverStatus,
  PaginationMeta,
  RecordLocationPingInput,
  TrackingHistoryQuery,
  TrackingPingSummary,
} from '@workspace/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  deliveries,
  drivers,
  locationPings,
  routes,
} from '../../../infrastructure/database/schema';

function isRestrictedToOwnDriver(actorPermissions: readonly string[]): boolean {
  return (
    actorPermissions.includes('routepulse.tracking.view') &&
    !actorPermissions.includes('routepulse.driver.manage') &&
    !actorPermissions.includes('routepulse.delivery.assign') &&
    actorPermissions.includes('routepulse.delivery.update_status')
  );
}

@Injectable()
export class TrackingService {
  constructor(private readonly databaseService: DatabaseService) {}

  private async resolveOwnDriverIds(
    tx: DrizzleTx,
    companyId: string,
    actorUserId: string,
  ): Promise<string[]> {
    const rows = await tx
      .select({ id: drivers.id })
      .from(drivers)
      .where(
        and(
          eq(drivers.companyId, companyId),
          eq(drivers.userId, actorUserId),
          isNull(drivers.deletedAt),
        ),
      );
    return rows.map((r) => r.id);
  }

  private async hydratePings(
    tx: DrizzleTx,
    companyId: string,
    rows: (typeof locationPings.$inferSelect)[],
  ): Promise<TrackingPingSummary[]> {
    if (rows.length === 0) return [];

    const driverIds = [...new Set(rows.map((r) => r.driverId))];
    const deliveryIds = [...new Set(rows.map((r) => r.deliveryId).filter((v): v is string => !!v))];
    const routeIds = [...new Set(rows.map((r) => r.routeId).filter((v): v is string => !!v))];

    const [driverRows, deliveryRows, routeRows] = await Promise.all([
      tx
        .select({ id: drivers.id, name: drivers.name })
        .from(drivers)
        .where(and(eq(drivers.companyId, companyId), inArray(drivers.id, driverIds))),
      deliveryIds.length > 0
        ? tx
            .select({ id: deliveries.id, deliveryNumber: deliveries.deliveryNumber })
            .from(deliveries)
            .where(and(eq(deliveries.companyId, companyId), inArray(deliveries.id, deliveryIds)))
        : Promise.resolve([]),
      routeIds.length > 0
        ? tx
            .select({ id: routes.id, routeNumber: routes.routeNumber })
            .from(routes)
            .where(and(eq(routes.companyId, companyId), inArray(routes.id, routeIds)))
        : Promise.resolve([]),
    ]);

    const driverMap = new Map(driverRows.map((d) => [d.id, d.name]));
    const deliveryMap = new Map(deliveryRows.map((d) => [d.id, d.deliveryNumber]));
    const routeMap = new Map(routeRows.map((r) => [r.id, r.routeNumber]));

    return rows.map((row) => ({
      id: row.id,
      companyId: row.companyId,
      driverId: row.driverId,
      driverName: driverMap.get(row.driverId) ?? '',
      deliveryId: row.deliveryId ?? null,
      deliveryNumber: row.deliveryId ? (deliveryMap.get(row.deliveryId) ?? null) : null,
      routeId: row.routeId ?? null,
      routeNumber: row.routeId ? (routeMap.get(row.routeId) ?? null) : null,
      latitude: row.latitude,
      longitude: row.longitude,
      accuracyMeters: row.accuracyMeters ?? null,
      speedKph: row.speedKph ?? null,
      headingDegrees: row.headingDegrees ?? null,
      notes: row.notes ?? null,
      recordedAt: row.recordedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async recordPing(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    input: RecordLocationPingInput,
  ): Promise<TrackingPingSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const restricted = isRestrictedToOwnDriver(actorPermissions);
      let driverId = input.driverId;

      if (restricted) {
        const ownDriverIds = await this.resolveOwnDriverIds(tx, companyId, actorUserId);
        if (ownDriverIds.length === 0) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'No active driver profile is linked to your account.',
          );
        }
        if (driverId && !ownDriverIds.includes(driverId)) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'You can only submit GPS updates for your own driver profile.',
          );
        }
        driverId = driverId ?? ownDriverIds[0];
      }

      if (!driverId) {
        const ownDriverIds = await this.resolveOwnDriverIds(tx, companyId, actorUserId);
        if (ownDriverIds.length === 0) {
          throw new AppError('VALIDATION_ERROR', 422, 'driverId is required.');
        }
        driverId = ownDriverIds[0]!;
      }

      const [driver] = await tx
        .select({ id: drivers.id, status: drivers.status })
        .from(drivers)
        .where(
          and(eq(drivers.companyId, companyId), eq(drivers.id, driverId), isNull(drivers.deletedAt)),
        );
      if (!driver) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
      }

      if (input.deliveryId) {
        const [delivery] = await tx
          .select({ id: deliveries.id })
          .from(deliveries)
          .where(and(eq(deliveries.companyId, companyId), eq(deliveries.id, input.deliveryId)));
        if (!delivery) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Delivery not found.');
        }
      }

      if (input.routeId) {
        const [route] = await tx
          .select({ id: routes.id })
          .from(routes)
          .where(and(eq(routes.companyId, companyId), eq(routes.id, input.routeId)));
        if (!route) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Route not found.');
        }
      }

      const [created] = await tx
        .insert(locationPings)
        .values({
          companyId,
          driverId,
          deliveryId: input.deliveryId ?? null,
          routeId: input.routeId ?? null,
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyMeters: input.accuracyMeters ?? null,
          speedKph: input.speedKph ?? null,
          headingDegrees: input.headingDegrees ?? null,
          notes: input.notes ?? null,
          recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
          createdBy: actorUserId,
        })
        .returning();

      const [hydrated] = await this.hydratePings(tx, companyId, [created!]);
      return hydrated!;
    });
  }

  async getLiveLocations(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
  ): Promise<ActiveDriverLocation[]> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [
        eq(drivers.companyId, companyId),
        eq(drivers.status, 'ACTIVE'),
        isNull(drivers.deletedAt),
      ];

      if (isRestrictedToOwnDriver(actorPermissions)) {
        conditions.push(eq(drivers.userId, actorUserId));
      }

      const driverRows = await tx
        .select()
        .from(drivers)
        .where(and(...conditions))
        .orderBy(drivers.name);

      if (driverRows.length === 0) return [];

      const driverIds = driverRows.map((d) => d.id);
      const pingRows = await tx
        .select()
        .from(locationPings)
        .where(and(eq(locationPings.companyId, companyId), inArray(locationPings.driverId, driverIds)))
        .orderBy(desc(locationPings.recordedAt), desc(locationPings.createdAt));

      const latestByDriver = new Map<string, typeof locationPings.$inferSelect>();
      for (const ping of pingRows) {
        if (!latestByDriver.has(ping.driverId)) {
          latestByDriver.set(ping.driverId, ping);
        }
      }

      const hydratedList = await this.hydratePings(tx, companyId, [...latestByDriver.values()]);
      const hydratedByDriver = new Map(hydratedList.map((p) => [p.driverId, p]));

      return driverRows.map((d) => ({
        driverId: d.id,
        driverName: d.name,
        driverStatus: d.status as DriverStatus,
        availabilityStatus: d.availabilityStatus as DriverAvailabilityStatus,
        latestPing: hydratedByDriver.get(d.id) ?? null,
      }));
    });
  }

  async getHistory(
    companyId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    query: TrackingHistoryQuery,
  ): Promise<{ data: TrackingPingSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(locationPings.companyId, companyId)];

      if (isRestrictedToOwnDriver(actorPermissions)) {
        const ownDriverIds = await this.resolveOwnDriverIds(tx, companyId, actorUserId);
        if (ownDriverIds.length === 0) {
          return {
            data: [],
            meta: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
          };
        }
        conditions.push(inArray(locationPings.driverId, ownDriverIds));
      }

      if (query.driverId) {
        conditions.push(eq(locationPings.driverId, query.driverId));
      }
      if (query.deliveryId) {
        conditions.push(eq(locationPings.deliveryId, query.deliveryId));
      }
      if (query.routeId) {
        conditions.push(eq(locationPings.routeId, query.routeId));
      }

      const whereClause = and(...conditions);
      const [countRow] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(locationPings)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(locationPings)
        .where(whereClause)
        .orderBy(desc(locationPings.recordedAt), desc(locationPings.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const data = await this.hydratePings(tx, companyId, rows);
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
}
