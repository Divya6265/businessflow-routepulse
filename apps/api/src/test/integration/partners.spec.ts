import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsService } from '../../modules/audit-logs/audit-logs.service';
import { CustomersService } from '../../modules/businessflow/partners/customers.service';
import { SuppliersService } from '../../modules/businessflow/partners/suppliers.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('Partners (Customers & Suppliers) CRUD, Soft-Delete & Isolation', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let customersService: CustomersService;
  let suppliersService: SuppliersService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 5 });
    pool = runtime.pool;
    dbService = runtime.dbService;
    const auditLogs = new AuditLogsService(dbService);
    customersService = new CustomersService(dbService, auditLogs);
    suppliersService = new SuppliersService(dbService, auditLogs);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedTwoCompanies() {
    const userAId = randomUUID();
    const userBId = randomUUID();
    const companyAId = randomUUID();
    const companyBId = randomUUID();

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values([
        { id: userAId, name: 'A', email: 'part-a@test.local', passwordHash: 'h' },
        { id: userBId, name: 'B', email: 'part-b@test.local', passwordHash: 'h' },
      ]);
    });

    await dbService.runInUserTransaction(
      userAId,
      async (tx) => {
        await tx.insert(schema.companies).values({ id: companyAId, name: 'Co A', slug: 'part-a' });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyAId,
          userId: userAId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyAId, userEmail: 'part-a@test.local' },
    );

    await dbService.runInUserTransaction(
      userBId,
      async (tx) => {
        await tx.insert(schema.companies).values({ id: companyBId, name: 'Co B', slug: 'part-b' });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyBId,
          userId: userBId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyBId, userEmail: 'part-b@test.local' },
    );

    return { userAId, userBId, companyAId, companyBId };
  }

  it('supports CRUD, search, soft-delete preservation, audit logs, and cross-company isolation', async () => {
    const { userAId, userBId, companyAId, companyBId } = await seedTwoCompanies();

    const custA = await customersService.create(companyAId, userAId, {
      name: 'Apex Retail',
      email: 'orders@apex.local',
      phone: '+1 555 0101',
      status: 'ACTIVE',
    });
    const suppA = await suppliersService.create(companyAId, userAId, {
      name: 'Global Packaging',
      email: 'sales@globalpack.local',
      phone: '+1 555 0202',
      status: 'ACTIVE',
    });

    // Search & pagination
    const foundCust = await customersService.list(companyAId, {
      page: 1,
      limit: 10,
      search: 'Apex',
      order: 'asc',
      sortBy: 'name',
    });
    expect(foundCust.data).toHaveLength(1);
    expect(foundCust.data[0]?.id).toBe(custA.id);

    // Company B isolation
    await expect(customersService.getById(companyBId, custA.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    await expect(
      suppliersService.update(companyBId, userBId, suppA.id, { name: 'Hijacked' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });

    // Soft-delete preserves row in DB with deleted_at IS NOT NULL while hiding from API
    await customersService.delete(companyAId, userAId, custA.id);
    await suppliersService.delete(companyAId, userAId, suppA.id);

    await expect(customersService.getById(companyAId, custA.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(suppliersService.getById(companyAId, suppA.id)).rejects.toMatchObject({
      statusCode: 404,
    });

    const rawRows = await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const [c] = await tx.select().from(schema.customers).where(eq(schema.customers.id, custA.id));
      const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, suppA.id));
      const logs = await tx.select().from(schema.auditLogs).where(eq(schema.auditLogs.companyId, companyAId));
      return { c, s, logs };
    });

    expect(rawRows.c?.deletedAt).not.toBeNull();
    expect(rawRows.c?.status).toBe('INACTIVE');
    expect(rawRows.s?.deletedAt).not.toBeNull();
    expect(rawRows.s?.status).toBe('INACTIVE');
    expect(rawRows.logs.map((l) => l.action)).toEqual(
      expect.arrayContaining([
        'customer.created',
        'supplier.created',
        'customer.deleted',
        'supplier.deleted',
      ]),
    );
  });
});
