import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface TenantContext {
  companyId: string;
  membershipId: string;
  userId: string;
  roleIds: string[];
  permissions: string[];
}

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const request = ctx.switchToHttp().getRequest<{ tenant?: TenantContext }>();
    if (!request.tenant) {
      throw new Error('CurrentTenant decorator used without resolved tenant context');
    }
    return request.tenant;
  },
);
