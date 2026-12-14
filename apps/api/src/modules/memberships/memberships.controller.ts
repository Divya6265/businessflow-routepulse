import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../common/decorators/current-tenant.decorator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../common/pipes/parse-uuid.pipe';
import {
  InviteMemberDto,
  MembershipListQueryDto,
  UpdateMembershipDto,
} from './memberships.dto';
import { MembershipsService } from './memberships.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Memberships')
@ApiBearerAuth()
@Controller('companies/:companyId/memberships')
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get()
  @RequirePermissions('users.membership.view')
  @ApiOperation({ summary: 'List paginated memberships in the company' })
  async list(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: MembershipListQueryDto,
  ) {
    return this.membershipsService.listMemberships(companyId || tenant.companyId, query);
  }

  // Invitations declared BEFORE /:membershipId so "invitations" is never parsed as :membershipId
  @Post('invitations')
  @RequirePermissions('users.membership.manage')
  @ApiOperation({ summary: 'Invite a user by email to join the company with a role' })
  async invite(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InviteMemberDto,
    @Req() req: RequestWithIp,
  ) {
    return this.membershipsService.inviteMember(tenant, user, body, getIp(req));
  }

  @Get('invitations')
  @RequirePermissions('users.membership.view')
  @ApiOperation({ summary: 'List company invitations' })
  async listInvitations(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.membershipsService.listInvitations(companyId || tenant.companyId);
  }

  @Delete('invitations/:invitationId')
  @RequirePermissions('users.membership.manage')
  @ApiOperation({ summary: 'Revoke a pending company invitation' })
  async revokeInvitation(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @Param('invitationId', ParseUuidPipe) invitationId: string,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: RequestWithIp,
  ) {
    return this.membershipsService.revokeInvitation(tenant, invitationId, getIp(req));
  }

  @Get(':membershipId')
  @RequirePermissions('users.membership.view')
  @ApiOperation({ summary: 'Get membership details within the company' })
  async getOne(
    @Param('companyId', ParseUuidPipe) companyId: string,
    @Param('membershipId', ParseUuidPipe) membershipId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.membershipsService.getMembership(companyId || tenant.companyId, membershipId);
  }

  @Patch(':membershipId')
  @RequirePermissions('users.membership.manage')
  @ApiOperation({ summary: 'Update membership status or assigned role' })
  async update(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @Param('membershipId', ParseUuidPipe) membershipId: string,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: UpdateMembershipDto,
    @Req() req: RequestWithIp,
  ) {
    return this.membershipsService.updateMembership(tenant, membershipId, body, getIp(req));
  }

  @Delete(':membershipId')
  @RequirePermissions('users.membership.manage')
  @ApiOperation({ summary: 'Revoke a company membership' })
  async revoke(
    @Param('companyId', ParseUuidPipe) _companyId: string,
    @Param('membershipId', ParseUuidPipe) membershipId: string,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: RequestWithIp,
  ) {
    return this.membershipsService.revokeMembership(tenant, membershipId, getIp(req));
  }
}
