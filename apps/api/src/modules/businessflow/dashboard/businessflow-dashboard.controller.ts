import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { BusinessFlowDashboardSummary } from '@workspace/shared';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { BusinessFlowDashboardQueryDto } from './businessflow-dashboard.dto';
import { BusinessFlowDashboardService } from './businessflow-dashboard.service';

@ApiTags('BusinessFlow — Dashboard')
@ApiBearerAuth()
@Controller('businessflow/dashboard')
export class BusinessFlowDashboardController {
  constructor(
    private readonly businessFlowDashboardService: BusinessFlowDashboardService,
  ) {}

  @Get()
  @RequirePermissions('reports.businessflow.view')
  @ApiOperation({
    summary: 'Get BusinessFlow KPI dashboard summary for the active company',
  })
  async getSummary(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: BusinessFlowDashboardQueryDto,
  ): Promise<BusinessFlowDashboardSummary> {
    return this.businessFlowDashboardService.getSummary(tenant.companyId, query);
  }
}
