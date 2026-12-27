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
import { CreatePaymentDto, PaymentQueryDto, VoidPaymentDto } from './payments.dto';
import { PaymentsService } from './payments.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Finance — Payments')
@ApiBearerAuth()
@Controller('finance/payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  @RequirePermissions('finance.payment.view')
  @ApiOperation({ summary: 'List invoice payments for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: PaymentQueryDto) {
    return this.paymentsService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('finance.payment.create')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Record a payment against an issued or partially paid invoice' })
  async record(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.paymentsService.record(
      tenant.companyId,
      tenant.userId,
      body,
      idempotencyKey,
      getIp(req),
    );
  }

  @Get(':id')
  @RequirePermissions('finance.payment.view')
  @ApiOperation({ summary: 'Get payment details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.paymentsService.getById(tenant.companyId, id);
  }

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('finance.payment.void')
  @ApiOperation({ summary: 'Void a recorded payment and recompute invoice balance' })
  async voidPayment(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: VoidPaymentDto,
    @Req() req: RequestWithIp,
  ) {
    return this.paymentsService.voidPayment(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      getIp(req),
    );
  }
}
