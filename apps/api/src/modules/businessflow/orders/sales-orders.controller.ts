import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import {
  CreateSalesOrderDto,
  SalesOrderQueryDto,
  UpdateSalesOrderDto,
} from './sales-orders.dto';
import { SalesOrdersService } from './sales-orders.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Sales Orders')
@ApiBearerAuth()
@Controller('businessflow/sales-orders')
export class SalesOrdersController {
  constructor(private readonly salesOrdersService: SalesOrdersService) {}

  @Get()
  @RequirePermissions('sales.order.view')
  @ApiOperation({ summary: 'List sales orders' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: SalesOrderQueryDto) {
    return this.salesOrdersService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('sales.order.create')
  @ApiOperation({ summary: 'Create a draft sales order with required warehouse' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateSalesOrderDto,
    @Req() req: RequestWithIp,
  ) {
    return this.salesOrdersService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('sales.order.view')
  @ApiOperation({ summary: 'Get sales order details and line items' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.salesOrdersService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('sales.order.update')
  @ApiOperation({ summary: 'Update a draft sales order' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateSalesOrderDto,
    @Req() req: RequestWithIp,
  ) {
    return this.salesOrdersService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.order.approve')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Confirm a draft sales order and reserve warehouse stock' })
  async confirm(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.salesOrdersService.confirm(
      tenant.companyId,
      tenant.userId,
      id,
      idempotencyKey,
      getIp(req),
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.order.cancel')
  @ApiOperation({ summary: 'Cancel a draft or confirmed sales order (releases reserved stock)' })
  async cancel(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.salesOrdersService.cancel(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Get(':id/deliveries')
  @RequirePermissions('sales.order.view')
  @ApiOperation({ summary: 'List RoutePulse deliveries linked to this sales order' })
  async listDeliveries(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.salesOrdersService.listDeliveries(tenant.companyId, id);
  }

  @Get(':id/invoices')
  @RequirePermissions('sales.order.view', 'finance.invoice.view')
  @ApiOperation({ summary: 'List Finance invoices linked to this sales order' })
  async listInvoices(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.salesOrdersService.listInvoices(tenant.companyId, id);
  }
}
