import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PgBoss, type Job, type SendOptions, type WorkOptions } from 'pg-boss';
import { getEnv } from '../../common/config/env.config';

export type JobHandler<TData extends object> = (job: Job<TData>) => Promise<void>;

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly boss: PgBoss;
  private readonly pollingEnabled: boolean;
  private readonly registeredQueues = new Set<string>();
  private started = false;

  constructor() {
    const env = getEnv();
    this.pollingEnabled = env.JOBS_POLLING_ENABLED;
    this.boss = new PgBoss({
      connectionString: env.DATABASE_URL,
      schema: 'pgboss',
      migrate: false,
      supervise: this.pollingEnabled,
      schedule: this.pollingEnabled,
      persistQueueStats: false,
    });
    this.boss.on('error', (error) => {
      this.logger.error('pg-boss error', error instanceof Error ? error.stack : String(error));
    });
  }

  get isPollingEnabled(): boolean {
    return this.pollingEnabled;
  }

  async onModuleInit(): Promise<void> {
    await this.ensureStarted();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.started) {
      await this.boss.stop({ graceful: true, timeout: 5000 });
      this.started = false;
    }
  }

  private async ensureStarted(): Promise<void> {
    if (!this.started) {
      await this.boss.start();
      this.started = true;
    }
  }

  async registerQueue(name: string): Promise<void> {
    await this.ensureStarted();
    if (this.registeredQueues.has(name)) {
      return;
    }
    await this.boss.createQueue(name);
    this.registeredQueues.add(name);
  }

  async send<TData extends object>(
    name: string,
    data: TData,
    options?: SendOptions,
  ): Promise<string | null> {
    await this.registerQueue(name);
    return this.boss.send(name, data, options);
  }

  async work<TData extends object>(
    name: string,
    handler: JobHandler<TData>,
    options?: WorkOptions,
  ): Promise<string> {
    await this.registerQueue(name);
    const workOptions: WorkOptions = this.pollingEnabled
      ? (options ?? {})
      : { pollingIntervalSeconds: 0.5, ...options };

    return this.boss.work<TData, void>(name, workOptions, async (jobs) => {
      for (const job of jobs) {
        await handler(job);
      }
    });
  }
}
