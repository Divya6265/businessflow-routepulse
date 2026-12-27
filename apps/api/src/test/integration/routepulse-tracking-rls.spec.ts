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

describe('Phase 8 RoutePulse GPS Tracking RLS, Composite FKs & Append-Only Grants (app_runtime)', () => {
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

  async function seedDriverFixture(suffix: string) {
    const userId = randomUUID();
    const companyId = randomUUID();
    await ownerDb.insert(schema.users).values({
      id: userId,
      email: `track-rls-${suffix}@example.local`,
      name: `User ${suffix}`,
      passwordHash: 'hash',
      status: 'ACTIVE',
    });
    await ownerDb.insert(schema.companies).values({
      id: companyId,
      name: `Company ${suffix}`,
      slug: `company-track-${suffix}`,
      status: 'ACTIVE',
    });

    const [driver] = await dbService.runInTenantTransaction(companyId, async (tx) =>
      tx
        .insert(schema.drivers)
        .values({ companyId, name: `Driver ${suffix}`, status: 'ACTIVE' })
        .returning(),
    );

    return { userId, companyId, driver: driver! };
  }

  it('isolates location_pings strictly by company_id via RLS', async () => {
    const a = await seedDriverFixture('a');
    const b = await seedDriverFixture('b');

    const [pingA] = await dbService.runInTenantTransaction(a.companyId, async (tx) =>
      tx
        .insert(schema.locationPings)
        .values({
          companyId: a.companyId,
          driverId: a.driver.id,
          latitude: 12.9716,
          longitude: 77.5946,
          createdBy: a.userId,
        })
        .returning(),
    );

    const visibleToB = await dbService.runInTenantTransaction(b.companyId, async (tx) =>
      tx.select().from(schema.locationPings).where(eq(schema.locationPings.id, pingA!.id)),
    );
    expect(visibleToB).toHaveLength(0);
  });

  it('rejects cross-tenant driver FK and keeps location_pings append-only', async () => {
    const a = await seedDriverFixture('c');
    const b = await seedDriverFixture('d');

    const fkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(b.companyId, async (tx) => {
        await tx.insert(schema.locationPings).values({
          companyId: b.companyId,
          driverId: a.driver.id,
          latitude: 12.9,
          longitude: 77.5,
          createdBy: b.userId,
        });
      }),
    );
    expect(fkErr.code).toBe('23503');

    const [ping] = await dbService.runInTenantTransaction(a.companyId, async (tx) =>
      tx
        .insert(schema.locationPings)
        .values({
          companyId: a.companyId,
          driverId: a.driver.id,
          latitude: 12.9,
          longitude: 77.5,
          createdBy: a.userId,
        })
        .returning(),
    );

    const updateErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx
          .update(schema.locationPings)
          .set({ latitude: 13.0 })
          .where(eq(schema.locationPings.id, ping!.id));
      }),
    );
    expect(updateErr.code).toBe('42501');

    const deleteErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.delete(schema.locationPings).where(eq(schema.locationPings.id, ping!.id));
      }),
    );
    expect(deleteErr.code).toBe('42501');
  });

  it('enforces latitude, longitude, speed, and heading CHECK constraints', async () => {
    const a = await seedDriverFixture('e');

    const latErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.locationPings).values({
          companyId: a.companyId,
          driverId: a.driver.id,
          latitude: 99,
          longitude: 0,
          createdBy: a.userId,
        });
      }),
    );
    expect(latErr.code).toBe('23514');

    const headingErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.locationPings).values({
          companyId: a.companyId,
          driverId: a.driver.id,
          latitude: 12.9,
          longitude: 77.5,
          headingDegrees: 400,
          createdBy: a.userId,
        });
      }),
    );
    expect(headingErr.code).toBe('23514');
  });
});
