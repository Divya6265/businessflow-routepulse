import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type {
  AuthMeResponse,
  AuthMembershipContext,
  AuthTokenResponse,
  AuthUser,
  CompanyStatus,
  ForgotPasswordInput,
  LoginInput,
  MembershipStatus,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  UserStatus,
  VerifyEmailInput,
} from '@workspace/shared';
import { getEnv } from '../../common/config/env.config';
import { AppError } from '../../common/filters/all-exceptions.filter';
import {
  AccessTokenPayload,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from '../../common/guards/jwt-auth.guard';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  companyMemberships,
  emailVerificationTokens,
  membershipRoles,
  passwordResetTokens,
  permissions,
  rolePermissions,
  roles,
  userSessions,
  users,
} from '../../infrastructure/database/schema';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

export const REFRESH_COOKIE_NAME = 'bf_refresh_token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
export const ACCESS_TOKEN_TTL_SECONDS = 900;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

export function hashOpaqueToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
  deviceName?: string | null;
}

export interface AuthSessionResult {
  response: AuthTokenResponse;
  refreshToken: string;
}

export function toAuthUser(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    status: row.status as UserStatus,
    emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly outboxService: OutboxService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async signAccessToken(userId: string, sessionId: string): Promise<string> {
    const env = getEnv();
    const payload: AccessTokenPayload = {
      sub: userId,
      sid: sessionId,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      jti: randomUUID(),
    };
    return this.jwtService.signAsync(payload, {
      secret: env.JWT_ACCESS_SECRET,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    });
  }

  async register(
    input: RegisterInput,
    meta: RequestMeta = {},
  ): Promise<{ user: AuthUser; verificationRequired: true }> {
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const rawToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + VERIFY_TOKEN_TTL_MS);

    const createdUser = await this.databaseService.runSystemTransaction(async (tx) => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (existing) {
        throw new AppError('CONFLICT', 409, 'An account with this email already exists.');
      }

      const [user] = await tx
        .insert(users)
        .values({
          name: input.name,
          email: input.email,
          passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: null,
        })
        .returning();

      await tx.insert(emailVerificationTokens).values({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      await this.outboxService.enqueue(tx, {
        companyId: null,
        eventType: 'core.auth.verification_email.v1',
        aggregateType: 'user',
        aggregateId: user.id,
        payload: {
          to: user.email,
          name: user.name,
          token: rawToken,
        },
      });

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId: user.id,
        action: 'auth.register',
        entityType: 'user',
        entityId: user.id,
        newValues: { email: user.email, name: user.name },
        ipAddress: meta.ipAddress,
      });

      return user;
    });

    return {
      user: toAuthUser(createdUser),
      verificationRequired: true,
    };
  }

  async verifyEmail(
    input: VerifyEmailInput,
    meta: RequestMeta = {},
  ): Promise<{ verified: true }> {
    const tokenHash = hashOpaqueToken(input.token);
    const now = new Date();

    await this.databaseService.runSystemTransaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(emailVerificationTokens)
        .where(
          and(
            eq(emailVerificationTokens.tokenHash, tokenHash),
            isNull(emailVerificationTokens.usedAt),
            gt(emailVerificationTokens.expiresAt, now),
          ),
        )
        .limit(1);

      if (!record) {
        throw new AppError('VALIDATION_ERROR', 422, 'Verification token is invalid or expired.');
      }

      await tx
        .update(emailVerificationTokens)
        .set({ usedAt: now })
        .where(eq(emailVerificationTokens.id, record.id));

      await tx
        .update(users)
        .set({ emailVerifiedAt: now, updatedAt: now })
        .where(eq(users.id, record.userId));

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId: record.userId,
        action: 'auth.email_verified',
        entityType: 'user',
        entityId: record.userId,
        ipAddress: meta.ipAddress,
      });
    });

    return { verified: true };
  }

  async resendVerification(
    input: ResendVerificationInput,
    meta: RequestMeta = {},
  ): Promise<{ message: string }> {
    const genericMessage =
      'If an unverified account matches that email, a verification link has been sent.';
    const rawToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + VERIFY_TOKEN_TTL_MS);

    await this.databaseService.runSystemTransaction(async (tx) => {
      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (!user || user.emailVerifiedAt !== null || user.status !== 'ACTIVE') {
        return;
      }

      await tx
        .update(emailVerificationTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(emailVerificationTokens.userId, user.id),
            isNull(emailVerificationTokens.usedAt),
          ),
        );

      await tx.insert(emailVerificationTokens).values({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      await this.outboxService.enqueue(tx, {
        companyId: null,
        eventType: 'core.auth.verification_email.v1',
        aggregateType: 'user',
        aggregateId: user.id,
        payload: {
          to: user.email,
          name: user.name,
          token: rawToken,
        },
      });

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId: user.id,
        action: 'auth.verification_resent',
        entityType: 'user',
        entityId: user.id,
        ipAddress: meta.ipAddress,
      });
    });

    return { message: genericMessage };
  }

  async login(input: LoginInput, meta: RequestMeta = {}): Promise<AuthSessionResult> {
    const [user] = await this.databaseService.runSystemTransaction((tx) =>
      tx.select().from(users).where(eq(users.email, input.email)).limit(1),
    );

    if (!user) {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid email or password.');
    }

    const passwordValid = await argon2.verify(user.passwordHash, input.password);
    if (!passwordValid) {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid email or password.');
    }

    if (user.status !== 'ACTIVE') {
      throw new AppError('ACCOUNT_SUSPENDED', 403, 'This account is currently suspended.');
    }

    if (!user.emailVerifiedAt) {
      throw new AppError(
        'EMAIL_NOT_VERIFIED',
        403,
        'Please verify your email address before signing in.',
      );
    }

    const rawRefreshToken = generateOpaqueToken();
    const refreshTokenHash = hashOpaqueToken(rawRefreshToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

    const session = await this.databaseService.runInUserTransaction(
      user.id,
      async (tx) => {
        const activeMemberships = await tx
          .select({ companyId: companyMemberships.companyId })
          .from(companyMemberships)
          .innerJoin(companies, eq(companyMemberships.companyId, companies.id))
          .where(
            and(
              eq(companyMemberships.userId, user.id),
              eq(companyMemberships.status, 'ACTIVE'),
              eq(companies.status, 'ACTIVE'),
            ),
          );

        const activeCompanyId =
          activeMemberships.length === 1 ? activeMemberships[0]!.companyId : null;

        const [createdSession] = await tx
          .insert(userSessions)
          .values({
            userId: user.id,
            activeCompanyId,
            refreshTokenHash,
            tokenFamilyId: randomUUID(),
            deviceName: meta.deviceName ?? null,
            userAgent: meta.userAgent ?? null,
            ipAddress: meta.ipAddress ?? null,
            expiresAt,
            lastUsedAt: now,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId: null,
          userId: user.id,
          action: 'auth.login',
          entityType: 'user_session',
          entityId: createdSession.id,
          ipAddress: meta.ipAddress,
        });

        return createdSession;
      },
      { userEmail: user.email },
    );

    const accessToken = await this.signAccessToken(user.id, session.id);

    return {
      refreshToken: rawRefreshToken,
      response: {
        accessToken,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: toAuthUser(user),
      },
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestMeta = {},
  ): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new AppError('UNAUTHENTICATED', 401, 'Refresh token is required.');
    }

    const presentedHash = hashOpaqueToken(rawRefreshToken);
    const nextRawToken = generateOpaqueToken();
    const nextHash = hashOpaqueToken(nextRawToken);
    const now = new Date();
    const nextExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

    const outcome = await this.databaseService.runSystemTransaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(userSessions)
        .where(
          or(
            eq(userSessions.refreshTokenHash, presentedHash),
            eq(userSessions.previousRefreshTokenHash, presentedHash),
          ),
        )
        .limit(1);

      if (!session || session.revokedAt !== null || session.expiresAt <= now) {
        return { status: 'invalid' as const };
      }

      if (session.refreshTokenHash !== presentedHash) {
        await tx
          .update(userSessions)
          .set({ revokedAt: now })
          .where(
            and(
              eq(userSessions.tokenFamilyId, session.tokenFamilyId),
              isNull(userSessions.revokedAt),
            ),
          );

        await this.auditLogsService.record(tx, {
          companyId: null,
          userId: session.userId,
          action: 'auth.refresh_reuse_detected',
          entityType: 'user_session',
          entityId: session.id,
          newValues: { tokenFamilyId: session.tokenFamilyId },
          ipAddress: meta.ipAddress,
        });

        return { status: 'reused' as const };
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);

      if (!user || user.status !== 'ACTIVE' || !user.emailVerifiedAt) {
        return { status: 'invalid' as const };
      }

      const updatedRows = await tx
        .update(userSessions)
        .set({
          previousRefreshTokenHash: presentedHash,
          refreshTokenHash: nextHash,
          rotatedAt: now,
          lastUsedAt: now,
          expiresAt: nextExpiresAt,
        })
        .where(
          and(
            eq(userSessions.id, session.id),
            eq(userSessions.refreshTokenHash, presentedHash),
            isNull(userSessions.revokedAt),
          ),
        )
        .returning({ id: userSessions.id });

      if (updatedRows.length === 0) {
        return { status: 'race_lost' as const };
      }

      return {
        status: 'rotated' as const,
        sessionId: session.id,
        user,
      };
    });

    if (outcome.status !== 'rotated') {
      throw new AppError('UNAUTHENTICATED', 401, 'Session expired or invalid.');
    }

    const accessToken = await this.signAccessToken(outcome.user.id, outcome.sessionId);

    return {
      refreshToken: nextRawToken,
      response: {
        accessToken,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: toAuthUser(outcome.user),
      },
    };
  }

  async logout(
    rawRefreshToken: string | undefined,
    bearerHeader: string | undefined,
    meta: RequestMeta = {},
  ): Promise<{ loggedOut: true }> {
    const now = new Date();
    let targetSessionId: string | null = null;
    let targetUserId: string | null = null;

    if (rawRefreshToken) {
      const tokenHash = hashOpaqueToken(rawRefreshToken);
      const [session] = await this.databaseService.runSystemTransaction((tx) =>
        tx
          .select({ id: userSessions.id, userId: userSessions.userId })
          .from(userSessions)
          .where(eq(userSessions.refreshTokenHash, tokenHash))
          .limit(1),
      );
      if (session) {
        targetSessionId = session.id;
        targetUserId = session.userId;
      }
    } else if (bearerHeader && bearerHeader.startsWith('Bearer ')) {
      try {
        const env = getEnv();
        const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
          bearerHeader.slice('Bearer '.length).trim(),
          {
            secret: env.JWT_ACCESS_SECRET,
            issuer: JWT_ISSUER,
            audience: JWT_AUDIENCE,
          },
        );
        targetSessionId = payload.sid;
        targetUserId = payload.sub;
      } catch {
        // Ignore invalid bearer token on logout; still clear cookie cleanly.
      }
    }

    if (targetSessionId) {
      await this.databaseService.runSystemTransaction(async (tx) => {
        await tx
          .update(userSessions)
          .set({ revokedAt: now })
          .where(and(eq(userSessions.id, targetSessionId), isNull(userSessions.revokedAt)));

        await this.auditLogsService.record(tx, {
          companyId: null,
          userId: targetUserId,
          action: 'auth.logout',
          entityType: 'user_session',
          entityId: targetSessionId,
          ipAddress: meta.ipAddress,
        });
      });
    }

    return { loggedOut: true };
  }

  async forgotPassword(
    input: ForgotPasswordInput,
    meta: RequestMeta = {},
  ): Promise<{ message: string }> {
    const genericMessage =
      'If an account matches that email, password reset instructions have been sent.';
    const rawToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MS);

    await this.databaseService.runSystemTransaction(async (tx) => {
      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (!user || user.status !== 'ACTIVE') {
        return;
      }

      await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

      await tx.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      await this.outboxService.enqueue(tx, {
        companyId: null,
        eventType: 'core.auth.password_reset_email.v1',
        aggregateType: 'user',
        aggregateId: user.id,
        payload: {
          to: user.email,
          name: user.name,
          token: rawToken,
        },
      });

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId: user.id,
        action: 'auth.forgot_password',
        entityType: 'user',
        entityId: user.id,
        ipAddress: meta.ipAddress,
      });
    });

    return { message: genericMessage };
  }

  async resetPassword(
    input: ResetPasswordInput,
    meta: RequestMeta = {},
  ): Promise<{ reset: true }> {
    const tokenHash = hashOpaqueToken(input.token);
    const newPasswordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
    const now = new Date();

    await this.databaseService.runSystemTransaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(passwordResetTokens)
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, now),
          ),
        )
        .limit(1);

      if (!record) {
        throw new AppError('VALIDATION_ERROR', 422, 'Password reset token is invalid or expired.');
      }

      await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(eq(passwordResetTokens.id, record.id));

      await tx
        .update(users)
        .set({ passwordHash: newPasswordHash, updatedAt: now })
        .where(eq(users.id, record.userId));

      await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(and(eq(userSessions.userId, record.userId), isNull(userSessions.revokedAt)));

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId: record.userId,
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: record.userId,
        ipAddress: meta.ipAddress,
      });
    });

    return { reset: true };
  }

  async getMe(
    userId: string,
    sessionId: string,
    headerCompanyId?: string,
  ): Promise<AuthMeResponse> {
    const [sessionRow] = await this.databaseService.runSystemTransaction((tx) =>
      tx
        .select({ activeCompanyId: userSessions.activeCompanyId })
        .from(userSessions)
        .where(eq(userSessions.id, sessionId))
        .limit(1),
    );

    const [userRow] = await this.databaseService.runSystemTransaction((tx) =>
      tx.select().from(users).where(eq(users.id, userId)).limit(1),
    );

    if (!userRow) {
      throw new AppError('UNAUTHENTICATED', 401, 'Authenticated user not found.');
    }

    const membershipRows = await this.databaseService.runInUserTransaction(userId, (tx) =>
      tx
        .select({
          membershipId: companyMemberships.id,
          companyId: companies.id,
          companyName: companies.name,
          companySlug: companies.slug,
          companyStatus: companies.status,
          membershipStatus: companyMemberships.status,
        })
        .from(companyMemberships)
        .innerJoin(companies, eq(companyMemberships.companyId, companies.id))
        .where(
          and(
            eq(companyMemberships.userId, userId),
            eq(companyMemberships.status, 'ACTIVE'),
            eq(companies.status, 'ACTIVE'),
          ),
        ),
    );

    const accessibleIds = new Set(membershipRows.map((m) => m.companyId));
    const candidateCompanyId = headerCompanyId ?? sessionRow?.activeCompanyId ?? null;
    const activeCompanyId =
      candidateCompanyId && accessibleIds.has(candidateCompanyId) ? candidateCompanyId : null;
    const memberships: AuthMembershipContext[] = [];
    const permissionSet = new Set<string>();

    for (const row of membershipRows) {
      const assignedRoles = await this.databaseService.runInTenantTransaction(
        row.companyId,
        (tx) =>
          tx
            .select({
              id: roles.id,
              name: roles.name,
              slug: roles.slug,
            })
            .from(membershipRoles)
            .innerJoin(roles, eq(membershipRoles.roleId, roles.id))
            .where(eq(membershipRoles.membershipId, row.membershipId)),
        { userId },
      );

      memberships.push({
        membershipId: row.membershipId,
        companyId: row.companyId,
        companyName: row.companyName,
        companySlug: row.companySlug,
        companyStatus: row.companyStatus as CompanyStatus,
        membershipStatus: row.membershipStatus as MembershipStatus,
        roles: assignedRoles,
      });

      if (activeCompanyId && row.companyId === activeCompanyId && assignedRoles.length > 0) {
        const permRows = await this.databaseService.runInTenantTransaction(
          row.companyId,
          (tx) =>
            tx
              .select({ key: permissions.key })
              .from(membershipRoles)
              .innerJoin(rolePermissions, eq(membershipRoles.roleId, rolePermissions.roleId))
              .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
              .where(eq(membershipRoles.membershipId, row.membershipId)),
          { userId },
        );
        for (const p of permRows) {
          permissionSet.add(p.key);
        }
      }
    }

    return {
      user: toAuthUser(userRow),
      activeCompanyId,
      memberships,
      permissions: Array.from(permissionSet),
    };
  }
}
