import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { getEnv } from '../config/env.config';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AppError } from '../filters/all-exceptions.filter';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { userSessions, users } from '../../infrastructure/database/schema';

export const JWT_ISSUER = 'businessflow-api';
export const JWT_AUDIENCE = 'businessflow-web';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  iss: string;
  aud: string;
  jti: string;
  iat?: number;
  exp?: number;
}

interface HttpRequestWithAuth {
  headers?: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly databaseService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<HttpRequestWithAuth>();
    const authHeader = request.headers?.authorization;
    const rawHeader = Array.isArray(authHeader) ? authHeader[0] : authHeader;

    if (!rawHeader || !rawHeader.startsWith('Bearer ')) {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required.');
    }

    const token = rawHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required.');
    }

    let payload: AccessTokenPayload;
    try {
      const env = getEnv();
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: env.JWT_ACCESS_SECRET,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
    } catch {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid or expired access token.');
    }

    if (!payload.sub || !payload.sid || !payload.jti) {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid access token claims.');
    }

    const now = new Date();
    const rows = await this.databaseService.runSystemTransaction((tx) =>
      tx
        .select({
          userId: users.id,
          email: users.email,
          name: users.name,
          userStatus: users.status,
          emailVerifiedAt: users.emailVerifiedAt,
          sessionId: userSessions.id,
        })
        .from(userSessions)
        .innerJoin(users, eq(userSessions.userId, users.id))
        .where(
          and(
            eq(userSessions.id, payload.sid),
            eq(userSessions.userId, payload.sub),
            isNull(userSessions.revokedAt),
            gt(userSessions.expiresAt, now),
          ),
        )
        .limit(1),
    );

    const record = rows[0];
    if (!record || record.userStatus !== 'ACTIVE' || !record.emailVerifiedAt) {
      throw new AppError('UNAUTHENTICATED', 401, 'Session is invalid or revoked.');
    }

    request.user = {
      userId: record.userId,
      sessionId: record.sessionId,
      email: record.email,
      name: record.name,
    };

    return true;
  }
}
