import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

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

describe('Phase 3 RoutePulse & Integration RLS, Composite FKs, Partial Indexes (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 1 });
    pool = runtime.pool;
    dbService = runtime.dbService;
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedCompanyFixture(
    companyId: string,
    userId: string,
    suffix: string,
  ) {
    return dbService.runInTenantTransaction(companyId, async (tx) => {
      const [category] = await tx
        .insert(schema.categories)
        .values({ companyId, name: `Category ${suffix}` })
        .returning();
      const [product] = await tx
        .insert(schema.products)
        .values({
          companyId,
          categoryId: category.id,
          name: `Product ${suffix}`,
          hasVariants: false,
        })
        .returning();
      const [variant] = await tx
        .insert(schema.productVariants)
        .values({
          companyId,
          productId: product.id,
          name: 'Default',
          sku: `SKU-${suffix}`,
          sellingPrice: '50.00',
          costPrice: '20.00',
          isDefault: true,
        })
        .returning();
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId, name: `WH ${suffix}`, code: `WH-${suffix}` })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({ companyId, name: `Customer ${suffix}`, shippingAddress: `${suffix} Main St` })
        .returning();
      const [salesOrder] = await tx
        .insert(schema.salesOrders)
        .values({
          companyId,
          customerId: customer.id,
          warehouseId: warehouse.id,
          orderNumber: `SO-${suffix}-1`,
          orderDate: '2026-12-22',
          status: 'CONFIRMED',
          subtotal: '100.00',
          totalAmount: '100.00',
          createdBy: userId,
        })
        .returning();
      const [salesOrderItem] = await tx
        .insert(schema.salesOrderItems)
        .values({
          companyId,
          salesOrderId: salesOrder.id,
          productVariantId: variant.id,
          productNameSnapshot: `Product ${suffix}`,
          skuSnapshot: `SKU-${suffix}`,
          quantity: 4,
          unitPrice: '25.00',
          totalAmount: '100.00',
        })
        .returning();
      const [file] = await tx
        .insert(schema.files)
        .values({
          companyId,
          uploadedBy: userId,
          bucket: 'routepulse-test',
          storageKey: `companies/${companyId}/deliveries/proof-${suffix}.png`,
          originalName: `proof-${suffix}.png`,
          mimeType: 'image/png',
          fileSize: 2048,
        })
        .returning();
      const [signatureFile] = await tx
        .insert(schema.files)
        .values({
          companyId,
          uploadedBy: userId,
          bucket: 'routepulse-test',
          storageKey: `companies/${companyId}/deliveries/sig-${suffix}.png`,
          originalName: `sig-${suffix}.png`,
          mimeType: 'image/png',
          fileSize: 1024,
        })
        .returning();
      const eventId = randomUUID();
      const [processedEvent] = await tx
        .insert(schema.processedEvents)
        .values({
          companyId,
          eventId,
          consumerName: 'delivery.completed.sync',
        })
        .returning();
      const [driver] = await tx
        .insert(schema.drivers)
        .values({
          companyId,
          userId,
          name: `Driver ${suffix}`,
          email: `driver-${suffix.toLowerCase()}@test.local`,
          licenseNumber: `LIC-${suffix}`,
        })
        .returning();
      const [vehicle] = await tx
        .insert(schema.vehicles)
        .values({
          companyId,
          registrationNumber: `REG-${suffix}`,
          vehicleType: 'VAN',
          capacity: '1000 kg',
        })
        .returning();
      const [delivery] = await tx
        .insert(schema.deliveries)
        .values({
          companyId,
          salesOrderId: salesOrder.id,
          deliveryNumber: `DEL-${suffix}-1`,
          deliveryDate: '2026-12-22',
          status: 'PENDING',
          deliveryAddressSnapshot: `${suffix} Main St`,
          recipientName: `Recipient ${suffix}`,
          createdBy: userId,
        })
        .returning();
      const [deliveryItem] = await tx
        .insert(schema.deliveryItems)
        .values({
          companyId,
          deliveryId: delivery.id,
          salesOrderItemId: salesOrderItem.id,
          productVariantId: variant.id,
          productNameSnapshot: `Product ${suffix}`,
          skuSnapshot: `SKU-${suffix}`,
          quantity: 2,
        })
        .returning();
      const [assignment] = await tx
        .insert(schema.deliveryAssignments)
        .values({
          companyId,
          deliveryId: delivery.id,
          driverId: driver.id,
          vehicleId: vehicle.id,
          status: 'ASSIGNED',
          createdBy: userId,
        })
        .returning();
      const [pod] = await tx
        .insert(schema.proofOfDelivery)
        .values({
          companyId,
          deliveryId: delivery.id,
          receivedBy: `Receiver ${suffix}`,
          recipientSignatureFileId: signatureFile.id,
          deliveredAt: new Date('2026-12-22T12:00:00Z'),
          createdBy: userId,
        })
        .returning();
      const [attachment] = await tx
        .insert(schema.deliveryAttachments)
        .values({
          companyId,
          deliveryId: delivery.id,
          fileId: file.id,
          attachmentType: 'POD_PHOTO',
        })
        .returning();

      return {
        category,
        product,
        variant,
        warehouse,
        customer,
        salesOrder,
        salesOrderItem,
        file,
        signatureFile,
        processedEvent,
        driver,
        vehicle,
        delivery,
        deliveryItem,
        assignment,
        pod,
        attachment,
      };
    });
  }

  async function seedTwoCompaniesWithFixtures() {
    const userAId = randomUUID();
    const userBId = randomUUID();
    const companyAId = randomUUID();
    const companyBId = randomUUID();

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values([
        { id: userAId, name: 'User A', email: 'rp-a@test.local', passwordHash: 'hash-a' },
        { id: userBId, name: 'User B', email: 'rp-b@test.local', passwordHash: 'hash-b' },
      ]);
    });

    await dbService.runInUserTransaction(
      userAId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyAId,
          name: 'Company A',
          slug: 'rp-company-a',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyAId,
          userId: userAId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyAId, userEmail: 'rp-a@test.local' },
    );

    await dbService.runInUserTransaction(
      userBId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyBId,
          name: 'Company B',
          slug: 'rp-company-b',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyBId,
          userId: userBId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyBId, userEmail: 'rp-b@test.local' },
    );

    const fixtureA = await seedCompanyFixture(companyAId, userAId, 'A');
    const fixtureB = await seedCompanyFixture(companyBId, userBId, 'B');

    return { userAId, userBId, companyAId, companyBId, fixtureA, fixtureB };
  }

  it('fails closed when app.current_company_id is missing across all 9 Phase 3 tables', async () => {
    const { userAId, companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    await dbService.runSystemTransaction(async (tx) => {
      expect(await tx.select().from(schema.files)).toHaveLength(0);
      expect(await tx.select().from(schema.processedEvents)).toHaveLength(0);
      expect(await tx.select().from(schema.drivers)).toHaveLength(0);
      expect(await tx.select().from(schema.vehicles)).toHaveLength(0);
      expect(await tx.select().from(schema.deliveries)).toHaveLength(0);
      expect(await tx.select().from(schema.deliveryItems)).toHaveLength(0);
      expect(await tx.select().from(schema.deliveryAssignments)).toHaveLength(0);
      expect(await tx.select().from(schema.proofOfDelivery)).toHaveLength(0);
      expect(await tx.select().from(schema.deliveryAttachments)).toHaveLength(0);
    });

    const rogueFileErr = await capturePgError(() =>
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.files).values({
          companyId: companyAId,
          uploadedBy: userAId,
          bucket: 'routepulse-test',
          storageKey: `companies/${companyAId}/rogue.png`,
          originalName: 'rogue.png',
          mimeType: 'image/png',
          fileSize: 100,
        }),
      ),
    );
    expect(rogueFileErr.code).toBe('42501');
    expect(rogueFileErr.message).toMatch(/row-level security/i);

    const rogueDriverErr = await capturePgError(() =>
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.drivers).values({
          companyId: companyAId,
          name: 'Rogue Driver',
        }),
      ),
    );
    expect(rogueDriverErr.code).toBe('42501');
    expect(rogueDriverErr.message).toMatch(/row-level security/i);

    const rogueDeliveryErr = await capturePgError(() =>
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.deliveries).values({
          companyId: companyAId,
          salesOrderId: fixtureA.salesOrder.id,
          deliveryNumber: 'DEL-ROGUE',
          deliveryDate: '2026-12-22',
          deliveryAddressSnapshot: 'Rogue Address',
        }),
      ),
    );
    expect(rogueDeliveryErr.code).toBe('42501');
    expect(rogueDeliveryErr.message).toMatch(/row-level security/i);

    const rogueEventErr = await capturePgError(() =>
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.processedEvents).values({
          companyId: companyAId,
          eventId: randomUUID(),
          consumerName: 'rogue.consumer',
        }),
      ),
    );
    expect(rogueEventErr.code).toBe('42501');
    expect(rogueEventErr.message).toMatch(/row-level security/i);
  });

  it('isolates Company A and Company B rows for read, insert, and update across sequential pooled transactions', async () => {
    const { userAId, companyAId, companyBId, fixtureA, fixtureB } =
      await seedTwoCompaniesWithFixtures();

    const rowsInA = await dbService.runInTenantTransaction(companyAId, async (tx) => ({
      files: await tx.select().from(schema.files),
      processedEvents: await tx.select().from(schema.processedEvents),
      drivers: await tx.select().from(schema.drivers),
      vehicles: await tx.select().from(schema.vehicles),
      deliveries: await tx.select().from(schema.deliveries),
      deliveryItems: await tx.select().from(schema.deliveryItems),
      deliveryAssignments: await tx.select().from(schema.deliveryAssignments),
      proofOfDelivery: await tx.select().from(schema.proofOfDelivery),
      deliveryAttachments: await tx.select().from(schema.deliveryAttachments),
    }));

    expect(rowsInA.files).toHaveLength(2);
    expect(rowsInA.files.every((f) => f.companyId === companyAId)).toBe(true);
    expect(rowsInA.processedEvents).toHaveLength(1);
    expect(rowsInA.drivers).toHaveLength(1);
    expect(rowsInA.drivers[0]?.id).toBe(fixtureA.driver.id);
    expect(rowsInA.vehicles).toHaveLength(1);
    expect(rowsInA.deliveries).toHaveLength(1);
    expect(rowsInA.deliveryItems).toHaveLength(1);
    expect(rowsInA.deliveryAssignments).toHaveLength(1);
    expect(rowsInA.proofOfDelivery).toHaveLength(1);
    expect(rowsInA.deliveryAttachments).toHaveLength(1);

    // Same max:1 pooled connection immediately reused for Company B: updates against Company A must touch 0 rows
    const updatesFromB = await dbService.runInTenantTransaction(companyBId, async (tx) => ({
      files: await tx
        .update(schema.files)
        .set({ originalName: 'hijacked.png' })
        .where(eq(schema.files.companyId, companyAId))
        .returning(),
      drivers: await tx
        .update(schema.drivers)
        .set({ name: 'Hijacked' })
        .where(eq(schema.drivers.companyId, companyAId))
        .returning(),
      vehicles: await tx
        .update(schema.vehicles)
        .set({ vehicleType: 'HIJACKED' })
        .where(eq(schema.vehicles.companyId, companyAId))
        .returning(),
      deliveries: await tx
        .update(schema.deliveries)
        .set({ status: 'FAILED' })
        .where(eq(schema.deliveries.companyId, companyAId))
        .returning(),
      deliveryItems: await tx
        .update(schema.deliveryItems)
        .set({ quantity: 99 })
        .where(eq(schema.deliveryItems.companyId, companyAId))
        .returning(),
      deliveryAssignments: await tx
        .update(schema.deliveryAssignments)
        .set({ status: 'CANCELLED' })
        .where(eq(schema.deliveryAssignments.companyId, companyAId))
        .returning(),
      proofOfDelivery: await tx
        .update(schema.proofOfDelivery)
        .set({ receivedBy: 'Hijacker' })
        .where(eq(schema.proofOfDelivery.companyId, companyAId))
        .returning(),
      deliveryAttachments: await tx
        .update(schema.deliveryAttachments)
        .set({ attachmentType: 'HIJACKED' })
        .where(eq(schema.deliveryAttachments.companyId, companyAId))
        .returning(),
    }));

    expect(updatesFromB.files).toHaveLength(0);
    expect(updatesFromB.drivers).toHaveLength(0);
    expect(updatesFromB.vehicles).toHaveLength(0);
    expect(updatesFromB.deliveries).toHaveLength(0);
    expect(updatesFromB.deliveryItems).toHaveLength(0);
    expect(updatesFromB.deliveryAssignments).toHaveLength(0);
    expect(updatesFromB.proofOfDelivery).toHaveLength(0);
    expect(updatesFromB.deliveryAttachments).toHaveLength(0);

    // Company A cannot insert rows tagged with Company B's company_id
    const crossInsertAttempts: Array<() => Promise<unknown>> = [
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.files).values({
            companyId: companyBId,
            uploadedBy: userAId,
            bucket: 'routepulse-test',
            storageKey: `companies/${companyBId}/spoof.png`,
            originalName: 'spoof.png',
            mimeType: 'image/png',
            fileSize: 128,
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.processedEvents).values({
            companyId: companyBId,
            eventId: randomUUID(),
            consumerName: 'spoof.consumer',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.drivers).values({
            companyId: companyBId,
            name: 'Spoof Driver',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.vehicles).values({
            companyId: companyBId,
            registrationNumber: 'SPOOF-1',
            vehicleType: 'TRUCK',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.deliveries).values({
            companyId: companyBId,
            salesOrderId: fixtureB.salesOrder.id,
            deliveryNumber: 'DEL-SPOOF',
            deliveryDate: '2026-12-22',
            deliveryAddressSnapshot: 'Spoof St',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.deliveryItems).values({
            companyId: companyBId,
            deliveryId: fixtureB.delivery.id,
            salesOrderItemId: fixtureB.salesOrderItem.id,
            productVariantId: fixtureB.variant.id,
            productNameSnapshot: 'Spoof Item',
            skuSnapshot: 'SPOOF-SKU',
            quantity: 1,
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.deliveryAssignments).values({
            companyId: companyBId,
            deliveryId: fixtureB.delivery.id,
            driverId: fixtureB.driver.id,
            vehicleId: fixtureB.vehicle.id,
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.proofOfDelivery).values({
            companyId: companyBId,
            deliveryId: fixtureB.delivery.id,
            receivedBy: 'Spoofer',
            deliveredAt: new Date(),
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.deliveryAttachments).values({
            companyId: companyBId,
            deliveryId: fixtureB.delivery.id,
            fileId: fixtureB.file.id,
            attachmentType: 'POD_PHOTO',
          }),
        ),
    ];

    for (const attempt of crossInsertAttempts) {
      const err = await capturePgError(attempt);
      expect(err.code).toBe('42501');
      expect(err.message).toMatch(/row-level security/i);
    }

    const rowsInB = await dbService.runInTenantTransaction(companyBId, async (tx) => ({
      deliveries: await tx.select().from(schema.deliveries),
      drivers: await tx.select().from(schema.drivers),
      processedEvents: await tx.select().from(schema.processedEvents),
    }));
    expect(rowsInB.deliveries).toHaveLength(1);
    expect(rowsInB.deliveries[0]?.id).toBe(fixtureB.delivery.id);
    expect(rowsInB.drivers[0]?.id).toBe(fixtureB.driver.id);
    expect(rowsInB.processedEvents[0]?.id).toBe(fixtureB.processedEvent.id);
  });

  it('enforces composite foreign keys against cross-company relationships', async () => {
    const { companyAId, fixtureA, fixtureB } = await seedTwoCompaniesWithFixtures();

    const deliverySoFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveries).values({
          companyId: companyAId,
          salesOrderId: fixtureB.salesOrder.id,
          deliveryNumber: 'DEL-CROSS-SO',
          deliveryDate: '2026-12-22',
          deliveryAddressSnapshot: 'Cross Tenant St',
        }),
      ),
    );
    expect(deliverySoFkErr.code).toBe('23503');
    expect(deliverySoFkErr.constraint).toBe('deliveries_company_so_fk');

    const itemDeliveryFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryItems).values({
          companyId: companyAId,
          deliveryId: fixtureB.delivery.id,
          salesOrderItemId: fixtureA.salesOrderItem.id,
          productVariantId: fixtureA.variant.id,
          productNameSnapshot: 'Item',
          skuSnapshot: 'SKU-A',
          quantity: 1,
        }),
      ),
    );
    expect(itemDeliveryFkErr.code).toBe('23503');
    expect(itemDeliveryFkErr.constraint).toBe('delivery_items_company_delivery_fk');

    const itemSoItemFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryItems).values({
          companyId: companyAId,
          deliveryId: fixtureA.delivery.id,
          salesOrderItemId: fixtureB.salesOrderItem.id,
          productVariantId: fixtureA.variant.id,
          productNameSnapshot: 'Item',
          skuSnapshot: 'SKU-A',
          quantity: 1,
        }),
      ),
    );
    expect(itemSoItemFkErr.code).toBe('23503');
    expect(itemSoItemFkErr.constraint).toBe('delivery_items_company_so_item_fk');

    const itemVariantFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryItems).values({
          companyId: companyAId,
          deliveryId: fixtureA.delivery.id,
          salesOrderItemId: fixtureA.salesOrderItem.id,
          productVariantId: fixtureB.variant.id,
          productNameSnapshot: 'Item',
          skuSnapshot: 'SKU-B',
          quantity: 1,
        }),
      ),
    );
    expect(itemVariantFkErr.code).toBe('23503');
    expect(itemVariantFkErr.constraint).toBe('delivery_items_company_variant_fk');

    const assignDriverFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryAssignments).values({
          companyId: companyAId,
          deliveryId: fixtureA.delivery.id,
          driverId: fixtureB.driver.id,
          vehicleId: fixtureA.vehicle.id,
        }),
      ),
    );
    expect(assignDriverFkErr.code).toBe('23503');
    expect(assignDriverFkErr.constraint).toBe('delivery_assignments_company_driver_fk');

    const assignVehicleFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryAssignments).values({
          companyId: companyAId,
          deliveryId: fixtureA.delivery.id,
          driverId: fixtureA.driver.id,
          vehicleId: fixtureB.vehicle.id,
        }),
      ),
    );
    expect(assignVehicleFkErr.code).toBe('23503');
    expect(assignVehicleFkErr.constraint).toBe('delivery_assignments_company_vehicle_fk');

    const podFileFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, async (tx) => {
        const [secondDelivery] = await tx
          .insert(schema.deliveries)
          .values({
            companyId: companyAId,
            salesOrderId: fixtureA.salesOrder.id,
            deliveryNumber: 'DEL-A-POD-CROSS',
            deliveryDate: '2026-12-22',
            deliveryAddressSnapshot: 'A Main St',
          })
          .returning();
        await tx.insert(schema.proofOfDelivery).values({
          companyId: companyAId,
          deliveryId: secondDelivery.id,
          receivedBy: 'Receiver',
          recipientSignatureFileId: fixtureB.signatureFile.id,
          deliveredAt: new Date(),
        });
      }),
    );
    expect(podFileFkErr.code).toBe('23503');
    expect(podFileFkErr.constraint).toBe('proof_of_delivery_company_signature_file_fk');

    const attachFileFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryAttachments).values({
          companyId: companyAId,
          deliveryId: fixtureA.delivery.id,
          fileId: fixtureB.file.id,
          attachmentType: 'POD_PHOTO',
        }),
      ),
    );
    expect(attachFileFkErr.code).toBe('23503');
    expect(attachFileFkErr.constraint).toBe('delivery_attachments_company_file_fk');
  });

  it('enforces partial unique indexes on IN_TRANSIT assignments and soft-deleted driver/vehicle keys', async () => {
    const { companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    const { delivery2, otherDriver, otherVehicle } = await dbService.runInTenantTransaction(
      companyAId,
      async (tx) => {
        const [del2] = await tx
          .insert(schema.deliveries)
          .values({
            companyId: companyAId,
            salesOrderId: fixtureA.salesOrder.id,
            deliveryNumber: 'DEL-A-2',
            deliveryDate: '2026-12-22',
            deliveryAddressSnapshot: 'A Main St',
          })
          .returning();
        const [drv2] = await tx
          .insert(schema.drivers)
          .values({ companyId: companyAId, name: 'Driver A2', licenseNumber: null })
          .returning();
        const [drv3] = await tx
          .insert(schema.drivers)
          .values({ companyId: companyAId, name: 'Driver A3', licenseNumber: null })
          .returning();
        expect(drv3.licenseNumber).toBeNull();

        const [veh2] = await tx
          .insert(schema.vehicles)
          .values({ companyId: companyAId, registrationNumber: 'REG-A2', vehicleType: 'BIKE' })
          .returning();

        // Multiple ASSIGNED rows for the same driver and vehicle are allowed
        await tx.insert(schema.deliveryAssignments).values({
          companyId: companyAId,
          deliveryId: del2.id,
          driverId: fixtureA.driver.id,
          vehicleId: fixtureA.vehicle.id,
          status: 'ASSIGNED',
        });

        // Transition first assignment to IN_TRANSIT
        await tx
          .update(schema.deliveryAssignments)
          .set({ status: 'IN_TRANSIT', startedAt: new Date() })
          .where(eq(schema.deliveryAssignments.id, fixtureA.assignment.id));

        return { delivery2: del2, otherDriver: drv2, otherVehicle: veh2 };
      },
    );

    // Second IN_TRANSIT assignment for the same driver fails
    const dupDriverErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryAssignments).values({
          companyId: companyAId,
          deliveryId: delivery2.id,
          driverId: fixtureA.driver.id,
          vehicleId: otherVehicle.id,
          status: 'IN_TRANSIT',
        }),
      ),
    );
    expect(dupDriverErr.code).toBe('23505');
    expect(dupDriverErr.constraint).toBe('delivery_assignments_active_driver_uq');

    // Second IN_TRANSIT assignment for the same vehicle fails
    const dupVehicleErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryAssignments).values({
          companyId: companyAId,
          deliveryId: delivery2.id,
          driverId: otherDriver.id,
          vehicleId: fixtureA.vehicle.id,
          status: 'IN_TRANSIT',
        }),
      ),
    );
    expect(dupVehicleErr.code).toBe('23505');
    expect(dupVehicleErr.constraint).toBe('delivery_assignments_active_vehicle_uq');

    // Soft-deleted driver license & vehicle registration can be reused
    await dbService.runInTenantTransaction(companyAId, async (tx) => {
      await tx
        .update(schema.drivers)
        .set({ deletedAt: new Date() })
        .where(eq(schema.drivers.id, fixtureA.driver.id));
      const [reusedDriver] = await tx
        .insert(schema.drivers)
        .values({ companyId: companyAId, name: 'Driver Reused', licenseNumber: 'LIC-A' })
        .returning();
      expect(reusedDriver.licenseNumber).toBe('LIC-A');

      await tx
        .update(schema.vehicles)
        .set({ deletedAt: new Date() })
        .where(eq(schema.vehicles.id, fixtureA.vehicle.id));
      const [reusedVehicle] = await tx
        .insert(schema.vehicles)
        .values({
          companyId: companyAId,
          registrationNumber: 'REG-A',
          vehicleType: 'VAN',
        })
        .returning();
      expect(reusedVehicle.registrationNumber).toBe('REG-A');
    });
  });

  it('enforces processed_events uniqueness, append-only grants, and positive CHECK constraints', async () => {
    const { userAId, companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    const dupEventErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.processedEvents).values({
          companyId: companyAId,
          eventId: fixtureA.processedEvent.eventId,
          consumerName: fixtureA.processedEvent.consumerName,
        }),
      ),
    );
    expect(dupEventErr.code).toBe('23505');
    expect(dupEventErr.constraint).toBe('processed_events_company_event_consumer_uq');

    // Same eventId for a different consumer is allowed
    await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const [otherConsumer] = await tx
        .insert(schema.processedEvents)
        .values({
          companyId: companyAId,
          eventId: fixtureA.processedEvent.eventId,
          consumerName: 'delivery.notification.send',
        })
        .returning();
      expect(otherConsumer.consumerName).toBe('delivery.notification.send');
    });

    const updateEventErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx
          .update(schema.processedEvents)
          .set({ consumerName: 'mutated' })
          .where(eq(schema.processedEvents.id, fixtureA.processedEvent.id)),
      ),
    );
    expect(updateEventErr.code).toBe('42501');
    expect(updateEventErr.message).toMatch(/permission denied/i);

    const deleteEventErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx
          .delete(schema.processedEvents)
          .where(eq(schema.processedEvents.id, fixtureA.processedEvent.id)),
      ),
    );
    expect(deleteEventErr.code).toBe('42501');
    expect(deleteEventErr.message).toMatch(/permission denied/i);

    const badFileSizeErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.files).values({
          companyId: companyAId,
          uploadedBy: userAId,
          bucket: 'routepulse-test',
          storageKey: `companies/${companyAId}/empty.png`,
          originalName: 'empty.png',
          mimeType: 'image/png',
          fileSize: 0,
        }),
      ),
    );
    expect(badFileSizeErr.code).toBe('23514');
    expect(badFileSizeErr.constraint).toBe('files_file_size_pos_chk');

    const badItemQtyErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.deliveryItems).values({
          companyId: companyAId,
          deliveryId: fixtureA.delivery.id,
          salesOrderItemId: fixtureA.salesOrderItem.id,
          productVariantId: fixtureA.variant.id,
          productNameSnapshot: 'Bad Qty Item',
          skuSnapshot: 'SKU-A',
          quantity: 0,
        }),
      ),
    );
    expect(badItemQtyErr.code).toBe('23514');
    expect(badItemQtyErr.constraint).toBe('delivery_items_qty_pos_chk');
  });
});
