import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import type {
  AssignRolePermissionsInput,
  CreateRoleInput,
  PermissionSummary,
  RoleSummary,
  UpdateRoleInput,
} from '@workspace/shared';
import { TenantContext } from '../../common/decorators/current-tenant.decorator';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  membershipRoles,
  permissions,
  rolePermissions,
  roles,
} from '../../infrastructure/database/schema';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

function slugifyRoleName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return base || 'custom_role';
}

@Injectable()
export class RolesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async listAllPermissions(): Promise<PermissionSummary[]> {
    const rows = await this.databaseService.runSystemTransaction((tx) =>
      tx
        .select()
        .from(permissions)
        .orderBy(asc(permissions.module), asc(permissions.resource), asc(permissions.action)),
    );

    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      module: row.module,
      resource: row.resource,
      action: row.action,
      description: row.description ?? null,
    }));
  }

  private async isCallerOwner(companyId: string, roleIds: readonly string[]): Promise<boolean> {
    if (roleIds.length === 0) {
      return false;
    }
    const [ownerRole] = await this.databaseService.runInTenantTransaction(companyId, (tx) =>
      tx
        .select({ id: roles.id })
        .from(roles)
        .where(and(eq(roles.slug, 'owner'), isNull(roles.companyId)))
        .limit(1),
    );
    return Boolean(ownerRole && roleIds.includes(ownerRole.id));
  }

  private async hydrateRoles(
    companyId: string,
    roleRows: Array<typeof roles.$inferSelect>,
  ): Promise<RoleSummary[]> {
    if (roleRows.length === 0) {
      return [];
    }

    const roleIds = roleRows.map((r) => r.id);
    const mappings = await this.databaseService.runInTenantTransaction(companyId, (tx) =>
      tx
        .select({
          roleId: rolePermissions.roleId,
          key: permissions.key,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(inArray(rolePermissions.roleId, roleIds)),
    );

    const keysByRole = new Map<string, string[]>();
    for (const m of mappings) {
      const list = keysByRole.get(m.roleId) ?? [];
      list.push(m.key);
      keysByRole.set(m.roleId, list);
    }

    return roleRows.map((role) => ({
      id: role.id,
      companyId: role.companyId ?? null,
      name: role.name,
      slug: role.slug,
      description: role.description ?? null,
      isSystem: role.isSystem,
      permissions: (keysByRole.get(role.id) ?? []).sort(),
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    }));
  }

  async listRoles(companyId: string): Promise<RoleSummary[]> {
    const roleRows = await this.databaseService.runInTenantTransaction(companyId, (tx) =>
      tx
        .select()
        .from(roles)
        .where(or(isNull(roles.companyId), eq(roles.companyId, companyId)))
        .orderBy(asc(roles.isSystem), asc(roles.name)),
    );

    return this.hydrateRoles(companyId, roleRows);
  }

  async getRole(companyId: string, roleId: string): Promise<RoleSummary> {
    const [role] = await this.databaseService.runInTenantTransaction(companyId, (tx) =>
      tx
        .select()
        .from(roles)
        .where(
          and(
            eq(roles.id, roleId),
            or(isNull(roles.companyId), eq(roles.companyId, companyId)),
          ),
        )
        .limit(1),
    );

    if (!role) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Role not found.');
    }

    const [hydrated] = await this.hydrateRoles(companyId, [role]);
    return hydrated!;
  }

  async createRole(
    tenant: TenantContext,
    input: CreateRoleInput,
    ipAddress?: string | null,
  ): Promise<RoleSummary> {
    const callerIsOwner = await this.isCallerOwner(tenant.companyId, tenant.roleIds);
    const uniqueKeys = Array.from(new Set(input.permissionKeys));

    if (!callerIsOwner) {
      const held = new Set(tenant.permissions);
      const unauthorized = uniqueKeys.filter((k) => !held.has(k));
      if (unauthorized.length > 0) {
        throw new AppError(
          'PERMISSION_DENIED',
          403,
          'Cannot assign permissions you do not hold.',
        );
      }
    }

    const explicitSlug = input.slug?.trim().toLowerCase();

    const createdRole = await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        let permissionIds: string[] = [];
        if (uniqueKeys.length > 0) {
          const permRows = await tx
            .select({ id: permissions.id, key: permissions.key })
            .from(permissions)
            .where(inArray(permissions.key, uniqueKeys));

          if (permRows.length !== uniqueKeys.length) {
            throw new AppError('VALIDATION_ERROR', 422, 'One or more permission keys are invalid.');
          }
          permissionIds = permRows.map((p) => p.id);
        }

        let finalSlug = explicitSlug ?? slugifyRoleName(input.name);
        const [existingSlug] = await tx
          .select({ id: roles.id })
          .from(roles)
          .where(
            and(
              eq(roles.slug, finalSlug),
              or(isNull(roles.companyId), eq(roles.companyId, tenant.companyId)),
            ),
          )
          .limit(1);

        if (existingSlug) {
          if (explicitSlug) {
            throw new AppError('CONFLICT', 409, 'Role slug already exists.');
          }
          finalSlug = `${finalSlug}_${randomBytes(3).toString('hex')}`;
        }

        const [inserted] = await tx
          .insert(roles)
          .values({
            companyId: tenant.companyId,
            name: input.name,
            slug: finalSlug,
            description: input.description ?? null,
            isSystem: false,
          })
          .returning();

        if (permissionIds.length > 0) {
          await tx.insert(rolePermissions).values(
            permissionIds.map((permissionId) => ({
              roleId: inserted.id,
              permissionId,
            })),
          );
        }

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'role.created',
          entityType: 'role',
          entityId: inserted.id,
          newValues: {
            name: inserted.name,
            slug: inserted.slug,
            permissions: uniqueKeys,
          },
          ipAddress: ipAddress ?? null,
        });

        return inserted;
      },
      { userId: tenant.userId },
    );

    const [hydrated] = await this.hydrateRoles(tenant.companyId, [createdRole]);
    return hydrated!;
  }

  async updateRole(
    tenant: TenantContext,
    roleId: string,
    input: UpdateRoleInput,
    ipAddress?: string | null,
  ): Promise<RoleSummary> {
    const now = new Date();
    const updated = await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(roles)
          .where(
            and(
              eq(roles.id, roleId),
              or(isNull(roles.companyId), eq(roles.companyId, tenant.companyId)),
            ),
          )
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Role not found.');
        }

        if (existing.isSystem || existing.companyId === null) {
          throw new AppError('PERMISSION_DENIED', 403, 'System roles cannot be modified.');
        }

        const [saved] = await tx
          .update(roles)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedAt: now,
          })
          .where(and(eq(roles.id, roleId), eq(roles.companyId, tenant.companyId)))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'role.updated',
          entityType: 'role',
          entityId: roleId,
          oldValues: { name: existing.name, description: existing.description },
          newValues: { name: saved.name, description: saved.description },
          ipAddress: ipAddress ?? null,
        });

        return saved;
      },
      { userId: tenant.userId },
    );

    const [hydrated] = await this.hydrateRoles(tenant.companyId, [updated]);
    return hydrated!;
  }

  async deleteRole(
    tenant: TenantContext,
    roleId: string,
    ipAddress?: string | null,
  ): Promise<{ deleted: true }> {
    await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(roles)
          .where(
            and(
              eq(roles.id, roleId),
              or(isNull(roles.companyId), eq(roles.companyId, tenant.companyId)),
            ),
          )
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Role not found.');
        }

        if (existing.isSystem || existing.companyId === null) {
          throw new AppError('PERMISSION_DENIED', 403, 'System roles cannot be deleted.');
        }

        const [inUse] = await tx
          .select({ id: membershipRoles.id })
          .from(membershipRoles)
          .where(eq(membershipRoles.roleId, roleId))
          .limit(1);

        if (inUse) {
          throw new AppError(
            'CONFLICT',
            409,
            'Cannot delete a role currently assigned to members.',
          );
        }

        await tx
          .delete(roles)
          .where(and(eq(roles.id, roleId), eq(roles.companyId, tenant.companyId)));

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'role.deleted',
          entityType: 'role',
          entityId: roleId,
          oldValues: { name: existing.name, slug: existing.slug },
          ipAddress: ipAddress ?? null,
        });
      },
      { userId: tenant.userId },
    );

    return { deleted: true };
  }

  async assignRolePermissions(
    tenant: TenantContext,
    roleId: string,
    input: AssignRolePermissionsInput,
    ipAddress?: string | null,
  ): Promise<RoleSummary> {
    const callerIsOwner = await this.isCallerOwner(tenant.companyId, tenant.roleIds);
    const uniqueKeys = Array.from(new Set(input.permissionKeys));

    if (!callerIsOwner) {
      const held = new Set(tenant.permissions);
      const unauthorized = uniqueKeys.filter((k) => !held.has(k));
      if (unauthorized.length > 0) {
        throw new AppError(
          'PERMISSION_DENIED',
          403,
          'Cannot grant permissions you do not hold.',
        );
      }
    }

    const updatedRole = await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(roles)
          .where(
            and(
              eq(roles.id, roleId),
              or(isNull(roles.companyId), eq(roles.companyId, tenant.companyId)),
            ),
          )
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Role not found.');
        }

        if (existing.isSystem || existing.companyId === null) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'System role permissions cannot be modified.',
          );
        }

        let permissionIds: string[] = [];
        if (uniqueKeys.length > 0) {
          const permRows = await tx
            .select({ id: permissions.id, key: permissions.key })
            .from(permissions)
            .where(inArray(permissions.key, uniqueKeys));

          if (permRows.length !== uniqueKeys.length) {
            throw new AppError('VALIDATION_ERROR', 422, 'One or more permission keys are invalid.');
          }
          permissionIds = permRows.map((p) => p.id);
        }

        await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));

        if (permissionIds.length > 0) {
          await tx.insert(rolePermissions).values(
            permissionIds.map((permissionId) => ({
              roleId,
              permissionId,
            })),
          );
        }

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'role.permissions_updated',
          entityType: 'role',
          entityId: roleId,
          newValues: { permissions: uniqueKeys },
          ipAddress: ipAddress ?? null,
        });

        return existing;
      },
      { userId: tenant.userId },
    );

    const [hydrated] = await this.hydrateRoles(tenant.companyId, [updatedRole]);
    return hydrated!;
  }
}
