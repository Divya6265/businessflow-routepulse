import { Body, Controller, Delete, Get, Param, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { SkipTenant } from '../../common/decorators/skip-tenant.decorator';
import { ParseUuidPipe } from '../../common/pipes/parse-uuid.pipe';
import { ChangePasswordDto, UpdateProfileDto } from './users.dto';
import { UsersService } from './users.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Users')
@ApiBearerAuth()
@SkipTenant()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile' })
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getMe(user.userId);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update authenticated user profile' })
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateProfileDto,
    @Req() req: RequestWithIp,
  ) {
    return this.usersService.updateMe(user.userId, body, getIp(req));
  }

  @Patch('me/password')
  @ApiOperation({ summary: 'Change password and revoke other active sessions' })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangePasswordDto,
    @Req() req: RequestWithIp,
  ) {
    return this.usersService.changePassword(user.userId, user.sessionId, body, getIp(req));
  }

  @Get('me/sessions')
  @ApiOperation({ summary: 'List active sessions for the authenticated user' })
  async listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listSessions(user.userId, user.sessionId);
  }

  @Delete('me/sessions/:sessionId')
  @ApiOperation({ summary: 'Revoke a specific session belonging to the authenticated user' })
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', ParseUuidPipe) sessionId: string,
    @Req() req: RequestWithIp,
  ) {
    return this.usersService.revokeSession(user.userId, sessionId, getIp(req));
  }
}
