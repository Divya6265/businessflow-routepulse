import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import { DriversService } from './drivers.service';
import { CreateDriverDto, DriverQueryDto, UpdateDriverDto } from './fleet.dto';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('RoutePulse — Drivers')
@ApiBearerAuth()
@Controller('routepulse/drivers')
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  @Get()
  @RequirePermissions('routepulse.driver.view')
  @ApiOperation({ summary: 'List drivers for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: DriverQueryDto) {
    return this.driversService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('routepulse.driver.manage')
  @ApiOperation({ summary: 'Create a driver' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateDriverDto,
    @Req() req: RequestWithIp,
  ) {
    return this.driversService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('routepulse.driver.view')
  @ApiOperation({ summary: 'Get driver details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.driversService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('routepulse.driver.manage')
  @ApiOperation({ summary: 'Update a driver' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateDriverDto,
    @Req() req: RequestWithIp,
  ) {
    return this.driversService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('routepulse.driver.manage')
  @ApiOperation({ summary: 'Soft-deactivate a driver' })
  async remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.driversService.remove(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
