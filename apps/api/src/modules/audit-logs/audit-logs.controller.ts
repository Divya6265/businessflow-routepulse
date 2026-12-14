import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../common/pipes/parse-uuid.pipe';
import { AuditLogQueryDto } from './audit-logs.dto';
import { AuditLogsService } from './audit-logs.service';

@ApiTags('Audit Logs')
@ApiBearerAuth()
@Controller('companies/:companyId/audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get()
  @RequirePermissions('audit.log.view')
  @ApiOperation({ summary: 'List paginated and filtered audit logs for the company' })
  async list(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: AuditLogQueryDto,
  ) {
    return this.auditLogsService.listForCompany(companyId || tenant.companyId, query);
  }
}
