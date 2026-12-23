import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { MAX_POD_FILE_BYTES } from '@workspace/shared';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLogs,
  companies,
  companyMemberships,
  deliveries,
  files,
  membershipRoles,
  outboxEvents,
  processedEvents,
  proofOfDelivery,
  roles,
  stockMovements,
  users,
} from '../../infrastructure/database/schema';
import {
  OutboxWorker,
  type DomainEventJobPayload,
} from '../../infrastructure/outbox/outbox.worker';
import {
  SALES_FULFILLMENT_CONSUMER,
  SalesFulfillmentService,
} from '../../modules/businessflow/orders/sales-fulfillment.service';
import { createTestApp } from '../helpers/create-test-app';
import { getTestMigrationUrl, resetTestDb } from '../helpers/test-db';

interface SeededContext {
  companyId: string;
  userId: string;
  headers: {
    Authorization: string;
    'X-Company-Id': string;
  };
}

interface SalesFixture {
  warehouseId: string;
  variantId: string;
  customerId: string;
  salesOrderId: string;
  salesOrderItemId: string;
}

describe('RoutePulse Delivery Lifecycle, Allocation, Idempotency & Outbox Sync (Supertest)', () => {
  let app: INestApplication;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;
  let outboxWorker: OutboxWorker;
  let salesFulfillmentService: SalesFulfillmentService;

  beforeAll(async () => {
    app = await createTestApp();
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 2 });
    ownerDb = drizzle(ownerPool);
    outboxWorker = app.get(OutboxWorker);
    salesFulfillmentService = app.get(SalesFulfillmentService);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await app.close();
    await ownerPool.end();
  });

  async function seedOwnerContext(slugPrefix = 'rp-int'): Promise<SeededContext> {
    const [company] = await ownerDb
      .insert(companies)
      .values({
        name: `RoutePulse Co ${slugPrefix}`,
        slug: `${slugPrefix}-${randomUUID().slice(0, 8)}`,
        status: 'ACTIVE',
      })
      .returning({ id: companies.id });
    const companyId = company!.id;

    const email = `owner-${randomUUID().slice(0, 8)}@routepulse.local`;
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);
    const [user] = await ownerDb
      .insert(users)
      .values({
        email,
        passwordHash,
        name: 'RoutePulse Owner',
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      })
      .returning({ id: users.id });

    const [membership] = await ownerDb
      .insert(companyMemberships)
      .values({ companyId, userId: user!.id, status: 'ACTIVE' })
      .returning({ id: companyMemberships.id });

    const [role] = await ownerDb
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.slug, 'owner'), isNull(roles.companyId), eq(roles.isSystem, true)))
      .limit(1);

    if (!role) {
      throw new Error('System role owner not found');
    }

    await ownerDb.insert(membershipRoles).values({
      companyId,
      membershipId: membership!.id,
      roleId: role.id,
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return {
      companyId,
      userId: user!.id,
      headers: {
        Authorization: `Bearer ${loginRes.body.data.accessToken as string}`,
        'X-Company-Id': companyId,
      },
    };
  }

  async function seedConfirmedOrder(
    headers: SeededContext['headers'],
    options: { openingStock: number; orderQty: number; suffix?: string },
  ): Promise<SalesFixture> {
    const suffix = options.suffix ?? randomUUID().slice(0, 6).toUpperCase();

    const whRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(headers)
      .send({ name: `Main WH ${suffix}`, code: `WH-${suffix}` })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: `Thermal Scanner ${suffix}`,
        hasVariants: false,
        sku: `SCN-${suffix}`,
        sellingPrice: '150.00',
        costPrice: '90.00',
      })
      .expect(201);
    const variantId = prodRes.body.data.variants[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/adjustments')
      .set(headers)
      .send({
        warehouseId,
        productVariantId: variantId,
        quantityChange: options.openingStock,
        reason: 'Opening stock for RoutePulse integration test',
      })
      .expect(201);

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(headers)
      .send({
        name: `Buyer ${suffix}`,
        phone: '+1-555-0101',
        shippingAddress: '42 Harbor Way, Suite 100',
      })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const soRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-22',
        items: [{ productVariantId: variantId, quantity: options.orderQty, unitPrice: '150.00' }],
      })
      .expect(201);
    const salesOrderId = soRes.body.data.id as string;
    const salesOrderItemId = soRes.body.data.items[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${salesOrderId}/confirm`)
      .set(headers)
      .expect(200);

    return { warehouseId, variantId, customerId, salesOrderId, salesOrderItemId };
  }

  async function seedDriverAndVehicle(headers: SeededContext['headers'], suffix?: string) {
    const tag = suffix ?? randomUUID().slice(0, 6).toUpperCase();
    const driverRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/drivers')
      .set(headers)
      .send({
        name: `Driver ${tag}`,
        phone: '+1-555-0202',
        licenseNumber: `LIC-${tag}`,
      })
      .expect(201);

    const vehicleRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/vehicles')
      .set(headers)
      .send({
        registrationNumber: `TRK-${tag}`,
        vehicleType: 'VAN',
        capacity: '1500kg',
      })
      .expect(201);

    return {
      driverId: driverRes.body.data.id as string,
      vehicleId: vehicleRes.body.data.id as string,
    };
  }

  async function getInventoryBalance(
    headers: SeededContext['headers'],
    warehouseId: string,
    variantId: string,
  ): Promise<{ quantityOnHand: number; quantityReserved: number; quantityAvailable: number }> {
    const res = await request(app.getHttpServer())
      .get(
        `/api/v1/businessflow/inventory?warehouseId=${warehouseId}&productVariantId=${variantId}`,
      )
      .set(headers)
      .expect(200);
    return res.body.data[0] as {
      quantityOnHand: number;
      quantityReserved: number;
      quantityAvailable: number;
    };
  }

  async function getOutboxEventPayload(
    companyId: string,
    deliveryId: string,
    eventType: string,
  ): Promise<DomainEventJobPayload> {
    const [row] = await ownerDb
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.companyId, companyId),
          eq(outboxEvents.aggregateId, deliveryId),
          eq(outboxEvents.eventType, eventType),
        ),
      )
      .limit(1);

    if (!row) {
      throw new Error(`Outbox event not found: ${eventType} for delivery ${deliveryId}`);
    }

    return {
      outboxEventId: row.id,
      eventType: row.eventType,
      companyId: row.companyId,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      payload: row.payload,
      occurredAt: row.occurredAt.toISOString(),
    };
  }

  it('allows multiple partial deliveries from a CONFIRMED sales order and rejects over-allocation', async () => {
    const ctx = await seedOwnerContext('alloc');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 20, orderQty: 10 });

    const d1Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 4 }],
      })
      .expect(201);
    expect(d1Res.body.data.status).toBe('PENDING');
    expect(d1Res.body.data.totalQuantity).toBe(4);
    expect(d1Res.body.data.deliveryAddressSnapshot).toBe('42 Harbor Way, Suite 100');

    const d2Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-23',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 6 }],
      })
      .expect(201);
    expect(d2Res.body.data.totalQuantity).toBe(6);

    const overAllocRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-24',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 1 }],
      })
      .expect(422);
    expect(overAllocRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('replays Idempotency-Key responses without duplicates and returns 409 on payload mismatch', async () => {
    const ctx = await seedOwnerContext('idem');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 20, orderQty: 10 });
    const idempotencyKey = randomUUID();

    const payload = {
      salesOrderId: fixture.salesOrderId,
      deliveryDate: '2026-12-22',
      items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 3 }],
    };

    const firstRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set({ ...ctx.headers, 'Idempotency-Key': idempotencyKey })
      .send(payload)
      .expect(201);

    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set({ ...ctx.headers, 'Idempotency-Key': idempotencyKey })
      .send(payload)
      .expect(201);

    expect(replayRes.body.data.id).toBe(firstRes.body.data.id);
    expect(replayRes.body.data.deliveryNumber).toBe(firstRes.body.data.deliveryNumber);

    const rows = await ownerDb
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.companyId, ctx.companyId),
          eq(deliveries.salesOrderId, fixture.salesOrderId),
        ),
      );
    expect(rows).toHaveLength(1);

    const mismatchRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set({ ...ctx.headers, 'Idempotency-Key': idempotencyKey })
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 4 }],
      })
      .expect(409);
    expect(mismatchRes.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');
  });

  it('runs assign -> start -> complete lifecycle, deducts reserved stock via SALE movement, and writes proof_of_delivery', async () => {
    const ctx = await seedOwnerContext('life');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 20, orderQty: 10 });
    const fleet = await seedDriverAndVehicle(ctx.headers);

    const beforeBalance = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(beforeBalance.quantityOnHand).toBe(20);
    expect(beforeBalance.quantityReserved).toBe(10);

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 4 }],
      })
      .expect(201);
    const deliveryId = createRes.body.data.id as string;

    const assignRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/assign`)
      .set(ctx.headers)
      .send({ driverId: fleet.driverId, vehicleId: fleet.vehicleId })
      .expect(200);
    expect(assignRes.body.data.status).toBe('ASSIGNED');
    expect(assignRes.body.data.currentDriverId).toBe(fleet.driverId);
    expect(assignRes.body.data.currentVehicleId).toBe(fleet.vehicleId);

    const startRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/start`)
      .set(ctx.headers)
      .expect(200);
    expect(startRes.body.data.status).toBe('IN_TRANSIT');
    expect(startRes.body.data.assignments[0].status).toBe('IN_TRANSIT');

    const afterStartBalance = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(afterStartBalance.quantityOnHand).toBe(16);
    expect(afterStartBalance.quantityReserved).toBe(6);
    expect(afterStartBalance.quantityAvailable).toBe(10);

    const saleMovements = await ownerDb
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.companyId, ctx.companyId),
          eq(stockMovements.referenceType, 'DELIVERY'),
          eq(stockMovements.referenceId, deliveryId),
          eq(stockMovements.movementType, 'SALE'),
        ),
      );
    expect(saleMovements).toHaveLength(1);
    expect(saleMovements[0]!.quantity).toBe(-4);

    // Missing required deliveredAt / receivedBy -> 422
    const invalidCompleteRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/complete`)
      .set(ctx.headers)
      .send({ notes: 'Missing required fields' })
      .expect(422);
    expect(invalidCompleteRes.body.error.code).toBe('VALIDATION_ERROR');

    const deliveredAt = '2026-12-22T15:30:00.000Z';
    const completeRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/complete`)
      .set(ctx.headers)
      .send({
        deliveredAt,
        receivedBy: 'Jordan Receiving',
        notes: 'Left at loading dock B',
      })
      .expect(200);
    expect(completeRes.body.data.status).toBe('DELIVERED');
    expect(completeRes.body.data.proofOfDelivery).toMatchObject({
      deliveryId,
      receivedBy: 'Jordan Receiving',
      notes: 'Left at loading dock B',
    });

    const [podRow] = await ownerDb
      .select()
      .from(proofOfDelivery)
      .where(
        and(
          eq(proofOfDelivery.companyId, ctx.companyId),
          eq(proofOfDelivery.deliveryId, deliveryId),
        ),
      );
    expect(podRow).toBeDefined();
    expect(podRow!.receivedBy).toBe('Jordan Receiving');

    const driverRes = await request(app.getHttpServer())
      .get(`/api/v1/routepulse/drivers/${fleet.driverId}`)
      .set(ctx.headers)
      .expect(200);
    expect(driverRes.body.data.availabilityStatus).toBe('AVAILABLE');
  });

  it('syncs Sales Order status via OutboxWorker and SalesFulfillmentService idempotently', async () => {
    const ctx = await seedOwnerContext('outbox');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 20, orderQty: 10 });
    const fleet = await seedDriverAndVehicle(ctx.headers);

    // 1. Create Delivery 1 (qty 4 of 10)
    const d1Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 4 }],
      })
      .expect(201);
    const d1Id = d1Res.body.data.id as string;

    // SO remains CONFIRMED until outbox dispatch + consumer run
    const soBeforeDispatch = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/sales-orders/${fixture.salesOrderId}`)
      .set(ctx.headers)
      .expect(200);
    expect(soBeforeDispatch.body.data.status).toBe('CONFIRMED');

    const dispatchedCreated = await outboxWorker.dispatchPendingEvents();
    expect(dispatchedCreated).toBeGreaterThanOrEqual(1);

    const d1CreatedEvent = await getOutboxEventPayload(
      ctx.companyId,
      d1Id,
      'routepulse.delivery.created.v1',
    );
    await salesFulfillmentService.applyDeliveryStatusEvent(d1CreatedEvent);

    const soProcessing = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/sales-orders/${fixture.salesOrderId}`)
      .set(ctx.headers)
      .expect(200);
    expect(soProcessing.body.data.status).toBe('PROCESSING');

    // 2. Deliver Delivery 1 (partial)
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/assign`)
      .set(ctx.headers)
      .send({ driverId: fleet.driverId, vehicleId: fleet.vehicleId })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/start`)
      .set(ctx.headers)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/complete`)
      .set(ctx.headers)
      .send({ deliveredAt: '2026-12-22T12:00:00.000Z', receivedBy: 'Buyer Rep 1' })
      .expect(200);

    await outboxWorker.dispatchPendingEvents();
    const d1DeliveredEvent = await getOutboxEventPayload(
      ctx.companyId,
      d1Id,
      'routepulse.delivery.delivered.v1',
    );
    expect(d1DeliveredEvent.payload.allItemsDelivered).toBe(false);
    await salesFulfillmentService.applyDeliveryStatusEvent(d1DeliveredEvent);

    const soPartial = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/sales-orders/${fixture.salesOrderId}`)
      .set(ctx.headers)
      .expect(200);
    expect(soPartial.body.data.status).toBe('PARTIALLY_DELIVERED');

    // 3. Create and deliver Delivery 2 (remaining 6 of 10)
    const d2Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-23',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 6 }],
      })
      .expect(201);
    const d2Id = d2Res.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d2Id}/assign`)
      .set(ctx.headers)
      .send({ driverId: fleet.driverId, vehicleId: fleet.vehicleId })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d2Id}/start`)
      .set(ctx.headers)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d2Id}/complete`)
      .set(ctx.headers)
      .send({ deliveredAt: '2026-12-23T14:00:00.000Z', receivedBy: 'Buyer Rep 2' })
      .expect(200);

    await outboxWorker.dispatchPendingEvents();
    const d2DeliveredEvent = await getOutboxEventPayload(
      ctx.companyId,
      d2Id,
      'routepulse.delivery.delivered.v1',
    );
    expect(d2DeliveredEvent.payload.allItemsDelivered).toBe(true);
    await salesFulfillmentService.applyDeliveryStatusEvent(d2DeliveredEvent);

    const soDelivered = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/sales-orders/${fixture.salesOrderId}`)
      .set(ctx.headers)
      .expect(200);
    expect(soDelivered.body.data.status).toBe('DELIVERED');

    // 4. Re-running the exact same event ID is an idempotent no-op via processed_events
    await salesFulfillmentService.applyDeliveryStatusEvent(d2DeliveredEvent);

    const processedRows = await ownerDb
      .select()
      .from(processedEvents)
      .where(
        and(
          eq(processedEvents.companyId, ctx.companyId),
          eq(processedEvents.eventId, d2DeliveredEvent.outboxEventId),
          eq(processedEvents.consumerName, SALES_FULFILLMENT_CONSUMER),
        ),
      );
    expect(processedRows).toHaveLength(1);

    const syncedAuditRows = await ownerDb
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.companyId, ctx.companyId),
          eq(auditLogs.action, 'sales_order.status_synced'),
          eq(auditLogs.entityId, fixture.salesOrderId),
        ),
      );
    const d2Audits = syncedAuditRows.filter(
      (row) => row.newValues?.outboxEventId === d2DeliveredEvent.outboxEventId,
    );
    expect(d2Audits).toHaveLength(1);
  });

  it('does not auto-restock on failed delivery and records SALE_RETURN only on explicit return', async () => {
    const ctx = await seedOwnerContext('fail-ret');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 10, orderQty: 5 });
    const fleet = await seedDriverAndVehicle(ctx.headers);

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 5 }],
      })
      .expect(201);
    const deliveryId = createRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/assign`)
      .set(ctx.headers)
      .send({ driverId: fleet.driverId, vehicleId: fleet.vehicleId })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/start`)
      .set(ctx.headers)
      .expect(200);

    const afterStart = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(afterStart.quantityOnHand).toBe(5);
    expect(afterStart.quantityReserved).toBe(0);

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/fail`)
      .set(ctx.headers)
      .send({})
      .expect(422);

    const failRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/fail`)
      .set(ctx.headers)
      .send({ failureReason: 'Recipient unavailable at loading bay' })
      .expect(200);
    expect(failRes.body.data.status).toBe('FAILED');
    expect(failRes.body.data.failureReason).toBe('Recipient unavailable at loading bay');

    const afterFail = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(afterFail.quantityOnHand).toBe(5);
    expect(afterFail.quantityReserved).toBe(0);

    const returnMovementsBefore = await ownerDb
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.companyId, ctx.companyId),
          eq(stockMovements.referenceId, deliveryId),
          eq(stockMovements.movementType, 'SALE_RETURN'),
        ),
      );
    expect(returnMovementsBefore).toHaveLength(0);

    const returnRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/return`)
      .set(ctx.headers)
      .send({ warehouseId: fixture.warehouseId, notes: 'Returned unopened to bay 2' })
      .expect(200);
    expect(returnRes.body.data.status).toBe('RETURNED');

    const afterReturn = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(afterReturn.quantityOnHand).toBe(10);
    expect(afterReturn.quantityReserved).toBe(0);

    const returnMovementsAfter = await ownerDb
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.companyId, ctx.companyId),
          eq(stockMovements.referenceType, 'DELIVERY_RETURN'),
          eq(stockMovements.referenceId, deliveryId),
          eq(stockMovements.movementType, 'SALE_RETURN'),
        ),
      );
    expect(returnMovementsAfter).toHaveLength(1);
    expect(returnMovementsAfter[0]!.quantity).toBe(5);
  });

  it('does not double-deduct stock when rescheduling a FAILED delivery to a new driver', async () => {
    const ctx = await seedOwnerContext('resched');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 10, orderQty: 3 });
    const fleet1 = await seedDriverAndVehicle(ctx.headers, 'FLT1');
    const fleet2 = await seedDriverAndVehicle(ctx.headers, 'FLT2');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 3 }],
      })
      .expect(201);
    const deliveryId = createRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/assign`)
      .set(ctx.headers)
      .send({ driverId: fleet1.driverId, vehicleId: fleet1.vehicleId })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/start`)
      .set(ctx.headers)
      .expect(200);

    const afterFirstStart = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(afterFirstStart.quantityOnHand).toBe(7);
    expect(afterFirstStart.quantityReserved).toBe(0);

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/fail`)
      .set(ctx.headers)
      .send({ failureReason: 'Gate locked after hours' })
      .expect(200);

    const reassignRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/assign`)
      .set(ctx.headers)
      .send({ driverId: fleet2.driverId, vehicleId: fleet2.vehicleId })
      .expect(200);
    expect(reassignRes.body.data.status).toBe('ASSIGNED');
    expect(reassignRes.body.data.failureReason).toBeNull();
    expect(reassignRes.body.data.currentDriverId).toBe(fleet2.driverId);

    const restartRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/start`)
      .set(ctx.headers)
      .expect(200);
    expect(restartRes.body.data.status).toBe('IN_TRANSIT');

    const afterSecondStart = await getInventoryBalance(
      ctx.headers,
      fixture.warehouseId,
      fixture.variantId,
    );
    expect(afterSecondStart.quantityOnHand).toBe(7);
    expect(afterSecondStart.quantityReserved).toBe(0);

    const saleMovements = await ownerDb
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.companyId, ctx.companyId),
          eq(stockMovements.referenceType, 'DELIVERY'),
          eq(stockMovements.referenceId, deliveryId),
          eq(stockMovements.movementType, 'SALE'),
        ),
      );
    expect(saleMovements).toHaveLength(1);

    const completeRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/complete`)
      .set(ctx.headers)
      .send({
        deliveredAt: '2026-12-23T09:15:00.000Z',
        receivedBy: 'Warehouse Foreman',
      })
      .expect(200);
    expect(completeRes.body.data.status).toBe('DELIVERED');
  });

  it('returns tenant-scoped presigned upload URL and rejects disallowed MIME types and oversized files', async () => {
    const ctx = await seedOwnerContext('pod');
    const fixture = await seedConfirmedOrder(ctx.headers, { openingStock: 10, orderQty: 2 });

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ctx.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 2 }],
      })
      .expect(201);
    const deliveryId = createRes.body.data.id as string;

    const presignRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/attachments/presign`)
      .set(ctx.headers)
      .send({
        fileName: 'signed-receipt.png',
        mimeType: 'image/png',
        fileSize: 2048,
        attachmentType: 'PHOTO',
      })
      .expect(201);

    const fileId = presignRes.body.data.fileId as string;
    const expectedKey = `companies/${ctx.companyId}/deliveries/${deliveryId}/proof/${fileId}`;
    expect(presignRes.body.data.objectKey).toBe(expectedKey);
    expect(presignRes.body.data.uploadUrl).toContain(expectedKey);
    expect(presignRes.body.data.mimeType).toBe('image/png');

    const [fileRow] = await ownerDb
      .select()
      .from(files)
      .where(and(eq(files.companyId, ctx.companyId), eq(files.id, fileId)));
    expect(fileRow).toBeDefined();
    expect(fileRow!.storageKey).toBe(expectedKey);

    const attachRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/proof-of-delivery`)
      .set(ctx.headers)
      .send({ fileId, attachmentType: 'PHOTO' })
      .expect(200);
    expect(attachRes.body.data.fileId).toBe(fileId);
    expect(attachRes.body.data.attachmentType).toBe('PHOTO');
    expect(attachRes.body.data.downloadUrl).toContain(expectedKey);

    const badMimeRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/attachments/presign`)
      .set(ctx.headers)
      .send({
        fileName: 'evil.html',
        mimeType: 'text/html',
        fileSize: 512,
        attachmentType: 'DOCUMENT',
      })
      .expect(422);
    expect(badMimeRes.body.error.code).toBe('VALIDATION_ERROR');

    const oversizeRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/attachments/presign`)
      .set(ctx.headers)
      .send({
        fileName: 'huge.pdf',
        mimeType: 'application/pdf',
        fileSize: MAX_POD_FILE_BYTES + 1,
        attachmentType: 'DOCUMENT',
      })
      .expect(422);
    expect(oversizeRes.body.error.code).toBe('VALIDATION_ERROR');
  });
});
