import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

function loadEnv(): void {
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

async function main(): Promise<void> {
  loadEnv();
  const testMigrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!testMigrationUrl) {
    throw new Error('TEST_MIGRATION_DATABASE_URL is required to migrate the test database');
  }

  const pool = new Pool({ connectionString: testMigrationUrl });
  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: resolve(process.cwd(), 'drizzle') });
    console.log('Test database migrations applied successfully.');
  } finally {
    await pool.end();
  }
}

void main();
