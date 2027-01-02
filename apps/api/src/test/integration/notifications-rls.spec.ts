import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import {
  createTestRuntimeDatabaseService,
  getTestMigrationUrl,
  resetTestDb,
} from '../helpers/test-db';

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

describe('Notifications RLS & Constraints (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 1 });
    pool = runtime.pool;
    dbService = runtime.dbService;
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 1 });
    ownerDb = drizzle(ownerPool);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
    await ownerPool.end();
  });

  async function seedCompanyAndUser(suffix: string) {
    const userId = randomUUID();
    const companyId = randomUUID();
    await ownerDb.insert(schema.users).values({
      id: userId,
      email: `notif-rls-${suffix}@example.local`,
      name: `User ${suffix}`,
      passwordHash: 'hash',
      status: 'ACTIVE',
    });
    await ownerDb.insert(schema.companies).values({
      id: companyId,
      name: `Notif Co ${suffix}`,
      slug: `notif-co-${suffix}`,
      status: 'ACTIVE',
    });
    return { userId, companyId };
  }

  it('isolates notifications strictly by company_id via RLS', async () => {
    const a = await seedCompanyAndUser('a');
    const b = await seedCompanyAndUser('b');

    const [created] = await dbService.runInTenantTransaction(a.companyId, async (tx) =>
      tx
        .insert(schema.notifications)
        .values({
          companyId: a.companyId,
          userId: a.userId,
          title: 'Company A notice',
          message: 'Secret notice for A',
          type: 'INFO',
        })
        .returning(),
    );

    const visibleToB = await dbService.runInTenantTransaction(b.companyId, async (tx) =>
      tx
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.id, created!.id)),
    );
    expect(visibleToB).toHaveLength(0);
  });

  it('enforces type CHECK constraint on notifications', async () => {
    const a = await seedCompanyAndUser('chk');

    const err = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.notifications).values({
          companyId: a.companyId,
          userId: a.userId,
          title: 'Invalid type',
          message: 'Should fail',
          type: 'UNKNOWN',
        });
      }),
    );
    expect(err.code).toBe('23514');
  });
});
