import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { RecordLocationPingDto, TrackingHistoryQueryDto } from './tracking.dto';
import { TrackingService } from './tracking.service';

@ApiTags('RoutePulse — Live Tracking')
@ApiBearerAuth()
@Controller('routepulse/tracking')
export class TrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  @Post('pings')
  @RequirePermissions('routepulse.tracking.submit')
  @ApiOperation({ summary: 'Submit a GPS location ping for a driver' })
  async recordPing(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: RecordLocationPingDto,
  ) {
    return this.trackingService.recordPing(
      tenant.companyId,
      tenant.userId,
      tenant.permissions,
      body,
    );
  }

  @Get('live')
  @RequirePermissions('routepulse.tracking.view')
  @ApiOperation({ summary: 'Get latest GPS location for active drivers' })
  async getLiveLocations(@CurrentTenant() tenant: TenantContext) {
    return this.trackingService.getLiveLocations(
      tenant.companyId,
      tenant.userId,
      tenant.permissions,
    );
  }

  @Get('history')
  @RequirePermissions('routepulse.tracking.view')
  @ApiOperation({ summary: 'List paginated GPS location ping history' })
  async getHistory(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: TrackingHistoryQueryDto,
  ) {
    return this.trackingService.getHistory(
      tenant.companyId,
      tenant.userId,
      tenant.permissions,
      query,
    );
  }
}
