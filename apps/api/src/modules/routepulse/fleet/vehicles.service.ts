import { Injectable } from '@nestjs/common';
import type {
  CreateVehicleInput,
  PaginationMeta,
  UpdateVehicleInput,
  VehicleQuery,
  VehicleStatus,
  VehicleSummary,
} from '@workspace/shared';
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { deliveryAssignments, vehicles } from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeRegistrationNumber(value: string): string {
  return value.trim().toUpperCase();
}

function toVehicleSummary(row: typeof vehicles.$inferSelect): VehicleSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    registrationNumber: row.registrationNumber,
    vehicleType: row.vehicleType,
    capacity: row.capacity ?? null,
    status: row.status as VehicleStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async list(
    companyId: string,
    query: VehicleQuery,
  ): Promise<{ data: VehicleSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(vehicles.companyId, companyId), isNull(vehicles.deletedAt)];

      if (query.status) {
        conditions.push(eq(vehicles.status, query.status));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(vehicles.registrationNumber, pattern),
            ilike(vehicles.vehicleType, pattern),
            ilike(vehicles.capacity, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(vehicles)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'registration_number'
          ? vehicles.registrationNumber
          : query.sortBy === 'vehicle_type'
            ? vehicles.vehicleType
            : query.sortBy === 'updated_at'
              ? vehicles.updatedAt
              : vehicles.createdAt;

      const rows = await tx
        .select()
        .from(vehicles)
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(vehicles.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(toVehicleSummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<VehicleSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(vehicles)
        .where(
          and(eq(vehicles.companyId, companyId), eq(vehicles.id, id), isNull(vehicles.deletedAt)),
        )
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Vehicle not found.');
      }
      return toVehicleSummary(row);
    });
  }

  async create(
    companyId: string,
    actorUserId: string,
    input: CreateVehicleInput,
    ipAddress?: string | null,
  ): Promise<VehicleSummary> {
    const registrationNumber = normalizeRegistrationNumber(input.registrationNumber);

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [created] = await tx
          .insert(vehicles)
          .values({
            companyId,
            registrationNumber,
            vehicleType: input.vehicleType.trim(),
            capacity: normalizeOptionalText(input.capacity) ?? null,
            status: 'ACTIVE',
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId: actorUserId,
          action: 'vehicle.created',
          entityType: 'vehicle',
          entityId: created.id,
          newValues: {
            registrationNumber: created.registrationNumber,
            vehicleType: created.vehicleType,
            capacity: created.capacity,
            status: created.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return toVehicleSummary(created);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          `Vehicle registration number "${registrationNumber}" already exists in this company.`,
        );
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    actorUserId: string,
    id: string,
    input: UpdateVehicleInput,
    ipAddress?: string | null,
  ): Promise<VehicleSummary> {
    const registrationNumber =
      input.registrationNumber !== undefined
        ? normalizeRegistrationNumber(input.registrationNumber)
        : undefined;

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(vehicles)
          .where(
            and(eq(vehicles.companyId, companyId), eq(vehicles.id, id), isNull(vehicles.deletedAt)),
          )
          .for('update')
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Vehicle not found.');
        }

        if (input.status === 'INACTIVE' && existing.status !== 'INACTIVE') {
          const [activeAssignment] = await tx
            .select({ id: deliveryAssignments.id })
            .from(deliveryAssignments)
            .where(
              and(
                eq(deliveryAssignments.companyId, companyId),
                eq(deliveryAssignments.vehicleId, id),
                eq(deliveryAssignments.status, 'IN_TRANSIT'),
              ),
            )
            .limit(1);

          if (activeAssignment) {
            throw new AppError(
              'CONFLICTING_ASSIGNMENT',
              409,
              'Vehicle cannot be deactivated while assigned to an IN_TRANSIT delivery.',
            );
          }
        }

        const capacity = normalizeOptionalText(input.capacity);

        const [updated] = await tx
          .update(vehicles)
          .set({
            ...(registrationNumber !== undefined ? { registrationNumber } : {}),
            ...(input.vehicleType !== undefined ? { vehicleType: input.vehicleType.trim() } : {}),
            ...(capacity !== undefined ? { capacity } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, id)))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId: actorUserId,
          action: 'vehicle.updated',
          entityType: 'vehicle',
          entityId: updated.id,
          oldValues: {
            registrationNumber: existing.registrationNumber,
            vehicleType: existing.vehicleType,
            capacity: existing.capacity,
            status: existing.status,
          },
          newValues: {
            registrationNumber: updated.registrationNumber,
            vehicleType: updated.vehicleType,
            capacity: updated.capacity,
            status: updated.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return toVehicleSummary(updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError(
          'CONFLICT',
          409,
          'A vehicle with this registration number already exists in this company.',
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
        .from(vehicles)
        .where(
          and(eq(vehicles.companyId, companyId), eq(vehicles.id, id), isNull(vehicles.deletedAt)),
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Vehicle not found.');
      }

      const [activeAssignment] = await tx
        .select({ id: deliveryAssignments.id })
        .from(deliveryAssignments)
        .where(
          and(
            eq(deliveryAssignments.companyId, companyId),
            eq(deliveryAssignments.vehicleId, id),
            eq(deliveryAssignments.status, 'IN_TRANSIT'),
          ),
        )
        .limit(1);

      if (activeAssignment) {
        throw new AppError(
          'CONFLICTING_ASSIGNMENT',
          409,
          'Vehicle cannot be deactivated while assigned to an IN_TRANSIT delivery.',
        );
      }

      const now = new Date();
      await tx
        .update(vehicles)
        .set({
          status: 'INACTIVE',
          deletedAt: now,
          updatedAt: now,
        })
        .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, id)));

      await this.auditLogsService.record(tx, {
        companyId,
        userId: actorUserId,
        action: 'vehicle.deactivated',
        entityType: 'vehicle',
        entityId: id,
        oldValues: {
          registrationNumber: existing.registrationNumber,
          vehicleType: existing.vehicleType,
          status: existing.status,
        },
        newValues: {
          status: 'INACTIVE',
          deletedAt: now.toISOString(),
        },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }
}
