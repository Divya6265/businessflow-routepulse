import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import { CreateWarehouseDto, UpdateWarehouseDto, WarehouseQueryDto } from './warehouses.dto';
import { WarehousesService } from './warehouses.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Warehouses')
@ApiBearerAuth()
@Controller('businessflow/warehouses')
export class WarehousesController {
  constructor(private readonly warehousesService: WarehousesService) {}

  @Get()
  @RequirePermissions('inventory.warehouse.view')
  @ApiOperation({ summary: 'List warehouses for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: WarehouseQueryDto) {
    return this.warehousesService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('inventory.warehouse.create')
  @ApiOperation({ summary: 'Create a warehouse' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateWarehouseDto,
    @Req() req: RequestWithIp,
  ) {
    return this.warehousesService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('inventory.warehouse.view')
  @ApiOperation({ summary: 'Get warehouse details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.warehousesService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('inventory.warehouse.update')
  @ApiOperation({ summary: 'Update a warehouse' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateWarehouseDto,
    @Req() req: RequestWithIp,
  ) {
    return this.warehousesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('inventory.warehouse.delete')
  @ApiOperation({ summary: 'Delete an unreferenced warehouse' })
  async delete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.warehousesService.delete(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
