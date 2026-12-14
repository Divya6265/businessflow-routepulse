import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../common/pipes/parse-uuid.pipe';
import { AssignRolePermissionsDto, CreateRoleDto, UpdateRoleDto } from './roles.dto';
import { RolesService } from './roles.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Roles')
@ApiBearerAuth()
@Controller('companies/:companyId/roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @RequirePermissions('roles.role.view')
  @ApiOperation({ summary: 'List global system roles and company custom roles' })
  async list(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.rolesService.listRoles(companyId || tenant.companyId);
  }

  @Post()
  @RequirePermissions('roles.role.manage')
  @ApiOperation({ summary: 'Create a company-scoped custom role' })
  async create(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateRoleDto,
    @Req() req: RequestWithIp,
  ) {
    return this.rolesService.createRole(tenant, body, getIp(req));
  }

  @Get(':roleId')
  @RequirePermissions('roles.role.view')
  @ApiOperation({ summary: 'Get role details and permission keys' })
  async getOne(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @Param('roleId', ParseUuidPipe) roleId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.rolesService.getRole(companyId || tenant.companyId, roleId);
  }

  @Patch(':roleId')
  @RequirePermissions('roles.role.manage')
  @ApiOperation({ summary: 'Update a company custom role (system roles protected)' })
  async update(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @Param('roleId', ParseUuidPipe) roleId: string,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: UpdateRoleDto,
    @Req() req: RequestWithIp,
  ) {
    return this.rolesService.updateRole(tenant, roleId, body, getIp(req));
  }

  @Delete(':roleId')
  @RequirePermissions('roles.role.manage')
  @ApiOperation({ summary: 'Delete an unused company custom role (system roles protected)' })
  async remove(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @Param('roleId', ParseUuidPipe) roleId: string,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: RequestWithIp,
  ) {
    return this.rolesService.deleteRole(tenant, roleId, getIp(req));
  }

  @Put(':roleId/permissions')
  @RequirePermissions('roles.permission.manage')
  @ApiOperation({ summary: 'Assign permissions to a company custom role' })
  async assignPermissions(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @Param('roleId', ParseUuidPipe) roleId: string,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: AssignRolePermissionsDto,
    @Req() req: RequestWithIp,
  ) {
    return this.rolesService.assignRolePermissions(tenant, roleId, body, getIp(req));
  }
}
