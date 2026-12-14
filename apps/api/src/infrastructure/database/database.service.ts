import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type DrizzleDb = NodePgDatabase<typeof schema>;
export type DrizzleTx = Parameters<Parameters<DrizzleDb['transaction']>[0]>[0];

function loadLocalEnv(): void {
  if (process.env.DATABASE_URL) {
    return;
  }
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

export interface TenantTxOptions {
  userId?: string;
  userEmail?: string;
}

export interface UserTxOptions {
  userEmail?: string;
  onboardingCompanyId?: string;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;
  private readonly db: DrizzleDb;
  private readonly ownsPool: boolean;

  constructor(poolOrConnectionString?: Pool | string) {
    if (poolOrConnectionString instanceof Pool) {
      this.pool = poolOrConnectionString;
      this.ownsPool = false;
    } else {
      loadLocalEnv();
      const connectionString =
        typeof poolOrConnectionString === 'string'
          ? poolOrConnectionString
          : process.env.DATABASE_URL;
      if (!connectionString) {
        throw new Error('DATABASE_URL is required to initialize DatabaseService');
      }
      this.pool = new Pool({ connectionString });
      this.ownsPool = true;
    }

    this.db = drizzle(this.pool, { schema });
  }

  get rawPool(): Pool {
    return this.pool;
  }

  get client(): DrizzleDb {
    return this.db;
  }

  private async setLocalContext(
    tx: DrizzleTx,
    context: {
      companyId?: string;
      userId?: string;
      userEmail?: string;
      onboardingCompanyId?: string;
      workerMode?: boolean;
    },
  ): Promise<void> {
    await tx.execute(
      sql`SELECT
        set_config('app.current_company_id', ${context.companyId ?? ''}, true),
        set_config('app.current_user_id', ${context.userId ?? ''}, true),
        set_config('app.current_user_email', ${context.userEmail ?? ''}, true),
        set_config('app.onboarding_company_id', ${context.onboardingCompanyId ?? ''}, true),
        set_config('app.worker_mode', ${context.workerMode ? 'true' : 'false'}, true)`,
    );
  }

  async runInTenantTransaction<T>(
    companyId: string,
    fn: (tx: DrizzleTx) => Promise<T>,
    opts?: TenantTxOptions,
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      await this.setLocalContext(tx, {
        companyId,
        userId: opts?.userId,
        userEmail: opts?.userEmail,
      });
      return fn(tx);
    });
  }

  async runInUserTransaction<T>(
    userId: string,
    fn: (tx: DrizzleTx) => Promise<T>,
    opts?: UserTxOptions,
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      await this.setLocalContext(tx, {
        userId,
        userEmail: opts?.userEmail,
        onboardingCompanyId: opts?.onboardingCompanyId,
      });
      return fn(tx);
    });
  }

  async runInWorkerTransaction<T>(
    fn: (tx: DrizzleTx) => Promise<T>,
    companyId?: string,
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      await this.setLocalContext(tx, {
        companyId,
        workerMode: true,
      });
      return fn(tx);
    });
  }

  async runSystemTransaction<T>(fn: (tx: DrizzleTx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await this.setLocalContext(tx, {});
      return fn(tx);
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.ownsPool) {
      await this.pool.end();
    }
  }
}
