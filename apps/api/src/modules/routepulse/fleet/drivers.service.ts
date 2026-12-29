import { Injectable, Optional } from '@nestjs/common';
import type {
  CreateDriverInput,
  DriverAvailabilityStatus,
  DriverQuery,
  DriverStatus,
  DriverSummary,
  PaginationMeta,
  UpdateDriverInput,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import {
  companyMemberships,
  deliveryAssignments,
  drivers,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { BillingService } from '../../billing/billing.service';

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toDriverSummary(row: typeof drivers.$inferSelect): DriverSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    userId: row.userId ?? null,
    name: row.name,
    email: row.email ?? null,
    phone: row.phone ?? null,
    licenseNumber: row.licenseNumber ?? null,
    status: row.status as DriverStatus,
    availabilityStatus: row.availabilityStatus as DriverAvailabilityStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class DriversService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly billingService?: BillingService,
  ) {}

  async list(
    companyId: string,
    query: DriverQuery,
  ): Promise<{ data: DriverSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(drivers.companyId, companyId), isNull(drivers.deletedAt)];

      if (query.status) {
        conditions.push(eq(drivers.status, query.status));
      }
      if (query.availabilityStatus) {
        conditions.push(eq(drivers.availabilityStatus, query.availabilityStatus));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(drivers.name, pattern),
            ilike(drivers.email, pattern),
            ilike(drivers.phone, pattern),
            ilike(drivers.licenseNumber, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(drivers)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'name'
          ? drivers.name
          : query.sortBy === 'updated_at'
            ? drivers.updatedAt
            : drivers.createdAt;

      const rows = await tx
        .select()
        .from(drivers)
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(drivers.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(toDriverSummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<DriverSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(drivers)
        .where(and(eq(drivers.companyId, companyId), eq(drivers.id, id), isNull(drivers.deletedAt)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
      }
      return toDriverSummary(row);
    });
  }

  async create(
    companyId: string,
    actorUserId: string,
    input: CreateDriverInput,
    ipAddress?: string | null,
  ): Promise<DriverSummary> {
    const licenseNumber = normalizeOptionalText(input.licenseNumber) ?? null;

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        await this.billingService?.assertQuotaAvailable(tx, companyId, 'drivers');
        if (input.userId) {
          const [membership] = await tx
            .select({ id: companyMemberships.id })
            .from(companyMemberships)
            .where(
              and(
                eq(companyMemberships.companyId, companyId),
                eq(companyMemberships.userId, input.userId),
                eq(companyMemberships.status, 'ACTIVE'),
              ),
            )
            .limit(1);

          if (!membership) {
            throw new AppError(
              'RESOURCE_NOT_FOUND',
              404,
              'Active company membership not found for the specified user.',
            );
          }
        }

        const [created] = await tx
          .insert(drivers)
          .values({
            companyId,
            userId: input.userId ?? null,
            name: input.name.trim(),
            email: input.email ?? null,
            phone: normalizeOptionalText(input.phone) ?? null,
            licenseNumber,
            status: 'ACTIVE',
            availabilityStatus: input.availabilityStatus,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId: actorUserId,
          action: 'driver.created',
          entityType: 'driver',
          entityId: created.id,
          newValues: {
            name: created.name,
            userId: created.userId,
            email: created.email,
            phone: created.phone,
            licenseNumber: created.licenseNumber,
            status: created.status,
            availabilityStatus: created.availabilityStatus,
          },
          ipAddress: ipAddress ?? null,
        });

        return toDriverSummary(created);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          'A driver with this license number already exists in this company.',
        );
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    actorUserId: string,
    id: string,
    input: UpdateDriverInput,
    ipAddress?: string | null,
  ): Promise<DriverSummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(drivers)
          .where(
            and(eq(drivers.companyId, companyId), eq(drivers.id, id), isNull(drivers.deletedAt)),
          )
          .for('update')
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
        }

        if (input.userId !== undefined && input.userId !== null) {
          const [membership] = await tx
            .select({ id: companyMemberships.id })
            .from(companyMemberships)
            .where(
              and(
                eq(companyMemberships.companyId, companyId),
                eq(companyMemberships.userId, input.userId),
                eq(companyMemberships.status, 'ACTIVE'),
              ),
            )
            .limit(1);

          if (!membership) {
            throw new AppError(
              'RESOURCE_NOT_FOUND',
              404,
              'Active company membership not found for the specified user.',
            );
          }
        }

        if (input.status === 'INACTIVE' && existing.status !== 'INACTIVE') {
          const [activeAssignment] = await tx
            .select({ id: deliveryAssignments.id })
            .from(deliveryAssignments)
            .where(
              and(
                eq(deliveryAssignments.companyId, companyId),
                eq(deliveryAssignments.driverId, id),
                eq(deliveryAssignments.status, 'IN_TRANSIT'),
              ),
            )
            .limit(1);

          if (activeAssignment) {
            throw new AppError(
              'CONFLICTING_ASSIGNMENT',
              409,
              'Driver cannot be deactivated while assigned to an IN_TRANSIT delivery.',
            );
          }
        }

        const licenseNumber = normalizeOptionalText(input.licenseNumber);
        const phone = normalizeOptionalText(input.phone);

        const [updated] = await tx
          .update(drivers)
          .set({
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.userId !== undefined ? { userId: input.userId } : {}),
            ...(input.email !== undefined ? { email: input.email } : {}),
            ...(phone !== undefined ? { phone } : {}),
            ...(licenseNumber !== undefined ? { licenseNumber } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.availabilityStatus !== undefined
              ? { availabilityStatus: input.availabilityStatus }
              : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(drivers.companyId, companyId), eq(drivers.id, id)))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId: actorUserId,
          action: 'driver.updated',
          entityType: 'driver',
          entityId: updated.id,
          oldValues: {
            name: existing.name,
            userId: existing.userId,
            email: existing.email,
            phone: existing.phone,
            licenseNumber: existing.licenseNumber,
            status: existing.status,
            availabilityStatus: existing.availabilityStatus,
          },
          newValues: {
            name: updated.name,
            userId: updated.userId,
            email: updated.email,
            phone: updated.phone,
            licenseNumber: updated.licenseNumber,
            status: updated.status,
            availabilityStatus: updated.availabilityStatus,
          },
          ipAddress: ipAddress ?? null,
        });

        return toDriverSummary(updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          'A driver with this license number already exists in this company.',
        );
      }
      throw error;
    }
  }

  async remove(
    companyId: string,
    actorUserId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<{ deleted: true }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(drivers)
        .where(and(eq(drivers.companyId, companyId), eq(drivers.id, id), isNull(drivers.deletedAt)))
        .for('update')
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Driver not found.');
      }

      const [activeAssignment] = await tx
        .select({ id: deliveryAssignments.id })
        .from(deliveryAssignments)
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.driverId, id),
            eq(deliveryAssignments.status, 'IN_TRANSIT'),
          ),
        )
        .limit(1);

      if (activeAssignment) {
        throw new AppError(
          'CONFLICTING_ASSIGNMENT',
          409,
          'Driver cannot be deactivated while assigned to an IN_TRANSIT delivery.',
        );
      }

      const now = new Date();
      await tx
        .update(drivers)
        .set({
          status: 'INACTIVE',
          availabilityStatus: 'UNAVAILABLE',
          deletedAt: now,
          updatedAt: now,
        })
        .where(and(eq(drivers.companyId, companyId), eq(drivers.id, id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'driver.deactivated',
        entityType: 'driver',
        entityId: id,
        oldValues: {
          name: existing.name,
          licenseNumber: existing.licenseNumber,
          status: existing.status,
          availabilityStatus: existing.availabilityStatus,
        },
        newValues: {
          status: 'INACTIVE',
          availabilityStatus: 'UNAVAILABLE',
          deletedAt: now.toISOString(),
        },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
