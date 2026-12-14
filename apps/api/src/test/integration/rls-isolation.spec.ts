import { randomUUID } from 'node:crypto';
import { eq, isNull } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import {
  createTestRuntimeDatabaseService,
  getTestMigrationUrl,
  getTestRuntimeUrl,
  resetTestDb,
} from '../helpers/test-db';

describe('PostgreSQL RLS & NOBYPASSRLS tenant isolation (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let ownerRoleId: string;

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 5 });
    pool = runtime.pool;
    dbService = runtime.dbService;
  });

  beforeEach(async () => {
    await resetTestDb();
    const roles = await dbService.runSystemTransaction((tx) =>
      tx
        .select()
        .from(schema.roles)
        .where(isNull(schema.roles.companyId)),
    );
    const ownerRole = roles.find((r) => r.slug === 'owner');
    if (!ownerRole) {
      throw new Error('Seeded owner system role missing');
    }
    ownerRoleId = ownerRole.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedTwoIsolatedCompanies() {
    const userAId = randomUUID();
    const userBId = randomUUID();
    const companyAId = randomUUID();
    const companyBId = randomUUID();

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values([
        { id: userAId, name: 'User A', email: 'user-a@test.local', passwordHash: 'hash-a' },
        { id: userBId, name: 'User B', email: 'user-b@test.local', passwordHash: 'hash-b' },
      ]);
    });

    const membershipAId = await dbService.runInUserTransaction(
      userAId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyAId,
          name: 'Company A',
          slug: 'company-a',
        });
        const [membership] = await tx
          .insert(schema.companyMemberships)
          .values({
            companyId: companyAId,
            userId: userAId,
            status: 'ACTIVE',
            joinedAt: new Date(),
          })
          .returning({ id: schema.companyMemberships.id });
        return membership.id;
      },
      { onboardingCompanyId: companyAId, userEmail: 'user-a@test.local' },
    );

    const membershipBId = await dbService.runInUserTransaction(
      userBId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyBId,
          name: 'Company B',
          slug: 'company-b',
        });
        const [membership] = await tx
          .insert(schema.companyMemberships)
          .values({
            companyId: companyBId,
            userId: userBId,
            status: 'ACTIVE',
            joinedAt: new Date(),
          })
          .returning({ id: schema.companyMemberships.id });
        return membership.id;
      },
      { onboardingCompanyId: companyBId, userEmail: 'user-b@test.local' },
    );

    await dbService.runInTenantTransaction(companyAId, async (tx) => {
      await tx.insert(schema.membershipRoles).values({
        companyId: companyAId,
        membershipId: membershipAId,
        roleId: ownerRoleId,
      });
      await tx.insert(schema.companyInvitations).values({
        companyId: companyAId,
        email: 'invite-a@test.local',
        roleId: ownerRoleId,
        tokenHash: 'hash-invite-a',
        invitedByUserId: userAId,
        expiresAt: new Date(Date.now() + 3600_000),
      });
      await tx.insert(schema.auditLogs).values({
        companyId: companyAId,
        userId: userAId,
        action: 'company.created',
        entityType: 'company',
        entityId: companyAId,
      });
    });

    await dbService.runInTenantTransaction(companyBId, async (tx) => {
      await tx.insert(schema.membershipRoles).values({
        companyId: companyBId,
        membershipId: membershipBId,
        roleId: ownerRoleId,
      });
      await tx.insert(schema.companyInvitations).values({
        companyId: companyBId,
        email: 'invite-b@test.local',
        roleId: ownerRoleId,
        tokenHash: 'hash-invite-b',
        invitedByUserId: userBId,
        expiresAt: new Date(Date.now() + 3600_000),
      });
      await tx.insert(schema.auditLogs).values({
        companyId: companyBId,
        userId: userBId,
        action: 'company.created',
        entityType: 'company',
        entityId: companyBId,
      });
    });

    return { userAId, userBId, companyAId, companyBId, membershipAId, membershipBId };
  }

  it('verifies runtime connection runs as non-superuser NOBYPASSRLS role app_runtime', async () => {
    const result = await pool.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      `SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );

    expect(result.rows[0]?.current_user).toBe('app_runtime');
    expect(result.rows[0]?.rolsuper).toBe(false);
    expect(result.rows[0]?.rolbypassrls).toBe(false);
  });

  it('fails closed on strict tenant table membership_roles when app.current_company_id is missing', async () => {
    const { companyAId, membershipAId } = await seedTwoIsolatedCompanies();

    const rowsWithoutContext = await dbService.runSystemTransaction((tx) =>
      tx.select().from(schema.membershipRoles),
    );
    expect(rowsWithoutContext).toHaveLength(0);

    await expect(
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.membershipRoles).values({
          companyId: companyAId,
          membershipId: membershipAId,
          roleId: ownerRoleId,
        }),
      ),
    ).rejects.toThrow();
  });

  it('isolates Company A from Company B across membership_roles, company_invitations, and audit_logs', async () => {
    const { companyAId, companyBId } = await seedTwoIsolatedCompanies();

    const visibleInA = await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const rolesRows = await tx.select().from(schema.membershipRoles);
      const inviteRows = await tx.select().from(schema.companyInvitations);
      const auditRows = await tx.select().from(schema.auditLogs);
      return { rolesRows, inviteRows, auditRows };
    });

    expect(visibleInA.rolesRows).toHaveLength(1);
    expect(visibleInA.rolesRows[0]?.companyId).toBe(companyAId);
    expect(visibleInA.inviteRows).toHaveLength(1);
    expect(visibleInA.inviteRows[0]?.companyId).toBe(companyAId);
    expect(visibleInA.auditRows).toHaveLength(1);
    expect(visibleInA.auditRows[0]?.companyId).toBe(companyAId);

    const crossMutate = await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const updatedInvites = await tx
        .update(schema.companyInvitations)
        .set({ status: 'REVOKED' })
        .where(eq(schema.companyInvitations.companyId, companyBId))
        .returning();
      const deletedRoles = await tx
        .delete(schema.membershipRoles)
        .where(eq(schema.membershipRoles.companyId, companyBId))
        .returning();
      return { updatedInvites, deletedRoles };
    });

    expect(crossMutate.updatedInvites).toHaveLength(0);
    expect(crossMutate.deletedRoles).toHaveLength(0);
  });

  it('prevents tenant context leakage across sequential transactions on a max: 1 pool', async () => {
    const { companyAId, companyBId } = await seedTwoIsolatedCompanies();
    const singleConnPool = new Pool({ connectionString: getTestRuntimeUrl(), max: 1 });
    const pooledDb = new DatabaseService(singleConnPool);

    try {
      const firstRows = await pooledDb.runInTenantTransaction(companyAId, (tx) =>
        tx.select().from(schema.membershipRoles),
      );
      expect(firstRows).toHaveLength(1);
      expect(firstRows[0]?.companyId).toBe(companyAId);

      const secondRows = await pooledDb.runInTenantTransaction(companyBId, (tx) =>
        tx.select().from(schema.membershipRoles),
      );
      expect(secondRows).toHaveLength(1);
      expect(secondRows[0]?.companyId).toBe(companyBId);

      const thirdRows = await pooledDb.runSystemTransaction((tx) =>
        tx.select().from(schema.membershipRoles),
      );
      expect(thirdRows).toHaveLength(0);
    } finally {
      await singleConnPool.end();
    }
  });

  async function capturePgError(fn: () => Promise<unknown>): Promise<{
    code?: string;
    message?: string;
  }> {
    let captured: unknown;
    try {
      await fn();
    } catch (error) {
      captured = error;
    }
    expect(captured).toBeDefined();
    return ((captured as { cause?: unknown })?.cause ?? captured) as {
      code?: string;
      message?: string;
    };
  }

  it('enforces membership_roles trigger: blocks cross-company custom role while allowing system role', async () => {
    const { companyAId, companyBId, membershipAId } = await seedTwoIsolatedCompanies();

    const customRoleB = await dbService.runInTenantTransaction(companyBId, async (tx) => {
      const [inserted] = await tx
        .insert(schema.roles)
        .values({
          companyId: companyBId,
          name: 'Custom B Role',
          slug: 'custom_b_role',
          isSystem: false,
        })
        .returning();
      return inserted;
    });

    const pgError = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.membershipRoles).values({
          companyId: companyAId,
          membershipId: membershipAId,
          roleId: customRoleB.id,
        }),
      ),
    );

    expect(pgError.code).toBe('23514');
    expect(pgError.message).toMatch(/Cross-company role assignment rejected/i);
  });

  it('keeps audit_logs append-only for app_runtime (blocks UPDATE and DELETE)', async () => {
    const { companyAId } = await seedTwoIsolatedCompanies();

    const updatePgError = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx
          .update(schema.auditLogs)
          .set({ action: 'tampered' })
          .where(eq(schema.auditLogs.companyId, companyAId)),
      ),
    );
    expect(updatePgError.code).toBe('42501');
    expect(updatePgError.message).toMatch(/permission denied/i);

    const deletePgError = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.delete(schema.auditLogs).where(eq(schema.auditLogs.companyId, companyAId)),
      ),
    );
    expect(deletePgError.code).toBe('42501');
    expect(deletePgError.message).toMatch(/permission denied/i);
  });

  it('confirms test migration URL uses distinct owner role from runtime app_runtime', async () => {
    const migrationUrl = getTestMigrationUrl();
    expect(migrationUrl).not.toContain('app_runtime');
  });
});
