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
  CreatePurchaseOrderDto,
  PurchaseOrderQueryDto,
  ReceivePurchaseOrderDto,
  UpdatePurchaseOrderDto,
} from './purchase-orders.dto';
import { PurchaseOrdersService } from './purchase-orders.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Purchase Orders')
@ApiBearerAuth()
@Controller('businessflow/purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly purchaseOrdersService: PurchaseOrdersService) {}

  @Get()
  @RequirePermissions('purchases.order.view')
  @ApiOperation({ summary: 'List purchase orders' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: PurchaseOrderQueryDto) {
    return this.purchaseOrdersService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('purchases.order.create')
  @ApiOperation({ summary: 'Create a draft purchase order' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreatePurchaseOrderDto,
    @Req() req: RequestWithIp,
  ) {
    return this.purchaseOrdersService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('purchases.order.view')
  @ApiOperation({ summary: 'Get purchase order details and line items' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.purchaseOrdersService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('purchases.order.update')
  @ApiOperation({ summary: 'Update a draft purchase order' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdatePurchaseOrderDto,
    @Req() req: RequestWithIp,
  ) {
    return this.purchaseOrdersService.update(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      getIp(req),
    );
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('purchases.order.approve')
  @ApiOperation({ summary: 'Confirm a draft purchase order' })
  async confirm(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.purchaseOrdersService.confirm(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('purchases.order.receive')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Receive purchased goods (supports partial & multi-warehouse receipts)' })
  async receive(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: ReceivePurchaseOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.purchaseOrdersService.receive(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      idempotencyKey,
      getIp(req),
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('purchases.order.cancel')
  @ApiOperation({ summary: 'Cancel a draft or confirmed purchase order' })
  async cancel(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.purchaseOrdersService.cancel(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
