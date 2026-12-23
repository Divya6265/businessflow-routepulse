import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../../common/idempotency/idempotency.module';
import { OutboxModule } from '../../../infrastructure/outbox/outbox.module';
import { AuditLogsModule } from '../../audit-logs/audit-logs.module';
import { BusinessFlowModule } from '../../businessflow/businessflow.module';
import { FilesModule } from '../../files/files.module';
import { DeliveriesController } from './deliveries.controller';
import { DeliveriesService } from './deliveries.service';

@Module({
  imports: [IdempotencyModule, OutboxModule, AuditLogsModule, FilesModule, BusinessFlowModule],
  controllers: [DeliveriesController],
  providers: [DeliveriesService],
  exports: [DeliveriesService],
})
export class DeliveriesModule {}
