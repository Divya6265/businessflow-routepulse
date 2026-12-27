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
  CreateInvoiceDto,
  CreateInvoiceFromSalesOrderDto,
  InvoiceQueryDto,
  UpdateInvoiceDto,
  VoidInvoiceDto,
} from './invoices.dto';
import { InvoicesService } from './invoices.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Finance — Invoices')
@ApiBearerAuth()
@Controller('finance/invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Get()
  @RequirePermissions('finance.invoice.view')
  @ApiOperation({ summary: 'List customer invoices for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: InvoiceQueryDto) {
    return this.invoicesService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('finance.invoice.create')
  @ApiOperation({ summary: 'Create a standalone draft invoice' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateInvoiceDto,
    @Req() req: RequestWithIp,
  ) {
    return this.invoicesService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Post('from-sales-order')
  @RequirePermissions('finance.invoice.create')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Create a draft invoice from an eligible sales order' })
  async createFromSalesOrder(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateInvoiceFromSalesOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.invoicesService.createFromSalesOrder(
      tenant.companyId,
      tenant.userId,
      body,
      idempotencyKey,
      getIp(req),
    );
  }

  @Get(':id')
  @RequirePermissions('finance.invoice.view')
  @ApiOperation({ summary: 'Get invoice details, line items, and payments' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.invoicesService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('finance.invoice.update')
  @ApiOperation({ summary: 'Update a draft invoice' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateInvoiceDto,
    @Req() req: RequestWithIp,
  ) {
    return this.invoicesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/issue')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('finance.invoice.issue')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Issue a draft invoice' })
  async issue(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.invoicesService.issue(
      tenant.companyId,
      tenant.userId,
      id,
      idempotencyKey,
      getIp(req),
    );
  }

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('finance.invoice.void')
  @ApiOperation({ summary: 'Void a draft or unpaid issued invoice' })
  async voidInvoice(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: VoidInvoiceDto,
    @Req() req: RequestWithIp,
  ) {
    return this.invoicesService.voidInvoice(tenant.companyId, tenant.userId, id, body, getIp(req));
  }
}

@ApiTags('Finance — Invoices')
@ApiBearerAuth()
@Controller('finance/sales-orders')
export class InvoiceableSalesOrdersController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Get(':salesOrderId/invoiceable-items')
  @RequirePermissions('finance.invoice.view')
  @ApiOperation({ summary: 'Get remaining invoiceable line item quantities for a sales order' })
  async getInvoiceableSalesOrderItems(
    @CurrentTenant() tenant: TenantContext,
    @Param('salesOrderId', ParseUuidPipe) salesOrderId: string,
  ) {
    return this.invoicesService.getInvoiceableSalesOrderItems(tenant.companyId, salesOrderId);
  }
}
