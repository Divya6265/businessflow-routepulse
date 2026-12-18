import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import { CreateCustomerDto, CustomerQueryDto, UpdateCustomerDto } from './customers.dto';
import { CustomersService } from './customers.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Customers')
@ApiBearerAuth()
@Controller('businessflow/customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  @RequirePermissions('customers.customer.view')
  @ApiOperation({ summary: 'List customers for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: CustomerQueryDto) {
    return this.customersService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('customers.customer.create')
  @ApiOperation({ summary: 'Create a customer' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateCustomerDto,
    @Req() req: RequestWithIp,
  ) {
    return this.customersService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('customers.customer.view')
  @ApiOperation({ summary: 'Get customer details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.customersService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('customers.customer.update')
  @ApiOperation({ summary: 'Update a customer' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateCustomerDto,
    @Req() req: RequestWithIp,
  ) {
    return this.customersService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('customers.customer.delete')
  @ApiOperation({ summary: 'Soft-delete a customer' })
  async delete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.customersService.delete(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
