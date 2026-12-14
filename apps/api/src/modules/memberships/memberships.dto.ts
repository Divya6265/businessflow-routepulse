import { createZodDto } from 'nestjs-zod';
import {
  AcceptInvitationSchema,
  InviteMemberSchema,
  MembershipListQuerySchema,
  UpdateMembershipSchema,
} from '@workspace/shared';

export class InviteMemberDto extends createZodDto(InviteMemberSchema) {}
export class AcceptInvitationDto extends createZodDto(AcceptInvitationSchema) {}
export class UpdateMembershipDto extends createZodDto(UpdateMembershipSchema) {}
export class MembershipListQueryDto extends createZodDto(MembershipListQuerySchema) {}
