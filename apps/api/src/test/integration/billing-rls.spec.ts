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

describe('Phase 9 Billing Plans & Company Subscriptions RLS & Constraints (app_runtime)', () => {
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

  async function seedCompany(suffix: string) {
    const companyId = randomUUID();
    await ownerDb.insert(schema.companies).values({
      id: companyId,
      name: `Billing Co ${suffix}`,
      slug: `billing-co-${suffix}`,
      status: 'ACTIVE',
    });
    return companyId;
  }

  it('allows app_runtime to read global billing_plans catalog but denies writes', async () => {
    const plans = await dbService.runSystemTransaction(async (tx) =>
      tx.select().from(schema.billingPlans),
    );
    expect(plans.length).toBeGreaterThanOrEqual(3);
    expect(plans.map((p) => p.slug)).toEqual(
      expect.arrayContaining(['starter', 'growth', 'enterprise']),
    );

    const writeErr = await capturePgError(() =>
      dbService.runSystemTransaction(async (tx) => {
        await tx.insert(schema.billingPlans).values({
          slug: 'hacker-plan',
          name: 'Hacker',
          monthlyPrice: '0.00',
          yearlyPrice: '0.00',
          maxUsers: 999,
          maxWarehouses: 999,
          maxDrivers: 999,
        });
      }),
    );
    expect(writeErr.code).toBe('42501');
  });

  it('isolates company_subscriptions strictly by company_id via RLS', async () => {
    const companyA = await seedCompany('a');
    const companyB = await seedCompany('b');

    const [starter] = await dbService.runSystemTransaction(async (tx) =>
      tx.select().from(schema.billingPlans).where(eq(schema.billingPlans.slug, 'starter')).limit(1),
    );

    const periodEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    const [subA] = await dbService.runInTenantTransaction(companyA, async (tx) =>
      tx
        .insert(schema.companySubscriptions)
        .values({
          companyId: companyA,
          planId: starter!.id,
          status: 'TRIALING',
          billingCycle: 'MONTHLY',
          currentPeriodEnd: periodEnd,
        })
        .returning(),
    );

    const visibleToB = await dbService.runInTenantTransaction(companyB, async (tx) =>
      tx
        .select()
        .from(schema.companySubscriptions)
        .where(eq(schema.companySubscriptions.id, subA!.id)),
    );
    expect(visibleToB).toHaveLength(0);
  });

  it('enforces status and billing_cycle CHECK constraints on company_subscriptions', async () => {
    const companyA = await seedCompany('chk');
    const [starter] = await dbService.runSystemTransaction(async (tx) =>
      tx.select().from(schema.billingPlans).where(eq(schema.billingPlans.slug, 'starter')).limit(1),
    );
    const periodEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    const statusErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyA, async (tx) => {
        await tx.insert(schema.companySubscriptions).values({
          companyId: companyA,
          planId: starter!.id,
          status: 'UNKNOWN',
          billingCycle: 'MONTHLY',
          currentPeriodEnd: periodEnd,
        });
      }),
    );
    expect(statusErr.code).toBe('23514');

    const cycleErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyA, async (tx) => {
        await tx.insert(schema.companySubscriptions).values({
          companyId: companyA,
          planId: starter!.id,
          status: 'ACTIVE',
          billingCycle: 'WEEKLY',
          currentPeriodEnd: periodEnd,
        });
      }),
    );
    expect(cycleErr.code).toBe('23514');
  });
});
