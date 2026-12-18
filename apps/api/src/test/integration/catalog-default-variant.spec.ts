import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsService } from '../../modules/audit-logs/audit-logs.service';
import { CategoriesService } from '../../modules/businessflow/catalog/categories.service';
import { ProductsService } from '../../modules/businessflow/catalog/products.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('Catalog Categories & Atomic Default Variant Rules (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let categoriesService: CategoriesService;
  let productsService: ProductsService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 10 });
    pool = runtime.pool;
    dbService = runtime.dbService;
    const auditLogs = new AuditLogsService(dbService);
    categoriesService = new CategoriesService(dbService, auditLogs);
    productsService = new ProductsService(dbService, auditLogs);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedCompany() {
    const userId = randomUUID();
    const companyId = randomUUID();
    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: userId,
        name: 'Catalog Tester',
        email: 'cat-tester@test.local',
        passwordHash: 'hash',
      });
    });
    await dbService.runInUserTransaction(
      userId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyId,
          name: 'Catalog Co',
          slug: 'catalog-co',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyId, userEmail: 'cat-tester@test.local' },
    );
    return { userId, companyId };
  }

  it('prevents category name duplicates, hierarchy cycles, and deleting referenced categories', async () => {
    const { userId, companyId } = await seedCompany();

    const parent = await categoriesService.create(companyId, userId, {
      name: 'Apparel',
      status: 'ACTIVE',
    });

    await expect(
      categoriesService.create(companyId, userId, { name: 'apparel', status: 'ACTIVE' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const child = await categoriesService.create(companyId, userId, {
      name: 'Shirts',
      parentId: parent.id,
      status: 'ACTIVE',
    });

    // Cycle: parent -> child while child -> parent
    await expect(
      categoriesService.update(companyId, userId, parent.id, { parentId: child.id }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });

    // Referenced by product blocks delete
    await productsService.create(companyId, userId, {
      name: 'Oxford Shirt',
      categoryId: child.id,
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: 'OXF-1',
      sellingPrice: '45.00',
      costPrice: '20.00',
    });

    await expect(categoriesService.delete(companyId, userId, child.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('auto-syncs simple product internal default variant and blocks direct variant additions', async () => {
    const { userId, companyId } = await seedCompany();

    const created = await productsService.create(companyId, userId, {
      name: 'Label Roll',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: 'LBL-01',
      sellingPrice: '12.50',
      costPrice: '5.00',
    });
    expect(created.variants).toHaveLength(1);
    expect(created.defaultVariant?.sku).toBe('LBL-01');
    expect(created.defaultVariant?.isDefault).toBe(true);

    const updated = await productsService.update(companyId, userId, created.id, {
      name: 'Thermal Label Roll',
      sku: 'LBL-02',
      sellingPrice: '14.00',
    });
    expect(updated.defaultVariant?.sku).toBe('LBL-02');
    expect(updated.defaultVariant?.sellingPrice).toBe('14.00');

    await expect(
      productsService.createVariant(companyId, userId, created.id, {
        name: 'Extra',
        sku: 'LBL-EXTRA',
        sellingPrice: '15.00',
        costPrice: '6.00',
        isDefault: false,
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
  });

  it('enforces atomic default-variant replacement, SKU reuse after soft-delete, and concurrent races', async () => {
    const { userId, companyId } = await seedCompany();

    const product = await productsService.create(companyId, userId, {
      name: 'Cotton Tee',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: true,
      variants: [
        {
          name: 'Small',
          sku: 'TEE-S',
          sellingPrice: '20.00',
          costPrice: '8.00',
          isDefault: true,
          status: 'ACTIVE',
        },
        {
          name: 'Medium',
          sku: 'TEE-M',
          sellingPrice: '20.00',
          costPrice: '8.00',
          isDefault: false,
          status: 'ACTIVE',
        },
        {
          name: 'Large',
          sku: 'TEE-L',
          sellingPrice: '22.00',
          costPrice: '9.00',
          isDefault: false,
          status: 'ACTIVE',
        },
      ],
    });

    const v1 = product.variants.find((v) => v.sku === 'TEE-S')!;
    const v2 = product.variants.find((v) => v.sku === 'TEE-M')!;
    const v3 = product.variants.find((v) => v.sku === 'TEE-L')!;

    // Reject duplicate SKU
    await expect(
      productsService.createVariant(companyId, userId, product.id, {
        name: 'Dup',
        sku: 'TEE-M',
        sellingPrice: '20.00',
        costPrice: '8.00',
        isDefault: false,
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    // Deleting/deactivating default without replacement must fail 409 DEFAULT_VARIANT_REQUIRED
    await expect(
      productsService.deleteVariant(companyId, userId, product.id, v1.id, {}),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DEFAULT_VARIANT_REQUIRED' });

    await expect(
      productsService.updateVariant(companyId, userId, product.id, v1.id, { status: 'INACTIVE' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DEFAULT_VARIANT_REQUIRED' });

    // Concurrent race: switch default to v2, switch default to v3, and replace+delete v1
    await Promise.allSettled([
      productsService.setDefaultVariant(companyId, userId, product.id, v2.id),
      productsService.setDefaultVariant(companyId, userId, product.id, v3.id),
      productsService.deleteVariant(companyId, userId, product.id, v1.id, {
        replacementDefaultVariantId: v2.id,
      }),
    ]);

    const activeDefaults = await dbService.runInTenantTransaction(companyId, (tx) =>
      tx
        .select()
        .from(schema.productVariants)
        .where(
          and(
            eq(schema.productVariants.companyId, companyId),
            eq(schema.productVariants.productId, product.id),
            eq(schema.productVariants.isDefault, true),
            eq(schema.productVariants.status, 'ACTIVE'),
            isNull(schema.productVariants.deletedAt),
          ),
        ),
    );
    expect(activeDefaults).toHaveLength(1);

    // Soft-deleted product releases SKU for reuse
    await productsService.delete(companyId, userId, product.id);
    const recreated = await productsService.create(companyId, userId, {
      name: 'Cotton Tee v2',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: 'TEE-S',
      sellingPrice: '21.00',
      costPrice: '8.50',
    });
    expect(recreated.defaultVariant?.sku).toBe('TEE-S');
  });
});
