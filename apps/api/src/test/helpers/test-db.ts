import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { seedSystemRbac } from '../../infrastructure/database/seed';

export function loadTestEnv(): void {
  for (const candidate of [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
  ]) {
    if (existsSync(candidate) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

export function getTestMigrationUrl(): string {
  loadTestEnv();
  const url = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_MIGRATION_DATABASE_URL is required for integration tests');
  }
  return url;
}

export function getTestRuntimeUrl(): string {
  loadTestEnv();
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is required for integration tests');
  }
  return url;
}

export function createTestRuntimeDatabaseService(poolOptions?: { max?: number }): {
  dbService: DatabaseService;
  pool: Pool;
} {
  const pool = new Pool({
    connectionString: getTestRuntimeUrl(),
    max: poolOptions?.max ?? 5,
  });
  const dbService = new DatabaseService(pool);
  return { dbService, pool };
}

export async function resetTestDb(): Promise<void> {
  const pool = new Pool({ connectionString: getTestMigrationUrl() });
  try {
    const db = drizzle(pool, { schema });
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        TRUNCATE TABLE
          public.notifications,
          public.company_subscriptions,
          public.location_pings,
          public.route_stops,
          public.routes,
          public.delivery_attachments,
          public.proof_of_delivery,
          public.delivery_assignments,
          public.delivery_items,
          public.deliveries,
          public.vehicles,
          public.drivers,
          public.files,
          public.processed_events,
          public.idempotency_keys,
          public.payments,
          public.invoice_items,
          public.invoices,
          public.expenses,
          public.expense_categories,
          public.sales_return_items,
          public.sales_returns,
          public.sales_order_items,
          public.sales_orders,
          public.purchase_order_items,
          public.purchase_orders,
          public.inventory_transfer_items,
          public.inventory_transfers,
          public.stock_movements,
          public.inventory,
          public.warehouses,
          public.product_variants,
          public.products,
          public.categories,
          public.customers,
          public.suppliers,
          public.outbox_events,
          public.audit_logs,
          public.membership_roles,
          public.company_invitations,
          public.company_memberships,
          public.user_sessions,
          public.email_verification_tokens,
          public.password_reset_tokens,
          public.companies,
          public.users
        RESTART IDENTITY CASCADE
      `);
      await tx.execute(sql`DELETE FROM public.roles WHERE company_id IS NOT NULL`);
      await tx.execute(sql`DELETE FROM pgboss.job`);
      await seedSystemRbac(tx);
    });
  } finally {
    await pool.end();
  }
}
