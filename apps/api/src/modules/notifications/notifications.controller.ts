import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../common/pipes/parse-uuid.pipe';
import { NotificationQueryDto } from './notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('Core — Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @RequirePermissions('notifications.notification.view')
  @ApiOperation({ summary: 'List notifications for the current user in the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: NotificationQueryDto) {
    return this.notificationsService.list(tenant.companyId, tenant.userId, query);
  }

  @Get('unread-count')
  @RequirePermissions('notifications.notification.view')
  @ApiOperation({ summary: 'Get unread notification count for the current user' })
  async unreadCount(@CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.getUnreadCount(tenant.companyId, tenant.userId);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('notifications.notification.view')
  @ApiOperation({ summary: 'Mark a notification as read' })
  async markRead(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.notificationsService.markRead(tenant.companyId, tenant.userId, id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('notifications.notification.view')
  @ApiOperation({ summary: 'Mark all unread notifications as read for the current user' })
  async markAllRead(@CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.markAllRead(tenant.companyId, tenant.userId);
  }
}
