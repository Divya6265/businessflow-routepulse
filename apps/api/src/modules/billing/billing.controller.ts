import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../common/decorators/current-tenant.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import {
  ChangePlanDto,
  CreateRazorpayOrderDto,
  VerifyRazorpayPaymentDto,
} from './billing.dto';
import { BillingService } from './billing.service';
import { RazorpayService } from './razorpay.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  rawBody?: Buffer;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Core — Billing & Subscriptions')
@ApiBearerAuth()
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly razorpayService: RazorpayService,
  ) {}

  @Get('plans')
  @RequirePermissions('billing.subscription.view')
  @ApiOperation({ summary: 'List active SaaS subscription plans' })
  async listPlans() {
    return this.billingService.listPlans();
  }

  @Get('subscription')
  @RequirePermissions('billing.subscription.view')
  @ApiOperation({ summary: 'Get active company subscription and quota usage' })
  async getSubscription(@CurrentTenant() tenant: TenantContext) {
    return this.billingService.getSubscription(tenant.companyId);
  }

  @Post('subscription/change-plan')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('billing.subscription.manage')
  @ApiOperation({ summary: 'Change company subscription plan and billing cycle' })
  async changePlan(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: ChangePlanDto,
    @Req() req: RequestWithIp,
  ) {
    return this.billingService.changePlan(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Post('subscription/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('billing.subscription.manage')
  @ApiOperation({ summary: 'Schedule subscription cancellation at period end' })
  async cancel(@CurrentTenant() tenant: TenantContext, @Req() req: RequestWithIp) {
    return this.billingService.cancelSubscription(tenant.companyId, tenant.userId, getIp(req));
  }

  @Post('subscription/resume')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('billing.subscription.manage')
  @ApiOperation({ summary: 'Resume a subscription scheduled for cancellation' })
  async resume(@CurrentTenant() tenant: TenantContext, @Req() req: RequestWithIp) {
    return this.billingService.resumeSubscription(tenant.companyId, tenant.userId, getIp(req));
  }

  @Post('razorpay/order')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('billing.subscription.manage')
  @ApiOperation({ summary: 'Create a Razorpay checkout order for upgrading/changing plan' })
  async createRazorpayOrder(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateRazorpayOrderDto,
    @Req() req: RequestWithIp,
  ) {
    return this.razorpayService.createOrder(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Post('razorpay/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('billing.subscription.manage')
  @ApiOperation({ summary: 'Verify Razorpay checkout signature and activate the pending plan' })
  async verifyRazorpayPayment(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: VerifyRazorpayPaymentDto,
    @Req() req: RequestWithIp,
  ) {
    return this.razorpayService.verifyPayment(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Public()
  @Post('razorpay/webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Handle signature-verified Razorpay webhook events' })
  async handleRazorpayWebhook(
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    const rawBody = req.rawBody ?? Buffer.from('{}', 'utf8');
    return this.razorpayService.handleWebhook(rawBody, signature);
  }
}
