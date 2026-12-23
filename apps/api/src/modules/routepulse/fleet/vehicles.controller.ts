import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import { CreateVehicleDto, UpdateVehicleDto, VehicleQueryDto } from './fleet.dto';
import { VehiclesService } from './vehicles.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('RoutePulse — Vehicles')
@ApiBearerAuth()
@Controller('routepulse/vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  @RequirePermissions('routepulse.vehicle.view')
  @ApiOperation({ summary: 'List vehicles for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: VehicleQueryDto) {
    return this.vehiclesService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('routepulse.vehicle.manage')
  @ApiOperation({ summary: 'Create a vehicle' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateVehicleDto,
    @Req() req: RequestWithIp,
  ) {
    return this.vehiclesService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('routepulse.vehicle.view')
  @ApiOperation({ summary: 'Get vehicle details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.vehiclesService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('routepulse.vehicle.manage')
  @ApiOperation({ summary: 'Update a vehicle' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateVehicleDto,
    @Req() req: RequestWithIp,
  ) {
    return this.vehiclesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('routepulse.vehicle.manage')
  @ApiOperation({ summary: 'Soft-deactivate a vehicle' })
  async remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.vehiclesService.remove(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
