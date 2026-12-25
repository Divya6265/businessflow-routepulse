import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { RoutePulseDashboardQueryDto } from './routepulse-dashboard.dto';
import { RoutePulseDashboardService } from './routepulse-dashboard.service';

@ApiTags('RoutePulse — Dashboard')
@ApiBearerAuth()
@Controller('routepulse/dashboard')
export class RoutePulseDashboardController {
  constructor(private readonly dashboardService: RoutePulseDashboardService) {}

  @Get()
  @RequirePermissions('routepulse.report.view')
  @ApiOperation({ summary: 'Get RoutePulse KPI dashboard summary for the active company' })
  async getSummary(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: RoutePulseDashboardQueryDto,
  ) {
    return this.dashboardService.getSummary(tenant.companyId, query);
  }
}
