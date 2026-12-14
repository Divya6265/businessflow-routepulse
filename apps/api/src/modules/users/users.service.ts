import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import type {
  AuthUser,
  ChangePasswordInput,
  UpdateProfileInput,
  UserSessionSummary,
} from '@workspace/shared';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { userSessions, users } from '../../infrastructure/database/schema';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { toAuthUser } from '../auth/auth.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async getMe(userId: string): Promise<AuthUser> {
    const [user] = await this.databaseService.runSystemTransaction((tx) =>
      tx.select().from(users).where(eq(users.id, userId)).limit(1),
    );

    if (!user) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'User not found.');
    }
    return toAuthUser(user);
  }

  async updateMe(
    userId: string,
    input: UpdateProfileInput,
    ipAddress?: string | null,
  ): Promise<AuthUser> {
    const now = new Date();
    const updated = await this.databaseService.runSystemTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'User not found.');
      }

      const [nextUser] = await tx
        .update(users)
        .set({ name: input.name, updatedAt: now })
        .where(eq(users.id, userId))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId,
        action: 'user.profile_updated',
        entityType: 'user',
        entityId: userId,
        oldValues: { name: existing.name },
        newValues: { name: nextUser.name },
        ipAddress: ipAddress ?? null,
      });

      return nextUser;
    });

    return toAuthUser(updated);
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    input: ChangePasswordInput,
    ipAddress?: string | null,
  ): Promise<{ changed: true }> {
    const [user] = await this.databaseService.runSystemTransaction((tx) =>
      tx.select().from(users).where(eq(users.id, userId)).limit(1),
    );

    if (!user) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'User not found.');
    }

    const valid = await argon2.verify(user.passwordHash, input.currentPassword);
    if (!valid) {
      throw new AppError('UNAUTHENTICATED', 401, 'Current password is incorrect.');
    }

    const newHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
    const now = new Date();

    await this.databaseService.runSystemTransaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: newHash, updatedAt: now })
        .where(eq(users.id, userId));

      await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(userSessions.userId, userId),
            ne(userSessions.id, currentSessionId),
            isNull(userSessions.revokedAt),
          ),
        );

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId,
        action: 'user.password_changed',
        entityType: 'user',
        entityId: userId,
        ipAddress: ipAddress ?? null,
      });
    });

    return { changed: true };
  }

  async listSessions(userId: string, currentSessionId: string): Promise<UserSessionSummary[]> {
    const rows = await this.databaseService.runSystemTransaction((tx) =>
      tx
        .select({
          id: userSessions.id,
          deviceName: userSessions.deviceName,
          ipAddress: userSessions.ipAddress,
          userAgent: userSessions.userAgent,
          lastUsedAt: userSessions.lastUsedAt,
          expiresAt: userSessions.expiresAt,
          createdAt: userSessions.createdAt,
        })
        .from(userSessions)
        .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)))
        .orderBy(desc(userSessions.createdAt)),
    );

    return rows.map((row) => ({
      id: row.id,
      deviceName: row.deviceName,
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      isCurrent: row.id === currentSessionId,
    }));
  }

  async revokeSession(
    userId: string,
    targetSessionId: string,
    ipAddress?: string | null,
  ): Promise<{ revoked: true }> {
    const now = new Date();
    const revoked = await this.databaseService.runSystemTransaction(async (tx) => {
      const updated = await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(userSessions.id, targetSessionId),
            eq(userSessions.userId, userId),
            isNull(userSessions.revokedAt),
          ),
        )
        .returning({ id: userSessions.id });

      if (updated.length === 0) {
        return false;
      }

      await this.auditLogsService.record(tx, {
        companyId: null,
        userId,
        action: 'user.session_revoked',
        entityType: 'user_session',
        entityId: targetSessionId,
        ipAddress: ipAddress ?? null,
      });

      return true;
    });

    if (!revoked) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Session not found.');
    }

    return { revoked: true };
  }
}
