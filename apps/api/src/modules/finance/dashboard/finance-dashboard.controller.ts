import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FinanceDashboardSummary } from '@workspace/shared';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { FinanceDashboardQueryDto } from './finance-dashboard.dto';
import { FinanceDashboardService } from './finance-dashboard.service';

@ApiTags('Finance — Dashboard')
@ApiBearerAuth()
@Controller('finance/dashboard')
export class FinanceDashboardController {
  constructor(private readonly financeDashboardService: FinanceDashboardService) {}

  @Get()
  @RequirePermissions('finance.report.view')
  @ApiOperation({
    summary: 'Get Finance P&L, AR summary, and aging buckets for the active company',
  })
  async getSummary(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: FinanceDashboardQueryDto,
  ): Promise<FinanceDashboardSummary> {
    return this.financeDashboardService.getSummary(tenant.companyId, query);
  }
}
