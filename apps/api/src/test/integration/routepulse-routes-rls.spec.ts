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
  constraint?: string;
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
    constraint?: string;
  };
}

describe('Phase 6 RoutePulse Routes & Stops RLS, Composite FKs, Constraints (app_runtime)', () => {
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
      email: `route-rls-${suffix}@example.local`,
      name: `User ${suffix}`,
      passwordHash: 'hash',
      status: 'ACTIVE',
    });
    await ownerDb.insert(schema.companies).values({
      id: companyId,
      name: `Company ${suffix}`,
      slug: `company-route-${suffix}`,
      status: 'ACTIVE',
    });

    const fixtures = await dbService.runInTenantTransaction(companyId, async (tx) => {
      const [driver] = await tx
        .insert(schema.drivers)
        .values({ companyId, name: `Driver ${suffix}`, status: 'ACTIVE' })
        .returning();
      const [vehicle] = await tx
        .insert(schema.vehicles)
        .values({
          companyId,
          registrationNumber: `REG-${suffix}`,
          vehicleType: 'VAN',
          status: 'ACTIVE',
        })
        .returning();
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId, name: `WH ${suffix}`, code: `WH-${suffix}` })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({ companyId, name: `Customer ${suffix}` })
        .returning();
      const [so] = await tx
        .insert(schema.salesOrders)
        .values({
          companyId,
          customerId: customer!.id,
          warehouseId: warehouse!.id,
          orderNumber: `SO-${suffix}`,
          orderDate: '2026-12-27',
          status: 'CONFIRMED',
          subtotal: '10.00',
          totalAmount: '10.00',
          createdBy: userId,
        })
        .returning();
      const [delivery] = await tx
        .insert(schema.deliveries)
        .values({
          companyId,
          salesOrderId: so!.id,
          deliveryNumber: `DLV-${suffix}`,
          deliveryDate: '2026-12-27',
          status: 'PENDING',
          deliveryAddressSnapshot: '123 Main St',
          createdBy: userId,
        })
        .returning();
      return { driver: driver!, vehicle: vehicle!, delivery: delivery! };
    });

    return { userId, companyId, ...fixtures };
  }

  it('isolates routes and route_stops strictly by company_id via RLS', async () => {
    const a = await seedCompanyAndUser('a');
    const b = await seedCompanyAndUser('b');

    const routeA = await dbService.runInTenantTransaction(a.companyId, async (tx) => {
      const [route] = await tx
        .insert(schema.routes)
        .values({
          companyId: a.companyId,
          routeNumber: 'RTE-A-001',
          name: 'Alpha Route',
          routeDate: '2026-12-28',
          status: 'DRAFT',
          driverId: a.driver.id,
          vehicleId: a.vehicle.id,
          createdBy: a.userId,
        })
        .returning();
      await tx.insert(schema.routeStops).values({
        companyId: a.companyId,
        routeId: route!.id,
        deliveryId: a.delivery.id,
        stopSequence: 1,
      });
      return route!;
    });

    const visibleToB = await dbService.runInTenantTransaction(b.companyId, async (tx) => {
      const routeRows = await tx
        .select()
        .from(schema.routes)
        .where(eq(schema.routes.id, routeA.id));
      const stopRows = await tx
        .select()
        .from(schema.routeStops)
        .where(eq(schema.routeStops.routeId, routeA.id));
      return { routeRows, stopRows };
    });

    expect(visibleToB.routeRows).toHaveLength(0);
    expect(visibleToB.stopRows).toHaveLength(0);
  });

  it('rejects cross-tenant composite foreign keys on routes and route_stops', async () => {
    const a = await seedCompanyAndUser('c');
    const b = await seedCompanyAndUser('d');

    const fkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(b.companyId, async (tx) => {
        await tx.insert(schema.routes).values({
          companyId: b.companyId,
          routeNumber: 'RTE-CROSS-1',
          name: 'Cross Driver',
          routeDate: '2026-12-28',
          status: 'DRAFT',
          driverId: a.driver.id,
          createdBy: b.userId,
        });
      }),
    );
    expect(fkErr.code).toBe('23503');
  });

  it('enforces CHECK constraints and partial unique IN_PROGRESS driver/vehicle indexes', async () => {
    const a = await seedCompanyAndUser('e');

    const statusErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.routes).values({
          companyId: a.companyId,
          routeNumber: 'RTE-BAD-STATUS',
          name: 'Bad Status',
          routeDate: '2026-12-28',
          status: 'INVALID_STATUS',
          createdBy: a.userId,
        });
      }),
    );
    expect(statusErr.code).toBe('23514');

    const seqErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        const [route] = await tx
          .insert(schema.routes)
          .values({
            companyId: a.companyId,
            routeNumber: 'RTE-SEQ-1',
            name: 'Seq Test',
            routeDate: '2026-12-28',
            status: 'DRAFT',
            createdBy: a.userId,
          })
          .returning();
        await tx.insert(schema.routeStops).values({
          companyId: a.companyId,
          routeId: route!.id,
          deliveryId: a.delivery.id,
          stopSequence: 0,
        });
      }),
    );
    expect(seqErr.code).toBe('23514');

    await dbService.runInTenantTransaction(a.companyId, async (tx) => {
      await tx.insert(schema.routes).values({
        companyId: a.companyId,
        routeNumber: 'RTE-ACT-1',
        name: 'Active 1',
        routeDate: '2026-12-28',
        status: 'IN_PROGRESS',
        driverId: a.driver.id,
        vehicleId: a.vehicle.id,
        createdBy: a.userId,
      });
    });

    const dupDriverErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.routes).values({
          companyId: a.companyId,
          routeNumber: 'RTE-ACT-2',
          name: 'Active 2',
          routeDate: '2026-12-28',
          status: 'IN_PROGRESS',
          driverId: a.driver.id,
          createdBy: a.userId,
        });
      }),
    );
    expect(dupDriverErr.code).toBe('23505');
  });
});
