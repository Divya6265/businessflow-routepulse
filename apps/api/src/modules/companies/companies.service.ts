import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type {
  CompanyMembershipSummary,
  CompanyStatus,
  CompanySummary,
  CreateCompanyInput,
  MembershipStatus,
  UpdateCompanyInput,
} from '@workspace/shared';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  companyMemberships,
  membershipRoles,
  permissions,
  rolePermissions,
  roles,
  userSessions,
} from '../../infrastructure/database/schema';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

function slugifyName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'company';
}

function toCompanySummary(row: typeof companies.$inferSelect): CompanySummary {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    email: row.email ?? null,
    phone: row.phone ?? null,
    address: row.address ?? null,
    status: row.status as CompanyStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async createCompany(
    user: AuthenticatedUser,
    input: CreateCompanyInput,
    ipAddress?: string | null,
  ): Promise<CompanySummary> {
    const newCompanyId = randomUUID();
    const now = new Date();
    const explicitSlug = input.slug?.trim().toLowerCase();

    const created = await this.databaseService.runInUserTransaction(
      user.userId,
      async (tx) => {
        let finalSlug = explicitSlug ?? slugifyName(input.name);
        const [existingBySlug] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, finalSlug))
          .limit(1);

        if (existingBySlug) {
          if (explicitSlug) {
            throw new AppError('CONFLICT', 409, 'Company slug is already in use.');
          }
          finalSlug = `${finalSlug}-${randomBytes(3).toString('hex')}`;
        }

        const [company] = await tx
          .insert(companies)
          .values({
            id: newCompanyId,
            name: input.name,
            slug: finalSlug,
            email: input.email ?? null,
            phone: input.phone ?? null,
            address: input.address ?? null,
            status: 'ACTIVE',
          })
          .returning();

        const [membership] = await tx
          .insert(companyMemberships)
          .values({
            companyId: newCompanyId,
            userId: user.userId,
            status: 'ACTIVE',
            joinedAt: now,
          })
          .returning({ id: companyMemberships.id });

        // Establish tenant context inside this same transaction so strict RLS on membership_roles & audit_logs succeeds atomically
        await tx.execute(sql`SELECT set_config('app.current_company_id', ${newCompanyId}, true)`);

        const [ownerRole] = await tx
          .select({ id: roles.id })
          .from(roles)
          .where(and(eq(roles.slug, 'owner'), isNull(roles.companyId)))
          .limit(1);

        if (!ownerRole) {
          throw new Error('System owner role is not seeded in database');
        }

        await tx.insert(membershipRoles).values({
          companyId: newCompanyId,
          membershipId: membership.id,
          roleId: ownerRole.id,
        });

        await tx
          .update(userSessions)
          .set({ activeCompanyId: newCompanyId })
          .where(eq(userSessions.id, user.sessionId));

        await this.auditLogsService.record(tx, {
          companyId: newCompanyId,
          userId: user.userId,
          action: 'company.created',
          entityType: 'company',
          entityId: newCompanyId,
          newValues: {
            name: company.name,
            slug: company.slug,
          },
          ipAddress: ipAddress ?? null,
        });

        return company;
      },
      {
        userEmail: user.email,
        onboardingCompanyId: newCompanyId,
      },
    );

    return toCompanySummary(created);
  }

  async listAccessibleCompanies(userId: string): Promise<CompanyMembershipSummary[]> {
    const memberships = await this.databaseService.runInUserTransaction(userId, (tx) =>
      tx
        .select({
          membershipId: companyMemberships.id,
          companyId: companies.id,
          companyName: companies.name,
          companySlug: companies.slug,
          companyStatus: companies.status,
          membershipStatus: companyMemberships.status,
          joinedAt: companyMemberships.joinedAt,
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

    const results: CompanyMembershipSummary[] = [];
    for (const item of memberships) {
      const assignedRoles = await this.databaseService.runInTenantTransaction(
        item.companyId,
        (tx) =>
          tx
            .select({
              id: roles.id,
              name: roles.name,
              slug: roles.slug,
            })
            .from(membershipRoles)
            .innerJoin(roles, eq(membershipRoles.roleId, roles.id))
            .where(eq(membershipRoles.membershipId, item.membershipId)),
        { userId },
      );

      results.push({
        membershipId: item.membershipId,
        companyId: item.companyId,
        companyName: item.companyName,
        companySlug: item.companySlug,
        companyStatus: item.companyStatus as CompanyStatus,
        status: item.membershipStatus as MembershipStatus,
        roles: assignedRoles,
        joinedAt: item.joinedAt ? item.joinedAt.toISOString() : null,
      });
    }

    return results;
  }

  async getCompanyById(companyId: string, userId: string): Promise<CompanySummary> {
    const [company] = await this.databaseService.runInTenantTransaction(
      companyId,
      (tx) => tx.select().from(companies).where(eq(companies.id, companyId)).limit(1),
      { userId },
    );

    if (!company) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Company not found.');
    }

    return toCompanySummary(company);
  }

  async switchCurrentCompany(
    user: AuthenticatedUser,
    companyId: string,
    ipAddress?: string | null,
  ): Promise<{ activeCompany: CompanySummary; permissions: string[] }> {
    const result = await this.databaseService.runInTenantTransaction(
      companyId,
      async (tx) => {
        const [row] = await tx
          .select({
            membershipId: companyMemberships.id,
            company: companies,
          })
          .from(companyMemberships)
          .innerJoin(companies, eq(companyMemberships.companyId, companies.id))
          .where(
            and(
              eq(companyMemberships.companyId, companyId),
              eq(companyMemberships.userId, user.userId),
              eq(companyMemberships.status, 'ACTIVE'),
              eq(companies.status, 'ACTIVE'),
            ),
          )
          .limit(1);

        if (!row) {
          return null;
        }

        await tx
          .update(userSessions)
          .set({ activeCompanyId: companyId })
          .where(eq(userSessions.id, user.sessionId));

        const permRows = await tx
          .select({ key: permissions.key })
          .from(membershipRoles)
          .innerJoin(rolePermissions, eq(membershipRoles.roleId, rolePermissions.roleId))
          .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
          .where(eq(membershipRoles.membershipId, row.membershipId));

        await this.auditLogsService.record(tx, {
          companyId,
          userId: user.userId,
          action: 'company.switched',
          entityType: 'company',
          entityId: companyId,
          ipAddress: ipAddress ?? null,
        });

        return {
          activeCompany: toCompanySummary(row.company),
          permissions: Array.from(new Set(permRows.map((p) => p.key))),
        };
      },
      { userId: user.userId, userEmail: user.email },
    );

    if (!result) {
      throw new AppError(
        'TENANT_ACCESS_DENIED',
        403,
        'You do not have active access to this company.',
      );
    }

    return result;
  }

  async updateCompany(
    companyId: string,
    userId: string,
    input: UpdateCompanyInput,
    ipAddress?: string | null,
  ): Promise<CompanySummary> {
    const now = new Date();
    const updated = await this.databaseService.runInTenantTransaction(
      companyId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(companies)
          .where(eq(companies.id, companyId))
          .limit(1);

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Company not found.');
        }

        const nextValues = {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          updatedAt: now,
        };

        const [saved] = await tx
          .update(companies)
          .set(nextValues)
          .where(eq(companies.id, companyId))
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'company.updated',
          entityType: 'company',
          entityId: companyId,
          oldValues: {
            name: existing.name,
            email: existing.email,
            phone: existing.phone,
            address: existing.address,
          },
          newValues: {
            name: saved.name,
            email: saved.email,
            phone: saved.phone,
            address: saved.address,
          },
          ipAddress: ipAddress ?? null,
        });

        return saved;
      },
      { userId },
    );

    return toCompanySummary(updated);
  }
}
