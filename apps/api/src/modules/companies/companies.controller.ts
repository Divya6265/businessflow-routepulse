import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../common/decorators/current-tenant.decorator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { SkipTenant } from '../../common/decorators/skip-tenant.decorator';
import { ParseUuidPipe } from '../../common/pipes/parse-uuid.pipe';
import { CreateCompanyDto, SwitchCompanyDto, UpdateCompanyDto } from './companies.dto';
import { CompaniesService } from './companies.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Companies')
@ApiBearerAuth()
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @SkipTenant()
  @Post()
  @ApiOperation({ summary: 'Create a new company and assign the creator as Owner' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateCompanyDto,
    @Req() req: RequestWithIp,
  ) {
    return this.companiesService.createCompany(user, body, getIp(req));
  }

  @SkipTenant()
  @Get()
  @ApiOperation({ summary: 'List active companies accessible to the authenticated user' })
  async list(@CurrentUser() user: AuthenticatedUser) {
    return this.companiesService.listAccessibleCompanies(user.userId);
  }

  @Get('current')
  @ApiOperation({ summary: 'Get the currently resolved active company' })
  async getCurrent(@CurrentTenant() tenant: TenantContext) {
    return this.companiesService.getCompanyById(tenant.companyId, tenant.userId);
  }

  @SkipTenant()
  @Patch('current')
  @ApiOperation({ summary: 'Switch active company context on the current session' })
  async switchCurrent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: SwitchCompanyDto,
    @Req() req: RequestWithIp,
  ) {
    return this.companiesService.switchCurrentCompany(user, body.companyId, getIp(req));
  }

  @Get(':companyId')
  @ApiOperation({ summary: 'Get company details for an authorized member' })
  async getOne(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.companiesService.getCompanyById(companyId, tenant.userId);
  }

  @Patch(':companyId')
  @RequirePermissions('settings.company.update')
  @ApiOperation({ summary: 'Update company profile fields' })
  async update(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: UpdateCompanyDto,
    @Req() req: RequestWithIp,
  ) {
    return this.companiesService.updateCompany(companyId, tenant.userId, body, getIp(req));
  }
}
