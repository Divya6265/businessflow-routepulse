import { Injectable, Optional } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type {
  AcceptInvitationInput,
  InvitationStatus,
  InvitationSummary,
  InviteMemberInput,
  MembershipDetail,
  MembershipListQuery,
  MembershipStatus,
  PaginationMeta,
  UpdateMembershipInput,
} from '@workspace/shared';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { TenantContext } from '../../common/decorators/current-tenant.decorator';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../infrastructure/database/database.service';
import {
  companies,
  companyInvitations,
  companyMemberships,
  membershipRoles,
  roles,
  userSessions,
  users,
} from '../../infrastructure/database/schema';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { BillingService } from '../billing/billing.service';
import { generateOpaqueToken, hashOpaqueToken } from '../auth/auth.service';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class MembershipsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly outboxService: OutboxService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly billingService?: BillingService,
  ) {}

  private async getSystemOwnerRoleId(tx: DrizzleTx): Promise<string> {
    const [ownerRole] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.slug, 'owner'), isNull(roles.companyId)))
      .limit(1);

    if (!ownerRole) {
      throw new Error('System owner role is not seeded');
    }
    return ownerRole.id;
  }

  private async hydrateMemberships(
    tx: DrizzleTx,
    rows: Array<{
      id: string;
      companyId: string;
      userId: string;
      userName: string;
      userEmail: string;
      status: string;
      joinedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): Promise<MembershipDetail[]> {
    if (rows.length === 0) {
      return [];
    }

    const membershipIds = rows.map((r) => r.id);
    const assignedRoles = await tx
      .select({
        membershipId: membershipRoles.membershipId,
        roleId: roles.id,
        roleName: roles.name,
        roleSlug: roles.slug,
        isSystem: roles.isSystem,
      })
      .from(membershipRoles)
      .innerJoin(roles, eq(membershipRoles.roleId, roles.id))
      .where(inArray(membershipRoles.membershipId, membershipIds));

    const rolesByMembership = new Map<
      string,
      Array<{ id: string; name: string; slug: string; isSystem: boolean }>
    >();

    for (const r of assignedRoles) {
      const list = rolesByMembership.get(r.membershipId) ?? [];
      list.push({
        id: r.roleId,
        name: r.roleName,
        slug: r.roleSlug,
        isSystem: r.isSystem,
      });
      rolesByMembership.set(r.membershipId, list);
    }

    return rows.map((row) => ({
      id: row.id,
      companyId: row.companyId,
      userId: row.userId,
      userName: row.userName,
      userEmail: row.userEmail,
      status: row.status as MembershipStatus,
      roles: rolesByMembership.get(row.id) ?? [],
      joinedAt: row.joinedAt ? row.joinedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listMemberships(
    companyId: string,
    query: MembershipListQuery,
  ): Promise<{ data: MembershipDetail[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(companyMemberships.companyId, companyId)];
      if (query.status) {
        conditions.push(eq(companyMemberships.status, query.status));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(or(ilike(users.name, pattern), ilike(users.email, pattern))!);
      }

      const whereClause = and(...conditions);

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(companyMemberships)
        .innerJoin(users, eq(companyMemberships.userId, users.id))
        .where(whereClause);

      const total = countRow?.count ?? 0;
      const offset = (query.page - 1) * query.limit;

      const rows = await tx
        .select({
          id: companyMemberships.id,
          companyId: companyMemberships.companyId,
          userId: companyMemberships.userId,
          userName: users.name,
          userEmail: users.email,
          status: companyMemberships.status,
          joinedAt: companyMemberships.joinedAt,
          createdAt: companyMemberships.createdAt,
          updatedAt: companyMemberships.updatedAt,
        })
        .from(companyMemberships)
        .innerJoin(users, eq(companyMemberships.userId, users.id))
        .where(whereClause)
        .orderBy(
          query.order === 'asc'
            ? asc(companyMemberships.createdAt)
            : desc(companyMemberships.createdAt),
        )
        .limit(query.limit)
        .offset(offset);

      return {
        data: await this.hydrateMemberships(tx, rows),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getMembership(companyId: string, membershipId: string): Promise<MembershipDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const rows = await tx
        .select({
          id: companyMemberships.id,
          companyId: companyMemberships.companyId,
          userId: companyMemberships.userId,
          userName: users.name,
          userEmail: users.email,
          status: companyMemberships.status,
          joinedAt: companyMemberships.joinedAt,
          createdAt: companyMemberships.createdAt,
          updatedAt: companyMemberships.updatedAt,
        })
        .from(companyMemberships)
        .innerJoin(users, eq(companyMemberships.userId, users.id))
        .where(
          and(
            eq(companyMemberships.id, membershipId),
            eq(companyMemberships.companyId, companyId),
          ),
        )
        .limit(1);

      if (rows.length === 0) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Membership not found.');
      }

      const [hydrated] = await this.hydrateMemberships(tx, rows);
      return hydrated!;
    });
  }

  async updateMembership(
    tenant: TenantContext,
    membershipId: string,
    input: UpdateMembershipInput,
    ipAddress?: string | null,
  ): Promise<MembershipDetail> {
    const now = new Date();
    await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        const ownerRoleId = await this.getSystemOwnerRoleId(tx);
        const callerIsOwner = tenant.roleIds.includes(ownerRoleId);

        const [target] = await tx
          .select()
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.id, membershipId),
              eq(companyMemberships.companyId, tenant.companyId),
            ),
          )
          .for('update');

        if (!target) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Membership not found.');
        }

        const currentTargetRoles = await tx
          .select({ roleId: membershipRoles.roleId })
          .from(membershipRoles)
          .where(eq(membershipRoles.membershipId, target.id));

        const targetIsOwner = currentTargetRoles.some((r) => r.roleId === ownerRoleId);

        if (targetIsOwner && !callerIsOwner) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'Only an Owner can modify an Owner membership.',
          );
        }

        let targetNewRole: typeof roles.$inferSelect | null = null;
        if (input.roleId) {
          const [roleRow] = await tx
            .select()
            .from(roles)
            .where(
              and(
                eq(roles.id, input.roleId),
                or(isNull(roles.companyId), eq(roles.companyId, tenant.companyId)),
              ),
            )
            .limit(1);

          if (!roleRow) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Role not found for this company.');
          }
          if (roleRow.id === ownerRoleId && !callerIsOwner) {
            throw new AppError(
              'PERMISSION_DENIED',
              403,
              'Only an Owner can assign the Owner role.',
            );
          }
          targetNewRole = roleRow;
        }

        const wouldRemoveOwnerStatus =
          targetIsOwner &&
          ((input.status !== undefined && input.status !== 'ACTIVE') ||
            (targetNewRole !== null && targetNewRole.id !== ownerRoleId));

        if (wouldRemoveOwnerStatus && target.status === 'ACTIVE') {
          const ownerMembershipRows = await tx
            .select({ membershipId: membershipRoles.membershipId })
            .from(membershipRoles)
            .where(
              and(
                eq(membershipRoles.companyId, tenant.companyId),
                eq(membershipRoles.roleId, ownerRoleId),
              ),
            );

          const ownerMembershipIds = ownerMembershipRows.map((r) => r.membershipId);
          const activeOwners =
            ownerMembershipIds.length === 0
              ? []
              : await tx
                  .select({ id: companyMemberships.id })
                  .from(companyMemberships)
                  .where(
                    and(
                      eq(companyMemberships.companyId, tenant.companyId),
                      eq(companyMemberships.status, 'ACTIVE'),
                      inArray(companyMemberships.id, ownerMembershipIds),
                    ),
                  )
                  .for('update');

          if (activeOwners.length <= 1) {
            throw new AppError(
              'INVALID_STATUS_TRANSITION',
              409,
              'Cannot demote or deactivate the last active Owner.',
            );
          }
        }

        if (input.status !== undefined) {
          await tx
            .update(companyMemberships)
            .set({ status: input.status, updatedAt: now })
            .where(
              and(
                eq(companyMemberships.id, target.id),
                eq(companyMemberships.companyId, tenant.companyId),
              ),
            );

          if (input.status !== 'ACTIVE') {
            await tx
              .update(userSessions)
              .set({ activeCompanyId: null })
              .where(
                and(
                  eq(userSessions.userId, target.userId),
                  eq(userSessions.activeCompanyId, tenant.companyId),
                ),
              );
          }
        }

        if (targetNewRole) {
          await tx
            .delete(membershipRoles)
            .where(
              and(
                eq(membershipRoles.companyId, tenant.companyId),
                eq(membershipRoles.membershipId, target.id),
              ),
            );

          await tx.insert(membershipRoles).values({
            companyId: tenant.companyId,
            membershipId: target.id,
            roleId: targetNewRole.id,
          });
        }

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'membership.updated',
          entityType: 'company_membership',
          entityId: target.id,
          oldValues: {
            status: target.status,
            roleIds: currentTargetRoles.map((r) => r.roleId),
          },
          newValues: {
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(targetNewRole ? { roleId: targetNewRole.id } : {}),
          },
          ipAddress: ipAddress ?? null,
        });
      },
      { userId: tenant.userId },
    );

    return this.getMembership(tenant.companyId, membershipId);
  }

  async revokeMembership(
    tenant: TenantContext,
    membershipId: string,
    ipAddress?: string | null,
  ): Promise<{ revoked: true }> {
    const now = new Date();
    await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        const ownerRoleId = await this.getSystemOwnerRoleId(tx);
        const callerIsOwner = tenant.roleIds.includes(ownerRoleId);

        const [target] = await tx
          .select()
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.id, membershipId),
              eq(companyMemberships.companyId, tenant.companyId),
            ),
          )
          .for('update');

        if (!target) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Membership not found.');
        }

        const currentTargetRoles = await tx
          .select({ roleId: membershipRoles.roleId })
          .from(membershipRoles)
          .where(eq(membershipRoles.membershipId, target.id));

        const targetIsOwner = currentTargetRoles.some((r) => r.roleId === ownerRoleId);

        if (targetIsOwner && !callerIsOwner) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'Only an Owner can revoke an Owner membership.',
          );
        }

        if (targetIsOwner && target.status === 'ACTIVE') {
          const ownerMembershipRows = await tx
            .select({ membershipId: membershipRoles.membershipId })
            .from(membershipRoles)
            .where(
              and(
                eq(membershipRoles.companyId, tenant.companyId),
                eq(membershipRoles.roleId, ownerRoleId),
              ),
            );
          const ownerMembershipIds = ownerMembershipRows.map((r) => r.membershipId);
          const activeOwners =
            ownerMembershipIds.length === 0
              ? []
              : await tx
                  .select({ id: companyMemberships.id })
                  .from(companyMemberships)
                  .where(
                    and(
                      eq(companyMemberships.companyId, tenant.companyId),
                      eq(companyMemberships.status, 'ACTIVE'),
                      inArray(companyMemberships.id, ownerMembershipIds),
                    ),
                  )
                  .for('update');

          if (activeOwners.length <= 1) {
            throw new AppError(
              'INVALID_STATUS_TRANSITION',
              409,
              'Cannot remove the last active Owner.',
            );
          }
        }

        await tx
          .update(companyMemberships)
          .set({ status: 'REVOKED', updatedAt: now })
          .where(
            and(
              eq(companyMemberships.id, target.id),
              eq(companyMemberships.companyId, tenant.companyId),
            ),
          );

        await tx
          .update(userSessions)
          .set({ activeCompanyId: null })
          .where(
            and(
              eq(userSessions.userId, target.userId),
              eq(userSessions.activeCompanyId, tenant.companyId),
            ),
          );

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'membership.revoked',
          entityType: 'company_membership',
          entityId: target.id,
          oldValues: { status: target.status },
          newValues: { status: 'REVOKED' },
          ipAddress: ipAddress ?? null,
        });
      },
      { userId: tenant.userId },
    );

    return { revoked: true };
  }

  async inviteMember(
    tenant: TenantContext,
    inviter: AuthenticatedUser,
    input: InviteMemberInput,
    ipAddress?: string | null,
  ): Promise<InvitationSummary> {
    const rawToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);

    return this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        await this.billingService?.assertQuotaAvailable(tx, tenant.companyId, 'users');
        const ownerRoleId = await this.getSystemOwnerRoleId(tx);
        const callerIsOwner = tenant.roleIds.includes(ownerRoleId);

        const [targetRole] = await tx
          .select()
          .from(roles)
          .where(
            and(
              eq(roles.id, input.roleId),
              or(isNull(roles.companyId), eq(roles.companyId, tenant.companyId)),
            ),
          )
          .limit(1);

        if (!targetRole) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Role not found for this company.');
        }

        if (targetRole.id === ownerRoleId && !callerIsOwner) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'Only an Owner can invite another Owner.',
          );
        }

        const [existingActiveMember] = await tx
          .select({ id: companyMemberships.id })
          .from(companyMemberships)
          .innerJoin(users, eq(companyMemberships.userId, users.id))
          .where(
            and(
              eq(companyMemberships.companyId, tenant.companyId),
              eq(users.email, input.email),
              eq(companyMemberships.status, 'ACTIVE'),
            ),
          )
          .limit(1);

        if (existingActiveMember) {
          throw new AppError(
            'CONFLICT',
            409,
            'User is already an active member of this company.',
          );
        }

        await tx
          .update(companyInvitations)
          .set({ status: 'REVOKED', updatedAt: now })
          .where(
            and(
              eq(companyInvitations.companyId, tenant.companyId),
              eq(companyInvitations.email, input.email),
              eq(companyInvitations.status, 'PENDING'),
            ),
          );

        const [companyRow] = await tx
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, tenant.companyId))
          .limit(1);

        const [invitation] = await tx
          .insert(companyInvitations)
          .values({
            companyId: tenant.companyId,
            email: input.email,
            roleId: targetRole.id,
            tokenHash,
            invitedByUserId: inviter.userId,
            status: 'PENDING',
            expiresAt,
          })
          .returning();

        await this.outboxService.enqueue(tx, {
          companyId: tenant.companyId,
          eventType: 'core.company.invitation_email.v1',
          aggregateType: 'company_invitation',
          aggregateId: invitation.id,
          payload: {
            to: invitation.email,
            companyName: companyRow?.name ?? 'Company',
            inviterName: inviter.name,
            roleName: targetRole.name,
            token: rawToken,
          },
        });

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: inviter.userId,
          action: 'membership.invited',
          entityType: 'company_invitation',
          entityId: invitation.id,
          newValues: { email: invitation.email, roleId: targetRole.id },
          ipAddress: ipAddress ?? null,
        });

        return {
          id: invitation.id,
          companyId: invitation.companyId,
          email: invitation.email,
          roleId: targetRole.id,
          roleName: targetRole.name,
          roleSlug: targetRole.slug,
          status: invitation.status as InvitationStatus,
          expiresAt: invitation.expiresAt.toISOString(),
          acceptedAt: invitation.acceptedAt ? invitation.acceptedAt.toISOString() : null,
          createdAt: invitation.createdAt.toISOString(),
        };
      },
      { userId: inviter.userId, userEmail: inviter.email },
    );
  }

  async listInvitations(companyId: string): Promise<InvitationSummary[]> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const rows = await tx
        .select({
          id: companyInvitations.id,
          companyId: companyInvitations.companyId,
          email: companyInvitations.email,
          roleId: companyInvitations.roleId,
          roleName: roles.name,
          roleSlug: roles.slug,
          status: companyInvitations.status,
          expiresAt: companyInvitations.expiresAt,
          acceptedAt: companyInvitations.acceptedAt,
          createdAt: companyInvitations.createdAt,
        })
        .from(companyInvitations)
        .innerJoin(roles, eq(companyInvitations.roleId, roles.id))
        .where(eq(companyInvitations.companyId, companyId))
        .orderBy(desc(companyInvitations.createdAt));

      return rows.map((row) => ({
        id: row.id,
        companyId: row.companyId,
        email: row.email,
        roleId: row.roleId,
        roleName: row.roleName,
        roleSlug: row.roleSlug,
        status: row.status as InvitationStatus,
        expiresAt: row.expiresAt.toISOString(),
        acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      }));
    });
  }

  async revokeInvitation(
    tenant: TenantContext,
    invitationId: string,
    ipAddress?: string | null,
  ): Promise<{ revoked: true }> {
    const now = new Date();
    await this.databaseService.runInTenantTransaction(
      tenant.companyId,
      async (tx) => {
        const updated = await tx
          .update(companyInvitations)
          .set({ status: 'REVOKED', updatedAt: now })
          .where(
            and(
              eq(companyInvitations.id, invitationId),
              eq(companyInvitations.companyId, tenant.companyId),
              eq(companyInvitations.status, 'PENDING'),
            ),
          )
          .returning({ id: companyInvitations.id });

        if (updated.length === 0) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Pending invitation not found.');
        }

        await this.auditLogsService.record(tx, {
          companyId: tenant.companyId,
          userId: tenant.userId,
          action: 'membership.invitation_revoked',
          entityType: 'company_invitation',
          entityId: invitationId,
          ipAddress: ipAddress ?? null,
        });
      },
      { userId: tenant.userId },
    );

    return { revoked: true };
  }

  async acceptInvitation(
    user: AuthenticatedUser,
    input: AcceptInvitationInput,
    ipAddress?: string | null,
  ): Promise<{ companyId: string; membershipId: string }> {
    const tokenHash = hashOpaqueToken(input.token);
    const now = new Date();

    return this.databaseService.runInUserTransaction(
      user.userId,
      async (tx) => {
        const [invitation] = await tx
          .select()
          .from(companyInvitations)
          .where(eq(companyInvitations.tokenHash, tokenHash))
          .limit(1);

        if (!invitation) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'Invitation is invalid or addressed to a different email address.',
          );
        }

        if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
          throw new AppError(
            'PERMISSION_DENIED',
            403,
            'This invitation was issued to a different email address.',
          );
        }

        if (invitation.status !== 'PENDING' || invitation.expiresAt <= now) {
          throw new AppError(
            'VALIDATION_ERROR',
            422,
            'Invitation is expired or no longer active.',
          );
        }

        await tx.execute(
          sql`SELECT set_config('app.current_company_id', ${invitation.companyId}, true)`,
        );

        const [existingMembership] = await tx
          .select()
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.companyId, invitation.companyId),
              eq(companyMemberships.userId, user.userId),
            ),
          )
          .limit(1);

        let membershipId: string;
        if (existingMembership) {
          membershipId = existingMembership.id;
          await tx
            .update(companyMemberships)
            .set({ status: 'ACTIVE', joinedAt: now, updatedAt: now })
            .where(eq(companyMemberships.id, membershipId));

          await tx
            .delete(membershipRoles)
            .where(
              and(
                eq(membershipRoles.companyId, invitation.companyId),
                eq(membershipRoles.membershipId, membershipId),
              ),
            );
        } else {
          const [created] = await tx
            .insert(companyMemberships)
            .values({
              companyId: invitation.companyId,
              userId: user.userId,
              status: 'ACTIVE',
              joinedAt: now,
            })
            .returning({ id: companyMemberships.id });
          membershipId = created.id;
        }

        await tx.insert(membershipRoles).values({
          companyId: invitation.companyId,
          membershipId,
          roleId: invitation.roleId,
        });

        await tx
          .update(companyInvitations)
          .set({ status: 'ACCEPTED', acceptedAt: now, updatedAt: now })
          .where(eq(companyInvitations.id, invitation.id));

        await tx
          .update(userSessions)
          .set({ activeCompanyId: invitation.companyId })
          .where(
            and(eq(userSessions.id, user.sessionId), isNull(userSessions.activeCompanyId)),
          );

        await this.auditLogsService.record(tx, {
          companyId: invitation.companyId,
          userId: user.userId,
          action: 'membership.invitation_accepted',
          entityType: 'company_membership',
          entityId: membershipId,
          newValues: { roleId: invitation.roleId },
          ipAddress: ipAddress ?? null,
        });

        return {
          companyId: invitation.companyId,
          membershipId,
        };
      },
      { userEmail: user.email },
    );
  }
}
