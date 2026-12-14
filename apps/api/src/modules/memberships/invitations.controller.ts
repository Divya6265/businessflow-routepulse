import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { SkipTenant } from '../../common/decorators/skip-tenant.decorator';
import { AcceptInvitationDto } from './memberships.dto';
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

@ApiTags('Invitations')
@ApiBearerAuth()
@SkipTenant()
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a company invitation for the authenticated user' })
  async accept(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: AcceptInvitationDto,
    @Req() req: RequestWithIp,
  ) {
    return this.membershipsService.acceptInvitation(user, body, getIp(req));
  }
}
