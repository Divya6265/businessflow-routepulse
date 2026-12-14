import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { TenantContext } from '../decorators/current-tenant.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { SKIP_TENANT_KEY } from '../decorators/skip-tenant.decorator';
import { AppError } from '../filters/all-exceptions.filter';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  companyMemberships,
  membershipRoles,
  permissions,
  rolePermissions,
  userSessions,
} from '../../infrastructure/database/schema';

const UuidSchema = z.string().uuid();

interface RequestWithTenantContext {
  params?: Record<string, string | undefined>;
  headers?: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
  tenant?: TenantContext;
}

@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly databaseService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const skipTenant = this.reflector.getAllAndOverride<boolean>(SKIP_TENANT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipTenant) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithTenantContext>();
    const user = request.user;
    if (!user) {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required.');
    }

    const paramCompanyId = request.params?.companyId;
    if (paramCompanyId !== undefined) {
      const parsedParam = UuidSchema.safeParse(paramCompanyId);
      if (!parsedParam.success) {
        throw new AppError('VALIDATION_ERROR', 422, 'Invalid company ID parameter.', [
          { field: 'companyId', message: 'Expected a valid UUID', code: 'invalid_uuid' },
        ]);
      }
    }

    const rawHeader = request.headers?.['x-company-id'];
    const headerCompanyId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (headerCompanyId !== undefined && headerCompanyId.trim() !== '') {
      const parsedHeader = UuidSchema.safeParse(headerCompanyId.trim());
      if (!parsedHeader.success) {
        throw new AppError('VALIDATION_ERROR', 422, 'Invalid X-Company-Id header.', [
          { field: 'X-Company-Id', message: 'Expected a valid UUID', code: 'invalid_uuid' },
        ]);
      }
    }

    const normalizedHeaderCompanyId =
      headerCompanyId && headerCompanyId.trim() !== '' ? headerCompanyId.trim() : undefined;

    if (
      paramCompanyId !== undefined &&
      normalizedHeaderCompanyId !== undefined &&
      paramCompanyId !== normalizedHeaderCompanyId
    ) {
      throw new AppError(
        'TENANT_ACCESS_DENIED',
        403,
        'Route companyId does not match X-Company-Id header.',
      );
    }

    let resolvedCompanyId = paramCompanyId ?? normalizedHeaderCompanyId ?? null;

    if (!resolvedCompanyId) {
      const [sessionRow] = await this.databaseService.runSystemTransaction((tx) =>
        tx
          .select({ activeCompanyId: userSessions.activeCompanyId })
          .from(userSessions)
          .where(eq(userSessions.id, user.sessionId))
          .limit(1),
      );
      resolvedCompanyId = sessionRow?.activeCompanyId ?? null;
    }

    if (!resolvedCompanyId) {
      throw new AppError('TENANT_ACCESS_DENIED', 403, 'Active company context is required.');
    }

    const tenantData = await this.databaseService.runInTenantTransaction(
      resolvedCompanyId,
      async (tx) => {
        const [membership] = await tx
          .select({
            membershipId: companyMemberships.id,
          })
          .from(companyMemberships)
          .innerJoin(companies, eq(companyMemberships.companyId, companies.id))
          .where(
            and(
              eq(companyMemberships.companyId, resolvedCompanyId),
              eq(companyMemberships.userId, user.userId),
              eq(companyMemberships.status, 'ACTIVE'),
              eq(companies.status, 'ACTIVE'),
            ),
          )
          .limit(1);

        if (!membership) {
          return null;
        }

        const roleRows = await tx
          .select({ roleId: membershipRoles.roleId })
          .from(membershipRoles)
          .where(eq(membershipRoles.membershipId, membership.membershipId));

        const permRows = await tx
          .select({ key: permissions.key })
          .from(membershipRoles)
          .innerJoin(rolePermissions, eq(membershipRoles.roleId, rolePermissions.roleId))
          .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
          .where(eq(membershipRoles.membershipId, membership.membershipId));

        return {
          membershipId: membership.membershipId,
          roleIds: roleRows.map((r) => r.roleId),
          permissions: Array.from(new Set(permRows.map((p) => p.key))),
        };
      },
      { userId: user.userId, userEmail: user.email },
    );

    if (!tenantData) {
      throw new AppError(
        'TENANT_ACCESS_DENIED',
        403,
        'You do not have active access to this company.',
      );
    }

    request.tenant = {
      companyId: resolvedCompanyId,
      membershipId: tenantData.membershipId,
      userId: user.userId,
      roleIds: tenantData.roleIds,
      permissions: tenantData.permissions,
    };

    return true;
  }
}
