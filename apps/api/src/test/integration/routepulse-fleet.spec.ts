import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsService } from '../../modules/audit-logs/audit-logs.service';
import { DriversService } from '../../modules/routepulse/fleet/drivers.service';
import { VehiclesService } from '../../modules/routepulse/fleet/vehicles.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('RoutePulse Fleet (Drivers & Vehicles) CRUD, Conflicts, Soft-Deactivation & Isolation', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let driversService: DriversService;
  let vehiclesService: VehiclesService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 5 });
    pool = runtime.pool;
    dbService = runtime.dbService;
    const auditLogs = new AuditLogsService(dbService);
    driversService = new DriversService(dbService, auditLogs);
    vehiclesService = new VehiclesService(dbService, auditLogs);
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
        { id: userAId, name: 'Fleet Admin A', email: 'fleet-a@test.local', passwordHash: 'h' },
        { id: userBId, name: 'Fleet Admin B', email: 'fleet-b@test.local', passwordHash: 'h' },
      ]);
    });

    await dbService.runInUserTransaction(
      userAId,
      async (tx) => {
        await tx.insert(schema.companies).values({ id: companyAId, name: 'Fleet Co A', slug: 'fleet-a' });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyAId,
          userId: userAId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyAId, userEmail: 'fleet-a@test.local' },
    );

    await dbService.runInUserTransaction(
      userBId,
      async (tx) => {
        await tx.insert(schema.companies).values({ id: companyBId, name: 'Fleet Co B', slug: 'fleet-b' });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyBId,
          userId: userBId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyBId, userEmail: 'fleet-b@test.local' },
    );

    return { userAId, userBId, companyAId, companyBId };
  }

  async function seedInTransitAssignment(
    companyId: string,
    userId: string,
    driverId: string,
    vehicleId: string,
  ) {
    return dbService.runInTenantTransaction(companyId, async (tx) => {
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId, name: 'WH Fleet', code: 'WH-FLEET' })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({ companyId, name: 'Fleet Customer', shippingAddress: '100 Main St' })
        .returning();
      const [salesOrder] = await tx
        .insert(schema.salesOrders)
        .values({
          companyId,
          customerId: customer.id,
          warehouseId: warehouse.id,
          orderNumber: 'SO-FLEET-1',
          orderDate: '2026-12-22',
          status: 'PROCESSING',
          subtotal: '10.00',
          totalAmount: '10.00',
          createdBy: userId,
        })
        .returning();
      const [delivery] = await tx
        .insert(schema.deliveries)
        .values({
          companyId,
          salesOrderId: salesOrder.id,
          deliveryNumber: 'DEL-FLEET-1',
          deliveryDate: '2026-12-22',
          status: 'IN_TRANSIT',
          deliveryAddressSnapshot: '100 Main St',
          createdBy: userId,
        })
        .returning();
      const [assignment] = await tx
        .insert(schema.deliveryAssignments)
        .values({
          companyId,
          deliveryId: delivery.id,
          driverId,
          vehicleId,
          status: 'IN_TRANSIT',
          startedAt: new Date(),
          createdBy: userId,
        })
        .returning();
      return { delivery, assignment };
    });
  }

  it('supports Driver CRUD, pagination, search, filters, membership validation, duplicate 409, cross-company reuse, and soft deactivation', async () => {
    const { userAId, userBId, companyAId, companyBId } = await seedTwoCompanies();

    // Linking a user from another company is rejected
    await expect(
      driversService.create(companyAId, userAId, {
        name: 'Bad Link Driver',
        userId: userBId,
        licenseNumber: 'DL-BAD',
        availabilityStatus: 'AVAILABLE',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });

    const driver1 = await driversService.create(companyAId, userAId, {
      name: 'Alice Runner',
      userId: userAId,
      email: 'alice@fleet-a.local',
      phone: '+1 555 0101',
      licenseNumber: ' DL-100 ',
      availabilityStatus: 'AVAILABLE',
    });
    expect(driver1.licenseNumber).toBe('DL-100');
    expect(driver1.userId).toBe(userAId);
    expect(driver1.status).toBe('ACTIVE');

    const driver2 = await driversService.create(companyAId, userAId, {
      name: 'Bob Hauler',
      email: 'bob@fleet-a.local',
      phone: '+1 555 0202',
      licenseNumber: 'DL-200',
      availabilityStatus: 'UNAVAILABLE',
    });

    // Duplicate licenseNumber in same company returns 409
    await expect(
      driversService.create(companyAId, userAId, {
        name: 'Clone Alice',
        licenseNumber: 'DL-100',
        availabilityStatus: 'AVAILABLE',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    // Same licenseNumber allowed in a different company
    const driverB = await driversService.create(companyBId, userBId, {
      name: 'Other Co Driver',
      licenseNumber: 'DL-100',
      availabilityStatus: 'AVAILABLE',
    });
    expect(driverB.licenseNumber).toBe('DL-100');
    expect(driverB.companyId).toBe(companyBId);

    // Search, pagination & availability filtering
    const bySearch = await driversService.list(companyAId, {
      page: 1,
      limit: 10,
      search: 'DL-200',
      order: 'asc',
      sortBy: 'name',
    });
    expect(bySearch.data).toHaveLength(1);
    expect(bySearch.data[0]?.id).toBe(driver2.id);

    const byAvailability = await driversService.list(companyAId, {
      page: 1,
      limit: 1,
      availabilityStatus: 'AVAILABLE',
      order: 'asc',
      sortBy: 'name',
    });
    expect(byAvailability.data).toHaveLength(1);
    expect(byAvailability.data[0]?.id).toBe(driver1.id);
    expect(byAvailability.meta.total).toBe(1);
    expect(byAvailability.meta.totalPages).toBe(1);

    // Update & duplicate conflict on update
    const updated = await driversService.update(companyAId, userAId, driver2.id, {
      phone: '+1 555 9999',
      availabilityStatus: 'AVAILABLE',
    });
    expect(updated.phone).toBe('+1 555 9999');
    expect(updated.availabilityStatus).toBe('AVAILABLE');

    await expect(
      driversService.update(companyAId, userAId, driver2.id, {
        licenseNumber: 'DL-100',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    await expect(
      driversService.update(companyAId, userAId, driver2.id, {
        userId: userBId,
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });

    // Status filter
    await driversService.update(companyAId, userAId, driver2.id, { status: 'INACTIVE' });
    const inactiveOnly = await driversService.list(companyAId, {
      page: 1,
      limit: 10,
      status: 'INACTIVE',
      order: 'asc',
      sortBy: 'name',
    });
    expect(inactiveOnly.data.map((d) => d.id)).toEqual([driver2.id]);

    // Cross-tenant isolation
    await expect(driversService.getById(companyBId, driver1.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    await expect(
      driversService.update(companyBId, userBId, driver1.id, { name: 'Hijacked' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });
    await expect(driversService.remove(companyBId, userBId, driver1.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });

    // Soft deactivation hides from API while preserving row & audit logs
    const removed = await driversService.remove(companyAId, userAId, driver1.id);
    expect(removed).toEqual({ deleted: true });

    await expect(driversService.getById(companyAId, driver1.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });

    const activeListAfter = await driversService.list(companyAId, {
      page: 1,
      limit: 10,
      order: 'asc',
      sortBy: 'name',
    });
    expect(activeListAfter.data.map((d) => d.id)).toEqual([driver2.id]);

    // Partial unique index allows reusing license number after soft deactivation
    const reusedDriver = await driversService.create(companyAId, userAId, {
      name: 'Alice Replacement',
      licenseNumber: 'DL-100',
      availabilityStatus: 'AVAILABLE',
    });
    expect(reusedDriver.licenseNumber).toBe('DL-100');

    const dbState = await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const [row] = await tx.select().from(schema.drivers).where(eq(schema.drivers.id, driver1.id));
      const logs = await tx
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.companyId, companyAId));
      return { row, logs };
    });

    expect(dbState.row?.deletedAt).not.toBeNull();
    expect(dbState.row?.status).toBe('INACTIVE');
    expect(dbState.row?.availabilityStatus).toBe('UNAVAILABLE');
    expect(dbState.logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['driver.created', 'driver.updated', 'driver.deactivated']),
    );
  });

  it('supports Vehicle CRUD, uppercase normalization, duplicate 409, cross-company reuse, search, status filter, and soft deactivation', async () => {
    const { userAId, userBId, companyAId, companyBId } = await seedTwoCompanies();

    const vehicle1 = await vehiclesService.create(companyAId, userAId, {
      registrationNumber: ' abc-123 ',
      vehicleType: 'VAN',
      capacity: '1000 kg',
    });
    expect(vehicle1.registrationNumber).toBe('ABC-123');
    expect(vehicle1.status).toBe('ACTIVE');

    const vehicle2 = await vehiclesService.create(companyAId, userAId, {
      registrationNumber: 'xyz-789',
      vehicleType: 'TRUCK',
      capacity: '3500 kg',
    });
    expect(vehicle2.registrationNumber).toBe('XYZ-789');

    // Case-insensitive duplicate via uppercase normalization returns 409
    await expect(
      vehiclesService.create(companyAId, userAId, {
        registrationNumber: 'aBc-123',
        vehicleType: 'BIKE',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    // Same registrationNumber allowed in a different company
    const vehicleB = await vehiclesService.create(companyBId, userBId, {
      registrationNumber: 'abc-123',
      vehicleType: 'VAN',
    });
    expect(vehicleB.registrationNumber).toBe('ABC-123');
    expect(vehicleB.companyId).toBe(companyBId);

    // Search & pagination
    const bySearch = await vehiclesService.list(companyAId, {
      page: 1,
      limit: 10,
      search: 'TRUCK',
      order: 'asc',
      sortBy: 'registration_number',
    });
    expect(bySearch.data).toHaveLength(1);
    expect(bySearch.data[0]?.id).toBe(vehicle2.id);

    const paginated = await vehiclesService.list(companyAId, {
      page: 1,
      limit: 1,
      order: 'desc',
      sortBy: 'registration_number',
    });
    expect(paginated.data).toHaveLength(1);
    expect(paginated.data[0]?.id).toBe(vehicle2.id);
    expect(paginated.meta.total).toBe(2);
    expect(paginated.meta.totalPages).toBe(2);

    // Update & case-insensitive duplicate conflict on update
    const updated = await vehiclesService.update(companyAId, userAId, vehicle2.id, {
      status: 'MAINTENANCE',
      capacity: '4000 kg',
    });
    expect(updated.status).toBe('MAINTENANCE');
    expect(updated.capacity).toBe('4000 kg');

    await expect(
      vehiclesService.update(companyAId, userAId, vehicle2.id, {
        registrationNumber: 'abc-123',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const maintenanceList = await vehiclesService.list(companyAId, {
      page: 1,
      limit: 10,
      status: 'MAINTENANCE',
      order: 'asc',
      sortBy: 'vehicle_type',
    });
    expect(maintenanceList.data.map((v) => v.id)).toEqual([vehicle2.id]);

    // Cross-tenant isolation
    await expect(vehiclesService.getById(companyBId, vehicle1.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    await expect(
      vehiclesService.update(companyBId, userBId, vehicle1.id, { vehicleType: 'HIJACKED' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'RESOURCE_NOT_FOUND' });
    await expect(vehiclesService.remove(companyBId, userBId, vehicle1.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });

    // Soft deactivation hides from API while preserving row & audit logs
    const removed = await vehiclesService.remove(companyAId, userAId, vehicle1.id);
    expect(removed).toEqual({ deleted: true });

    await expect(vehiclesService.getById(companyAId, vehicle1.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });

    // Partial unique index allows reusing registration number after soft deactivation
    const reusedVehicle = await vehiclesService.create(companyAId, userAId, {
      registrationNumber: 'abc-123',
      vehicleType: 'VAN',
    });
    expect(reusedVehicle.registrationNumber).toBe('ABC-123');

    const dbState = await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const [row] = await tx
        .select()
        .from(schema.vehicles)
        .where(eq(schema.vehicles.id, vehicle1.id));
      const logs = await tx
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.companyId, companyAId));
      return { row, logs };
    });

    expect(dbState.row?.deletedAt).not.toBeNull();
    expect(dbState.row?.status).toBe('INACTIVE');
    expect(dbState.logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['vehicle.created', 'vehicle.updated', 'vehicle.deactivated']),
    );
  });

  it('blocks soft deactivation and INACTIVE updates when driver or vehicle has an IN_TRANSIT assignment', async () => {
    const { userAId, companyAId } = await seedTwoCompanies();

    const driver = await driversService.create(companyAId, userAId, {
      name: 'Active Transit Driver',
      licenseNumber: 'DL-TRANSIT',
      availabilityStatus: 'ON_DELIVERY',
    });
    const vehicle = await vehiclesService.create(companyAId, userAId, {
      registrationNumber: 'TRN-001',
      vehicleType: 'VAN',
    });

    await seedInTransitAssignment(companyAId, userAId, driver.id, vehicle.id);

    await expect(driversService.remove(companyAId, userAId, driver.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICTING_ASSIGNMENT',
    });
    await expect(
      driversService.update(companyAId, userAId, driver.id, { status: 'INACTIVE' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICTING_ASSIGNMENT',
    });

    await expect(vehiclesService.remove(companyAId, userAId, vehicle.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICTING_ASSIGNMENT',
    });
    await expect(
      vehiclesService.update(companyAId, userAId, vehicle.id, { status: 'INACTIVE' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICTING_ASSIGNMENT',
    });
  });
});
