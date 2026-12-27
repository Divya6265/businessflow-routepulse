import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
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
  AddRouteStopDto,
  AssignRouteDto,
  CreateRouteDto,
  ReorderRouteStopsDto,
  RouteQueryDto,
  UpdateRouteDto,
} from './routes.dto';
import { RoutesService } from './routes.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('RoutePulse — Routes')
@ApiBearerAuth()
@Controller('routepulse/routes')
export class RoutesController {
  constructor(private readonly routesService: RoutesService) {}

  @Get()
  @RequirePermissions('routepulse.route.view')
  @ApiOperation({ summary: 'List delivery routes for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: RouteQueryDto) {
    return this.routesService.list(tenant.companyId, tenant.userId, tenant.permissions, query);
  }

  @Post()
  @RequirePermissions('routepulse.route.create')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Create a draft delivery route with optional initial stops' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateRouteDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.create(
      tenant.companyId,
      tenant.userId,
      body,
      idempotencyKey,
      getIp(req),
    );
  }

  @Get(':id')
  @RequirePermissions('routepulse.route.view')
  @ApiOperation({ summary: 'Get route details and ordered stops' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.routesService.getById(tenant.companyId, tenant.userId, tenant.permissions, id);
  }

  @Patch(':id')
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Update route metadata while DRAFT or PLANNED' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateRouteDto,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.delete')
  @ApiOperation({ summary: 'Delete a DRAFT route' })
  async remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.remove(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/assign')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Assign an active driver and vehicle to a route' })
  async assign(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: AssignRouteDto,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.assign(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/stops')
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Add a delivery stop to a DRAFT or PLANNED route' })
  async addStop(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: AddRouteStopDto,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.addStop(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id/stops/:stopId')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Remove a stop from a DRAFT or PLANNED route and re-sequence' })
  async removeStop(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Param('stopId', ParseUuidPipe) stopId: string,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.removeStop(tenant.companyId, tenant.userId, id, stopId, getIp(req));
  }

  @Put(':id/stops/reorder')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Atomically reorder all stops on a DRAFT or PLANNED route' })
  async reorderStops(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: ReorderRouteStopsDto,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.reorderStops(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post(':id/plan')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Transition a DRAFT route to PLANNED' })
  async plan(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.plan(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Start a PLANNED route (marks IN_PROGRESS)' })
  async start(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.start(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Complete an IN_PROGRESS route once all stops are terminal' })
  async complete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.complete(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('routepulse.route.update')
  @ApiOperation({ summary: 'Cancel a DRAFT or PLANNED route' })
  async cancel(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.routesService.cancel(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
