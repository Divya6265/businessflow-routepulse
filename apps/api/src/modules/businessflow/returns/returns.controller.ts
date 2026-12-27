import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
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
  CreateSalesReturnDto,
  ReceiveSalesReturnDto,
  RefundSalesReturnDto,
  RejectSalesReturnDto,
  SalesReturnQueryDto,
} from './returns.dto';
import { ReturnsService } from './returns.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Returns (RMA)')
@ApiBearerAuth()
@Controller('businessflow/returns')
export class ReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  @RequirePermissions('sales.return.view')
  @ApiOperation({ summary: 'List customer return authorizations (RMA)' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: SalesReturnQueryDto) {
    return this.returnsService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('sales.return.create')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Create a customer return request (RMA) from an eligible sales order' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateSalesReturnDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.returnsService.create(
      tenant.companyId,
      tenant.userId,
      body,
      idempotencyKey,
      getIp(req),
    );
  }

  @Get(':id')
  @RequirePermissions('sales.return.view')
  @ApiOperation({ summary: 'Get sales return details and line item snapshots' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.returnsService.getById(tenant.companyId, id);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.return.approve')
  @ApiOperation({ summary: 'Approve a REQUESTED customer return' })
  async approve(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.returnsService.approve(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.return.approve')
  @ApiOperation({ summary: 'Reject a REQUESTED customer return' })
  async reject(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: RejectSalesReturnDto,
    @Req() req: RequestWithIp,
  ) {
    return this.returnsService.reject(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.return.create')
  @ApiOperation({ summary: 'Cancel a REQUESTED or APPROVED customer return' })
  async cancel(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.returnsService.cancel(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.return.receive')
  @ApiOperation({ summary: 'Receive an APPROVED return and restock flagged items into warehouse inventory' })
  async receive(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: ReceiveSalesReturnDto,
    @Req() req: RequestWithIp,
  ) {
    return this.returnsService.receive(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.return.refund')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Issue a refund for a RECEIVED customer return' })
  async refund(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: RefundSalesReturnDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.returnsService.refund(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      idempotencyKey,
      getIp(req),
    );
  }
}
