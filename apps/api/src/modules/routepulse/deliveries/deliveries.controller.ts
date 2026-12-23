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
  AssignDeliveryDto,
  AttachDeliveryEvidenceDto,
  CompleteDeliveryDto,
  CreateDeliveryDto,
  DeliveryQueryDto,
  FailDeliveryDto,
  PresignDeliveryAttachmentDto,
  ReturnDeliveryDto,
  UpdateDeliveryDto,
} from './deliveries.dto';
import { DeliveriesService } from './deliveries.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('RoutePulse — Deliveries')
@ApiBearerAuth()
@Controller('routepulse/deliveries')
export class DeliveriesController {
  constructor(private readonly deliveriesService: DeliveriesService) {}

  @Get()
  @RequirePermissions('routepulse.delivery.view')
  @ApiOperation({ summary: 'List deliveries for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: DeliveryQueryDto) {
    return this.deliveriesService.list(tenant.companyId, tenant.userId, tenant.permissions, query);
  }

  @Post()
  @RequirePermissions('routepulse.delivery.create')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Create a delivery from an eligible sales order' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateDeliveryDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.create(
      tenant.companyId,
      tenant.userId,
      body,
      idempotencyKey,
      getIp(req),
    );
  }

  @Get(':id')
  @RequirePermissions('routepulse.delivery.view')
  @ApiOperation({ summary: 'Get delivery details, assignments, POD, and attachments' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.deliveriesService.getById(tenant.companyId, tenant.userId, tenant.permissions, id);
  }

  @Patch(':id')
  @RequirePermissions('routepulse.delivery.create')
  @ApiOperation({ summary: 'Update delivery details while PENDING or ASSIGNED' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateDeliveryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/assign')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.assign')
  @ApiOperation({ summary: 'Assign or reassign a driver and vehicle to a delivery' })
  async assign(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: AssignDeliveryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.assign(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.update_status')
  @ApiOperation({ summary: 'Start a delivery (marks IN_TRANSIT and deducts reserved stock once)' })
  async start(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.start(
      tenant.companyId,
      tenant.userId,
      id,
      tenant.permissions,
      getIp(req),
    );
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.update_status')
  @ApiOperation({ summary: 'Complete a delivery and record proof of delivery' })
  async complete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: CompleteDeliveryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.complete(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      tenant.permissions,
      getIp(req),
    );
  }

  @Post(':id/fail')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.update_status')
  @ApiOperation({ summary: 'Mark an IN_TRANSIT delivery as failed without auto-restocking' })
  async fail(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: FailDeliveryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.fail(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      tenant.permissions,
      getIp(req),
    );
  }

  @Post(':id/return')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.assign')
  @ApiOperation({ summary: 'Explicitly return stock from a FAILED delivery to a warehouse' })
  async returnToWarehouse(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: ReturnDeliveryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.returnToWarehouse(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      getIp(req),
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.cancel')
  @ApiOperation({ summary: 'Cancel a PENDING or ASSIGNED delivery' })
  async cancel(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.cancel(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/attachments/presign')
  @RequirePermissions('routepulse.delivery.update_status')
  @ApiOperation({ summary: 'Generate a tenant-scoped presigned upload URL for delivery evidence' })
  async presignAttachment(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: PresignDeliveryAttachmentDto,
  ) {
    return this.deliveriesService.presignAttachment(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      tenant.permissions,
    );
  }

  @Post(':id/proof-of-delivery')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.delivery.update_status')
  @ApiOperation({ summary: 'Attach an uploaded proof-of-delivery file to a delivery' })
  async attachEvidence(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: AttachDeliveryEvidenceDto,
    @Req() req: RequestWithIp,
  ) {
    return this.deliveriesService.attachEvidence(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      tenant.permissions,
      getIp(req),
    );
  }
}
