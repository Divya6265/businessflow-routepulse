import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { getEnv } from '../../common/config/env.config';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { SkipTenant } from '../../common/decorators/skip-tenant.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResendVerificationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './auth.dto';
import {
  AuthService,
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  type RequestMeta,
} from './auth.service';

interface RequestWithCookiesAndHeaders {
  headers?: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string | undefined>;
  ip?: string;
}

interface CookieOptions {
  httpOnly: boolean;
  sameSite: 'lax';
  secure: boolean;
  path: string;
  maxAge?: number;
}

interface ResponseWithCookies {
  cookie(name: string, val: string, options: CookieOptions): void;
  clearCookie(name: string, options: CookieOptions): void;
}

function buildRequestMeta(req: RequestWithCookiesAndHeaders): RequestMeta {
  const forwarded = req.headers?.['x-forwarded-for'];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const rawAgent = req.headers?.['user-agent'];
  const userAgent = Array.isArray(rawAgent) ? rawAgent[0] : rawAgent;
  return {
    ipAddress: forwardedIp?.split(',')[0]?.trim() || req.ip || null,
    userAgent: userAgent ?? null,
    deviceName: userAgent ? userAgent.slice(0, 100) : null,
  };
}

function getRefreshCookieOptions(includeMaxAge: boolean): CookieOptions {
  const env = getEnv();
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: REFRESH_COOKIE_PATH,
    ...(includeMaxAge ? { maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
  };
}

@ApiTags('Auth')
@SkipTenant()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @ApiOperation({ summary: 'Register a new user account and send verification email' })
  async register(@Body() body: RegisterDto, @Req() req: RequestWithCookiesAndHeaders) {
    return this.authService.register(body, buildRequestMeta(req));
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a user email address using a single-use token' })
  async verifyEmail(@Body() body: VerifyEmailDto, @Req() req: RequestWithCookiesAndHeaders) {
    return this.authService.verifyEmail(body, buildRequestMeta(req));
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Resend verification email for an unverified account' })
  async resendVerification(
    @Body() body: ResendVerificationDto,
    @Req() req: RequestWithCookiesAndHeaders,
  ) {
    return this.authService.resendVerification(body, buildRequestMeta(req));
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @ApiOperation({ summary: 'Authenticate with email and password' })
  async login(
    @Body() body: LoginDto,
    @Req() req: RequestWithCookiesAndHeaders,
    @Res({ passthrough: true }) res: ResponseWithCookies,
  ) {
    const result = await this.authService.login(body, buildRequestMeta(req));
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions(true));
    return result.response;
  }

  @Public()
  @UseGuards(CsrfOriginGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh cookie and issue a fresh 15m access token' })
  async refresh(
    @Req() req: RequestWithCookiesAndHeaders,
    @Res({ passthrough: true }) res: ResponseWithCookies,
  ) {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    try {
      const result = await this.authService.refresh(rawCookie, buildRequestMeta(req));
      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions(true));
      return result.response;
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      throw error;
    }
  }

  @Public()
  @UseGuards(CsrfOriginGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke current session and clear refresh cookie' })
  async logout(
    @Req() req: RequestWithCookiesAndHeaders,
    @Res({ passthrough: true }) res: ResponseWithCookies,
  ) {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    const authHeader = req.headers?.authorization;
    const bearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    const result = await this.authService.logout(rawCookie, bearer, buildRequestMeta(req));
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
    return result;
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Request a single-use password reset email' })
  async forgotPassword(
    @Body() body: ForgotPasswordDto,
    @Req() req: RequestWithCookiesAndHeaders,
  ) {
    return this.authService.forgotPassword(body, buildRequestMeta(req));
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password using token and revoke all active sessions' })
  async resetPassword(
    @Body() body: ResetPasswordDto,
    @Req() req: RequestWithCookiesAndHeaders,
  ) {
    return this.authService.resetPassword(body, buildRequestMeta(req));
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get authenticated user, active company, memberships, and permissions' })
  async me(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Req() req: RequestWithCookiesAndHeaders,
  ) {
    const rawHeader = req.headers?.['x-company-id'];
    const headerCompanyId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const normalized =
      headerCompanyId && /^[0-9a-f-]{36}$/i.test(headerCompanyId.trim())
        ? headerCompanyId.trim()
        : undefined;
    return this.authService.getMe(currentUser.userId, currentUser.sessionId, normalized);
  }
}
