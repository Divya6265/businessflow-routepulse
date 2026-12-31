import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../../common/idempotency/idempotency.module';
import { AuditLogsModule } from '../../audit-logs/audit-logs.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { RoutesController } from './routes.controller';
import { RoutesService } from './routes.service';

@Module({
  imports: [IdempotencyModule, AuditLogsModule, NotificationsModule],
  controllers: [RoutesController],
  providers: [RoutesService],
  exports: [RoutesService],
})
export class RoutesModule {}
