import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { InvitationsController } from './invitations.controller';
import { MembershipsController } from './memberships.controller';
import { MembershipsService } from './memberships.service';

@Module({
  imports: [BillingModule],
  controllers: [MembershipsController, InvitationsController],
  providers: [MembershipsService],
  exports: [MembershipsService],
})
export class MembershipsModule {}
