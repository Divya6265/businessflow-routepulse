import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@workspace/shared';
import { TenantContext } from '../decorators/current-tenant.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRE_PERMISSIONS_KEY } from '../decorators/require-permissions.decorator';
import { AppError } from '../filters/all-exceptions.filter';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredPermissions = this.reflector.getAllAndOverride<PermissionKey[]>(
      REQUIRE_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ tenant?: TenantContext }>();
    if (!request.tenant) {
      throw new AppError('TENANT_ACCESS_DENIED', 403, 'Tenant context is required.');
    }

    const owned = new Set(request.tenant.permissions);
    const hasAll = requiredPermissions.every((key) => owned.has(key));
    if (!hasAll) {
      throw new AppError(
        'PERMISSION_DENIED',
        403,
        'You do not have permission to perform this action.',
      );
    }

    return true;
  }
}
