import { Module } from '@nestjs/common';
import { InvitationsController } from './invitations.controller';
import { MembershipsController } from './memberships.controller';
import { MembershipsService } from './memberships.service';

@Module({
  controllers: [MembershipsController, InvitationsController],
  providers: [MembershipsService],
  exports: [MembershipsService],
})
export class MembershipsModule {}
