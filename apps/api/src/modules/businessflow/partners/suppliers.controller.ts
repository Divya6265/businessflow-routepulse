import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import { CreateSupplierDto, SupplierQueryDto, UpdateSupplierDto } from './suppliers.dto';
import { SuppliersService } from './suppliers.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Suppliers')
@ApiBearerAuth()
@Controller('businessflow/suppliers')
export class SuppliersController {
  constructor(private readonly suppliersService: SuppliersService) {}

  @Get()
  @RequirePermissions('suppliers.supplier.view')
  @ApiOperation({ summary: 'List suppliers for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: SupplierQueryDto) {
    return this.suppliersService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('suppliers.supplier.create')
  @ApiOperation({ summary: 'Create a supplier' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateSupplierDto,
    @Req() req: RequestWithIp,
  ) {
    return this.suppliersService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('suppliers.supplier.view')
  @ApiOperation({ summary: 'Get supplier details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.suppliersService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('suppliers.supplier.update')
  @ApiOperation({ summary: 'Update a supplier' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateSupplierDto,
    @Req() req: RequestWithIp,
  ) {
    return this.suppliersService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('suppliers.supplier.delete')
  @ApiOperation({ summary: 'Soft-delete a supplier' })
  async delete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.suppliersService.delete(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
