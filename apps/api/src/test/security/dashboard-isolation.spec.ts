import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import {
  BusinessFlowDashboardSummarySchema,
  RoutePulseDashboardSummarySchema,
  type SystemRoleSlug,
} from '@workspace/shared';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  companies,
  companyMemberships,
  deliveryAssignments,
  membershipRoles,
  roles,
  users,
} from '../../infrastructure/database/schema';
import { createTestApp } from '../helpers/create-test-app';
import { getTestMigrationUrl, resetTestDb } from '../helpers/test-db';

interface SeededActor {
  userId: string;
  membershipId: string;
  email: string;
  token: string;
  headers: {
    Authorization: string;
    'X-Company-Id': string;
  };
}

interface CompanyBaseFixture {
  warehouseId: string;
  productId: string;
  variantId: string;
  customerId: string;
  supplierId: string;
  salesOrderId: string;
  salesOrderItemId: string;
  draftPurchaseOrderId: string;
  confirmedPurchaseOrderId: string;
}

describe('Dashboard Isolation, KPI Accuracy, RBAC Matrix & OpenAPI (Supertest)', () => {
  let app: INestApplication;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;

  beforeAll(async () => {
    app = await createTestApp();
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 2 });
    ownerDb = drizzle(ownerPool);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await app.close();
    await ownerPool.end();
  });

  async function seedCompany(name: string, slugPrefix: string): Promise<string> {
    const [company] = await ownerDb
      .insert(companies)
      .values({
        name,
        slug: `${slugPrefix}-${randomUUID().slice(0, 8)}`,
        status: 'ACTIVE',
      })
      .returning({ id: companies.id });
    return company!.id;
  }

  async function getSystemRoleId(roleSlug: SystemRoleSlug): Promise<string> {
    const [role] = await ownerDb
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.slug, roleSlug), isNull(roles.companyId), eq(roles.isSystem, true)))
      .limit(1);

    if (!role) {
      throw new Error(`System role not found: ${roleSlug}`);
    }
    return role.id;
  }

  async function attachMembership(
    companyId: string,
    userId: string,
    roleSlug: SystemRoleSlug,
  ): Promise<string> {
    const [membership] = await ownerDb
      .insert(companyMemberships)
      .values({
        companyId,
        userId,
        status: 'ACTIVE',
      })
      .returning({ id: companyMemberships.id });

    const roleId = await getSystemRoleId(roleSlug);
    await ownerDb.insert(membershipRoles).values({
      companyId,
      membershipId: membership!.id,
      roleId,
    });

    return membership!.id;
  }

  async function seedActor(
    companyId: string,
    roleSlug: SystemRoleSlug,
    emailPrefix: string,
    name: string,
  ): Promise<SeededActor> {
    const email = `${emailPrefix}-${randomUUID().slice(0, 8)}@dash-sec.local`;
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);

    const [user] = await ownerDb
      .insert(users)
      .values({
        email,
        passwordHash,
        name,
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      })
      .returning({ id: users.id });

    const membershipId = await attachMembership(companyId, user!.id, roleSlug);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    const token = loginRes.body.data.accessToken as string;
    return {
      userId: user!.id,
      membershipId,
      email,
      token,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Company-Id': companyId,
      },
    };
  }

  function authHeaders(token: string, companyId: string) {
    return {
      Authorization: `Bearer ${token}`,
      'X-Company-Id': companyId,
    };
  }

  async function seedBusinessFlowBase(
    headers: SeededActor['headers'],
    options: {
      tag: string;
      costPrice: string;
      sellingPrice: string;
      onHand: number;
      salesOrderQty: number;
      poDraftQty: number;
      poConfirmedQty: number;
    },
  ): Promise<CompanyBaseFixture> {
    const whRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(headers)
      .send({ name: `WH ${options.tag}`, code: `WH-${options.tag}` })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: `Product ${options.tag}`,
        hasVariants: true,
        variants: [
          {
            name: `Standard ${options.tag}`,
            sku: `SKU-${options.tag}`,
            costPrice: options.costPrice,
            sellingPrice: options.sellingPrice,
            isDefault: true,
          },
        ],
      })
      .expect(201);
    const productId = prodRes.body.data.id as string;
    const variantId = prodRes.body.data.variants[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/adjustments')
      .set(headers)
      .send({
        warehouseId,
        productVariantId: variantId,
        quantityChange: options.onHand,
        reason: `Opening stock ${options.tag}`,
      })
      .expect(201);

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(headers)
      .send({ name: `Customer ${options.tag}`, shippingAddress: `100 ${options.tag} St` })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const suppRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/suppliers')
      .set(headers)
      .send({ name: `Supplier ${options.tag}` })
      .expect(201);
    const supplierId = suppRes.body.data.id as string;

    const soRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-25',
        items: [
          {
            productVariantId: variantId,
            quantity: options.salesOrderQty,
            unitPrice: options.sellingPrice,
          },
        ],
      })
      .expect(201);
    const salesOrderId = soRes.body.data.id as string;
    const salesOrderItemId = soRes.body.data.items[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${salesOrderId}/confirm`)
      .set(headers)
      .expect(200);

    const poDraftRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(headers)
      .send({
        supplierId,
        defaultWarehouseId: warehouseId,
        orderDate: '2026-12-25',
        items: [
          {
            productVariantId: variantId,
            quantity: options.poDraftQty,
            unitCost: options.costPrice,
          },
        ],
      })
      .expect(201);
    const draftPurchaseOrderId = poDraftRes.body.data.id as string;

    const poConfirmedRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(headers)
      .send({
        supplierId,
        defaultWarehouseId: warehouseId,
        orderDate: '2026-12-25',
        items: [
          {
            productVariantId: variantId,
            quantity: options.poConfirmedQty,
            unitCost: options.costPrice,
          },
        ],
      })
      .expect(201);
    const confirmedPurchaseOrderId = poConfirmedRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${confirmedPurchaseOrderId}/confirm`)
      .set(headers)
      .expect(200);

    return {
      warehouseId,
      productId,
      variantId,
      customerId,
      supplierId,
      salesOrderId,
      salesOrderItemId,
      draftPurchaseOrderId,
      confirmedPurchaseOrderId,
    };
  }

  async function createDriver(
    headers: SeededActor['headers'],
    name: string,
    licenseNumber: string,
  ): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/drivers')
      .set(headers)
      .send({ name, licenseNumber })
      .expect(201);
    return res.body.data.id as string;
  }

  async function createVehicle(
    headers: SeededActor['headers'],
    registrationNumber: string,
    vehicleType = 'VAN',
  ): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/vehicles')
      .set(headers)
      .send({ registrationNumber, vehicleType })
      .expect(201);
    return res.body.data.id as string;
  }

  async function createDelivery(
    headers: SeededActor['headers'],
    salesOrderId: string,
    salesOrderItemId: string,
    quantity: number,
  ): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(headers)
      .send({
        salesOrderId,
        deliveryDate: '2026-12-25',
        items: [{ salesOrderItemId, quantity }],
      })
      .expect(201);
    return res.body.data.id as string;
  }

  it('isolates BusinessFlow and RoutePulse KPIs between Company A and Company B with exact decimals and threshold boundaries', async () => {
    const companyAId = await seedCompany('Alpha Trade Co', 'alpha-trade');
    const companyBId = await seedCompany('Beacon Decoy Co', 'beacon-decoy');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-a', 'Owner A');
    const ownerB = await seedActor(companyBId, 'owner', 'owner-b', 'Owner B');

    const baseA = await seedBusinessFlowBase(ownerA.headers, {
      tag: 'A1',
      costPrice: '12.35',
      sellingPrice: '25.00',
      onHand: 10,
      salesOrderQty: 4,
      poDraftQty: 2,
      poConfirmedQty: 3,
    });

    const baseB = await seedBusinessFlowBase(ownerB.headers, {
      tag: 'B1',
      costPrice: '99.99',
      sellingPrice: '150.00',
      onHand: 500,
      salesOrderQty: 10,
      poDraftQty: 20,
      poConfirmedQty: 30,
    });

    // Verify Company B BusinessFlow totals before dispatching Company B deliveries
    const bfBRes = await request(app.getHttpServer())
      .get('/api/v1/businessflow/dashboard')
      .set(ownerB.headers)
      .expect(200);
    const bfB = BusinessFlowDashboardSummarySchema.parse(bfBRes.body.data);
    expect(bfB.totalOnHandUnits).toBe(500);
    expect(bfB.totalReservedUnits).toBe(10);
    expect(bfB.inventoryValue).toBe('49995.00');
    expect(bfB.confirmedSalesValue).toBe('1500.00');

    // Seed full Company B RoutePulse decoy fleet & deliveries BEFORE checking Company A dashboards
    const driverB1 = await createDriver(ownerB.headers, 'Decoy Driver One', 'DL-B1');
    const driverB2 = await createDriver(ownerB.headers, 'Decoy Driver Two', 'DL-B2');
    const vehicleB1 = await createVehicle(ownerB.headers, 'DEC-VAN-1');
    const vehicleB2 = await createVehicle(ownerB.headers, 'DEC-VAN-2');

    const dBDelivered = await createDelivery(
      ownerB.headers,
      baseB.salesOrderId,
      baseB.salesOrderItemId,
      2,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dBDelivered}/assign`)
      .set(ownerB.headers)
      .send({ driverId: driverB1, vehicleId: vehicleB1 })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dBDelivered}/start`)
      .set(ownerB.headers)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dBDelivered}/complete`)
      .set(ownerB.headers)
      .send({ deliveredAt: '2026-12-25T12:00:00.000Z', receivedBy: 'Decoy Receiver' })
      .expect(200);

    const dBAssigned = await createDelivery(
      ownerB.headers,
      baseB.salesOrderId,
      baseB.salesOrderItemId,
      2,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dBAssigned}/assign`)
      .set(ownerB.headers)
      .send({ driverId: driverB2, vehicleId: vehicleB2 })
      .expect(200);

    // Check Company A BusinessFlow KPIs BEFORE dispatching Company A deliveries
    // (dispatch deducts reserved stock synchronously).
    const bfAThreshold5Res = await request(app.getHttpServer())
      .get('/api/v1/businessflow/dashboard?lowStockThreshold=5')
      .set(ownerA.headers)
      .expect(200);
    const bfA5 = BusinessFlowDashboardSummarySchema.parse(bfAThreshold5Res.body.data);

    expect(bfA5.totalProducts).toBe(1);
    expect(bfA5.activeProducts).toBe(1);
    expect(bfA5.totalWarehouses).toBe(1);
    expect(bfA5.activeWarehouses).toBe(1);
    expect(bfA5.totalOnHandUnits).toBe(10);
    expect(bfA5.totalReservedUnits).toBe(4);
    expect(bfA5.inventoryValue).toBe('123.50');
    expect(bfA5.confirmedSalesValue).toBe('100.00');
    expect(bfA5.salesByStatus).toEqual({
      DRAFT: 0,
      CONFIRMED: 1,
      PROCESSING: 0,
      PARTIALLY_DELIVERED: 0,
      DELIVERED: 0,
      CANCELLED: 0,
    });
    expect(bfA5.draftPurchasesCount).toBe(1);
    expect(bfA5.pendingPurchasesCount).toBe(1);
    expect(bfA5.purchasesByStatus).toEqual({
      DRAFT: 1,
      CONFIRMED: 1,
      PARTIALLY_RECEIVED: 0,
      RECEIVED: 0,
      CANCELLED: 0,
    });
    expect(bfA5.lowStockThreshold).toBe(5);
    expect(bfA5.lowStockCount).toBe(0);
    expect(bfA5.lowStockItems).toHaveLength(0);
    expect(bfA5.recentSalesOrders.every((o) => o.customerId === baseA.customerId)).toBe(true);
    expect(JSON.stringify(bfA5)).not.toContain('Customer B1');
    expect(JSON.stringify(bfA5)).not.toContain('SKU-B1');

    // Threshold 6 includes the variant whose available stock is 10 - 4 = 6
    const bfAThreshold6Res = await request(app.getHttpServer())
      .get('/api/v1/businessflow/dashboard?lowStockThreshold=6')
      .set(ownerA.headers)
      .expect(200);
    const bfA6 = BusinessFlowDashboardSummarySchema.parse(bfAThreshold6Res.body.data);
    expect(bfA6.lowStockThreshold).toBe(6);
    expect(bfA6.lowStockCount).toBe(1);
    expect(bfA6.lowStockItems).toHaveLength(1);
    expect(bfA6.lowStockItems[0]).toMatchObject({
      productId: baseA.productId,
      productVariantId: baseA.variantId,
      sku: 'SKU-A1',
      quantityOnHand: 10,
      quantityReserved: 4,
      quantityAvailable: 6,
    });

    // Seed Company A RoutePulse: 1 active driver, 1 active vehicle, 1 DELIVERED, 1 FAILED, 1 PENDING
    const driverA1 = await createDriver(ownerA.headers, 'Alpha Driver One', 'DL-A1');
    const vehicleA1 = await createVehicle(ownerA.headers, 'ALP-VAN-1');

    const dADelivered = await createDelivery(
      ownerA.headers,
      baseA.salesOrderId,
      baseA.salesOrderItemId,
      1,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dADelivered}/assign`)
      .set(ownerA.headers)
      .send({ driverId: driverA1, vehicleId: vehicleA1 })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dADelivered}/start`)
      .set(ownerA.headers)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dADelivered}/complete`)
      .set(ownerA.headers)
      .send({ deliveredAt: '2026-12-25T13:00:00.000Z', receivedBy: 'Alpha Receiver' })
      .expect(200);

    const dAFailed = await createDelivery(
      ownerA.headers,
      baseA.salesOrderId,
      baseA.salesOrderItemId,
      1,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dAFailed}/assign`)
      .set(ownerA.headers)
      .send({ driverId: driverA1, vehicleId: vehicleA1 })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dAFailed}/start`)
      .set(ownerA.headers)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${dAFailed}/fail`)
      .set(ownerA.headers)
      .send({ failureReason: 'Recipient unavailable' })
      .expect(200);

    const dAPending = await createDelivery(
      ownerA.headers,
      baseA.salesOrderId,
      baseA.salesOrderItemId,
      1,
    );

    const rpARes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(ownerA.headers)
      .expect(200);
    const rpA = RoutePulseDashboardSummarySchema.parse(rpARes.body.data);

    expect(rpA.totalDeliveries).toBe(3);
    expect(rpA.deliveriesByStatus).toEqual({
      PENDING: 1,
      ASSIGNED: 0,
      IN_TRANSIT: 0,
      DELIVERED: 1,
      FAILED: 1,
      RETURNED: 0,
      CANCELLED: 0,
    });
    expect(rpA.activeDrivers).toBe(1);
    expect(rpA.availableDrivers).toBe(1);
    expect(rpA.onDeliveryDrivers).toBe(0);
    expect(rpA.activeVehicles).toBe(1);
    expect(rpA.vehiclesInTransit).toBe(0);
    expect(rpA.completionRatePercent).toBe(50);
    expect(rpA.actionNeededDeliveries.map((d) => d.id)).toEqual([dAFailed, dAPending]);
    expect(new Set(rpA.recentDeliveries.map((d) => d.id))).toEqual(
      new Set([dADelivered, dAFailed, dAPending]),
    );
    expect(JSON.stringify(rpA)).not.toContain('Customer B1');
    expect(JSON.stringify(rpA)).not.toContain('Decoy Driver');
    expect(JSON.stringify(rpA)).not.toContain('DEC-VAN');

    // Confirm Company B RoutePulse dashboard excludes Company A completely
    const rpBRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(ownerB.headers)
      .expect(200);
    const rpB = RoutePulseDashboardSummarySchema.parse(rpBRes.body.data);
    expect(rpB.totalDeliveries).toBe(2);
    expect(rpB.activeDrivers).toBe(2);
    expect(rpB.activeVehicles).toBe(2);
    expect(rpB.completionRatePercent).toBe(100);
    expect(JSON.stringify(rpB)).not.toContain('Customer A1');
    expect(JSON.stringify(rpB)).not.toContain('Alpha Driver');
    expect(JSON.stringify(rpB)).not.toContain('ALP-VAN');
  });

  it('returns null completionRatePercent for a fresh Company C with only PENDING deliveries', async () => {
    const companyCId = await seedCompany('Fresh Co C', 'fresh-c');
    const ownerC = await seedActor(companyCId, 'owner', 'owner-c', 'Owner C');

    const baseC = await seedBusinessFlowBase(ownerC.headers, {
      tag: 'C1',
      costPrice: '10.00',
      sellingPrice: '20.00',
      onHand: 10,
      salesOrderQty: 2,
      poDraftQty: 1,
      poConfirmedQty: 1,
    });
    const dPending = await createDelivery(
      ownerC.headers,
      baseC.salesOrderId,
      baseC.salesOrderItemId,
      1,
    );

    const rpCRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(ownerC.headers)
      .expect(200);
    const rpC = RoutePulseDashboardSummarySchema.parse(rpCRes.body.data);

    expect(rpC.totalDeliveries).toBe(1);
    expect(rpC.deliveriesByStatus.PENDING).toBe(1);
    expect(rpC.deliveriesByStatus.DELIVERED).toBe(0);
    expect(rpC.deliveriesByStatus.FAILED).toBe(0);
    expect(rpC.deliveriesByStatus.RETURNED).toBe(0);
    expect(rpC.completionRatePercent).toBeNull();
    expect(rpC.activeDrivers).toBe(0);
    expect(rpC.activeVehicles).toBe(0);
    expect(rpC.actionNeededDeliveries.map((d) => d.id)).toEqual([dPending]);
    expect(rpC.recentDeliveries.map((d) => d.id)).toEqual([dPending]);
  });

  it('enforces the RBAC matrix across all 10 system roles and rejects unauthenticated requests with 401', async () => {
    // Unauthenticated -> 401 on both dashboards
    const unauthBf = await request(app.getHttpServer())
      .get('/api/v1/businessflow/dashboard')
      .expect(401);
    expect(unauthBf.body.error.code).toBe('UNAUTHENTICATED');

    const unauthRp = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .expect(401);
    expect(unauthRp.body.error.code).toBe('UNAUTHENTICATED');

    const companyId = await seedCompany('RBAC Matrix Co', 'rbac-matrix');
    const actor = await seedActor(companyId, 'owner', 'matrix-actor', 'Matrix Actor');

    // Swap the single membership's role across all 10 system roles to verify live
    // TenantContextGuard + PermissionsGuard enforcement without exceeding login throttling.
    const matrix: Array<{
      slug: SystemRoleSlug;
      expectedBf: 200 | 403;
      expectedRp: 200 | 403;
    }> = [
      { slug: 'owner', expectedBf: 200, expectedRp: 200 },
      { slug: 'admin', expectedBf: 200, expectedRp: 200 },
      { slug: 'manager', expectedBf: 200, expectedRp: 200 },
      { slug: 'accountant', expectedBf: 200, expectedRp: 200 },
      { slug: 'inventory_manager', expectedBf: 200, expectedRp: 403 },
      { slug: 'delivery_manager', expectedBf: 403, expectedRp: 200 },
      { slug: 'driver', expectedBf: 403, expectedRp: 403 },
      { slug: 'sales_staff', expectedBf: 403, expectedRp: 403 },
      { slug: 'purchase_staff', expectedBf: 403, expectedRp: 403 },
      { slug: 'warehouse_staff', expectedBf: 403, expectedRp: 403 },
    ];

    for (const entry of matrix) {
      const roleId = await getSystemRoleId(entry.slug);
      await ownerDb
        .delete(membershipRoles)
        .where(
          and(
            eq(membershipRoles.companyId, companyId),
            eq(membershipRoles.membershipId, actor.membershipId),
          ),
        );
      await ownerDb.insert(membershipRoles).values({
        companyId,
        membershipId: actor.membershipId,
        roleId,
      });

      const bfRes = await request(app.getHttpServer())
        .get('/api/v1/businessflow/dashboard')
        .set(actor.headers);
      expect(bfRes.status, `${entry.slug} -> BF dashboard`).toBe(entry.expectedBf);
      if (entry.expectedBf === 403) {
        expect(bfRes.body.error.code).toBe('PERMISSION_DENIED');
      } else {
        BusinessFlowDashboardSummarySchema.parse(bfRes.body.data);
      }

      const rpRes = await request(app.getHttpServer())
        .get('/api/v1/routepulse/dashboard')
        .set(actor.headers);
      expect(rpRes.status, `${entry.slug} -> RP dashboard`).toBe(entry.expectedRp);
      if (entry.expectedRp === 403) {
        expect(rpRes.body.error.code).toBe('PERMISSION_DENIED');
      } else {
        RoutePulseDashboardSummarySchema.parse(rpRes.body.data);
      }
    }
  });

  it('enforces per-company roles, ignores spoofed company_id query params, and immediately blocks suspended or revoked memberships', async () => {
    const companyAId = await seedCompany('Multi Owner Co A', 'multi-a');
    const companyBId = await seedCompany('Multi Driver Co B', 'multi-b');

    const multiUser = await seedActor(companyAId, 'owner', 'multi-user', 'Multi User');
    await attachMembership(companyBId, multiUser.userId, 'driver');

    const ownerB = await seedActor(companyBId, 'owner', 'owner-b-multi', 'Owner B');

    await seedBusinessFlowBase(authHeaders(multiUser.token, companyAId), {
      tag: 'MA',
      costPrice: '12.35',
      sellingPrice: '25.00',
      onHand: 10,
      salesOrderQty: 4,
      poDraftQty: 1,
      poConfirmedQty: 1,
    });

    await seedBusinessFlowBase(ownerB.headers, {
      tag: 'MB',
      costPrice: '99.99',
      sellingPrice: '150.00',
      onHand: 500,
      salesOrderQty: 5,
      poDraftQty: 1,
      poConfirmedQty: 1,
    });

    // As Owner in Company A -> 200 on both dashboards
    const bfARes = await request(app.getHttpServer())
      .get('/api/v1/businessflow/dashboard')
      .set(authHeaders(multiUser.token, companyAId))
      .expect(200);
    expect(bfARes.body.data.inventoryValue).toBe('123.50');

    await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(authHeaders(multiUser.token, companyAId))
      .expect(200);

    // As Driver in Company B -> 403 PERMISSION_DENIED on both dashboards
    const bfBDenied = await request(app.getHttpServer())
      .get('/api/v1/businessflow/dashboard')
      .set(authHeaders(multiUser.token, companyBId))
      .expect(403);
    expect(bfBDenied.body.error.code).toBe('PERMISSION_DENIED');

    const rpBDenied = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(authHeaders(multiUser.token, companyBId))
      .expect(403);
    expect(rpBDenied.body.error.code).toBe('PERMISSION_DENIED');

    // Query param ?company_id=<companyBId> cannot leak Company B data when active header is Company A
    const spoofBfRes = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/dashboard?company_id=${companyBId}`)
      .set(authHeaders(multiUser.token, companyAId))
      .expect(200);
    expect(spoofBfRes.body.data.totalOnHandUnits).toBe(10);
    expect(spoofBfRes.body.data.inventoryValue).toBe('123.50');
    expect(JSON.stringify(spoofBfRes.body.data)).not.toContain('SKU-MB');

    const spoofRpRes = await request(app.getHttpServer())
      .get(`/api/v1/routepulse/dashboard?company_id=${companyBId}`)
      .set(authHeaders(multiUser.token, companyAId))
      .expect(200);
    expect(spoofRpRes.body.data.totalDeliveries).toBe(0);

    // Suspend Company A membership -> same still-valid JWT immediately blocked with 403 TENANT_ACCESS_DENIED
    await ownerDb
      .update(companyMemberships)
      .set({ status: 'SUSPENDED' })
      .where(
        and(
          eq(companyMemberships.companyId, companyAId),
          eq(companyMemberships.id, multiUser.membershipId),
        ),
      );

    for (const path of [
      '/api/v1/businessflow/dashboard',
      '/api/v1/routepulse/dashboard',
      '/api/v1/businessflow/products',
      '/api/v1/routepulse/deliveries',
    ]) {
      const suspendedRes = await request(app.getHttpServer())
        .get(path)
        .set(authHeaders(multiUser.token, companyAId))
        .expect(403);
      expect(suspendedRes.body.error.code, `SUSPENDED ${path}`).toBe('TENANT_ACCESS_DENIED');
    }

    // Revoke Company A membership -> same still-valid JWT remains blocked with 403 TENANT_ACCESS_DENIED
    await ownerDb
      .update(companyMemberships)
      .set({ status: 'REVOKED' })
      .where(
        and(
          eq(companyMemberships.companyId, companyAId),
          eq(companyMemberships.id, multiUser.membershipId),
        ),
      );

    for (const path of [
      '/api/v1/businessflow/dashboard',
      '/api/v1/routepulse/dashboard',
      '/api/v1/businessflow/products',
      '/api/v1/routepulse/deliveries',
    ]) {
      const revokedRes = await request(app.getHttpServer())
        .get(path)
        .set(authHeaders(multiUser.token, companyAId))
        .expect(403);
      expect(revokedRes.body.error.code, `REVOKED ${path}`).toBe('TENANT_ACCESS_DENIED');
    }

    // Company B membership remains active as Driver (200 on own deliveries, 403 PERMISSION_DENIED on dashboard)
    await request(app.getHttpServer())
      .get('/api/v1/routepulse/deliveries')
      .set(authHeaders(multiUser.token, companyBId))
      .expect(200);
    const stillDriverRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(authHeaders(multiUser.token, companyBId))
      .expect(403);
    expect(stillDriverRes.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('deduplicates reassigned deliveries in actionNeededDeliveries and recentDeliveries', async () => {
    const companyId = await seedCompany('Reassign Co', 'reassign-co');
    const owner = await seedActor(companyId, 'owner', 'owner-reassign', 'Owner Reassign');

    const base = await seedBusinessFlowBase(owner.headers, {
      tag: 'RS1',
      costPrice: '15.00',
      sellingPrice: '30.00',
      onHand: 10,
      salesOrderQty: 4,
      poDraftQty: 1,
      poConfirmedQty: 1,
    });

    const driver1 = await createDriver(owner.headers, 'Driver One', 'DL-R1');
    const driver2 = await createDriver(owner.headers, 'Driver Two', 'DL-R2');
    const vehicle1 = await createVehicle(owner.headers, 'REASSIGN-1');
    const vehicle2 = await createVehicle(owner.headers, 'REASSIGN-2');

    const deliveryId = await createDelivery(
      owner.headers,
      base.salesOrderId,
      base.salesOrderItemId,
      2,
    );

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/assign`)
      .set(owner.headers)
      .send({ driverId: driver1, vehicleId: vehicle1 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/assign`)
      .set(owner.headers)
      .send({ driverId: driver2, vehicleId: vehicle2 })
      .expect(200);

    const historyRows = await ownerDb
      .select({ id: deliveryAssignments.id })
      .from(deliveryAssignments)
      .where(
        and(
          eq(deliveryAssignments.companyId, companyId),
          eq(deliveryAssignments.deliveryId, deliveryId),
        ),
      );
    expect(historyRows.length).toBeGreaterThanOrEqual(2);

    const rpRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/dashboard')
      .set(owner.headers)
      .expect(200);
    const rp = RoutePulseDashboardSummarySchema.parse(rpRes.body.data);

    expect(rp.totalDeliveries).toBe(1);
    expect(rp.deliveriesByStatus.ASSIGNED).toBe(1);

    const actionMatches = rp.actionNeededDeliveries.filter((item) => item.id === deliveryId);
    expect(actionMatches).toHaveLength(1);
    expect(actionMatches[0]).toMatchObject({
      id: deliveryId,
      status: 'ASSIGNED',
      driverName: 'Driver Two',
      vehicleRegistration: 'REASSIGN-2',
    });

    const recentMatches = rp.recentDeliveries.filter((item) => item.id === deliveryId);
    expect(recentMatches).toHaveLength(1);
    expect(recentMatches[0]).toMatchObject({
      id: deliveryId,
      status: 'ASSIGNED',
      driverName: 'Driver Two',
      vehicleRegistration: 'REASSIGN-2',
    });
  });

  it('exposes BusinessFlow and RoutePulse dashboard endpoints in the generated OpenAPI document', () => {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('BusinessFlow + RoutePulse API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const rawDoc = SwaggerModule.createDocument(app, swaggerConfig);
    const cleanDoc = cleanupOpenApiDoc(rawDoc);

    expect(cleanDoc.paths).toBeDefined();
    expect(cleanDoc.paths['/api/v1/businessflow/dashboard']?.get).toBeDefined();
    expect(cleanDoc.paths['/api/v1/routepulse/dashboard']?.get).toBeDefined();
  });
});
