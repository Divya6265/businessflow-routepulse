import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { isNotNull } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module';
import { getEnv } from '../../common/config/env.config';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { outboxEvents } from '../../infrastructure/database/schema';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { OutboxWorker } from '../../infrastructure/outbox/outbox.worker';
import { getTestRuntimeUrl, resetTestDb } from '../helpers/test-db';

interface MailpitMessageSummary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
}

interface MailpitMessageDetail {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

const MAILPIT_API = 'http://localhost:8025/api/v1';

async function clearMailpitMessages(): Promise<void> {
  const response = await fetch(`${MAILPIT_API}/messages`, { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(`Failed to clear Mailpit messages: ${response.status}`);
  }
}

async function waitForMailpitMessages(expectedCount: number): Promise<MailpitMessageSummary[]> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${MAILPIT_API}/messages`);
    if (response.ok) {
      const json = (await response.json()) as { messages?: MailpitMessageSummary[] };
      const messages = json.messages ?? [];
      if (messages.length >= expectedCount) {
        return messages;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${expectedCount} Mailpit message(s)`);
}

describe('Transactional outbox, pg-boss (migrate: false), Mailpit, and /api/v1/health', () => {
  let app: INestApplication;
  let databaseService: DatabaseService;
  let outboxService: OutboxService;
  let outboxWorker: OutboxWorker;

  beforeAll(async () => {
    process.env.DATABASE_URL = getTestRuntimeUrl();
    process.env.JOBS_POLLING_ENABLED = 'false';
    getEnv(true);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();

    databaseService = app.get(DatabaseService);
    outboxService = app.get(OutboxService);
    outboxWorker = app.get(OutboxWorker);
  });

  beforeEach(async () => {
    await resetTestDb();
    await clearMailpitMessages();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves GET /api/v1/health inside the standard success envelope', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

    expect(response.body).toEqual({
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
      },
    });
  });

  it('creates zero outbox rows and sends zero emails when caller transaction rolls back', async () => {
    await expect(
      databaseService.runSystemTransaction(async (tx) => {
        await outboxService.enqueue(tx, {
          eventType: 'core.auth.verification_email.v1',
          aggregateType: 'user',
          aggregateId: 'user-rollback-1',
          payload: {
            to: 'rollback@test.local',
            name: 'Rollback User',
            token: 'rollback-token',
          },
        });
        throw new Error('Simulated transaction failure');
      }),
    ).rejects.toThrow('Simulated transaction failure');

    const dispatched = await outboxWorker.dispatchPendingEvents();
    expect(dispatched).toBe(0);

    const rows = await databaseService.runInWorkerTransaction((tx) => tx.select().from(outboxEvents));
    expect(rows).toHaveLength(0);

    const mailRes = await fetch(`${MAILPIT_API}/messages`);
    const mailJson = (await mailRes.json()) as { total: number };
    expect(mailJson.total).toBe(0);
  });

  it('dispatches committed verification email via pg-boss to Mailpit and prevents duplicate sends', async () => {
    await databaseService.runSystemTransaction(async (tx) => {
      await outboxService.enqueue(tx, {
        eventType: 'core.auth.verification_email.v1',
        aggregateType: 'user',
        aggregateId: 'user-commit-1',
        payload: {
          to: 'verify-me@test.local',
          name: 'Verify User',
          token: 'verify-token-xyz-123',
        },
      });
    });

    const dispatchedFirst = await outboxWorker.dispatchPendingEvents();
    expect(dispatchedFirst).toBe(1);

    const processedRows = await databaseService.runInWorkerTransaction((tx) =>
      tx.select().from(outboxEvents).where(isNotNull(outboxEvents.processedAt)),
    );
    expect(processedRows).toHaveLength(1);

    const messages = await waitForMailpitMessages(1);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.To[0]?.Address).toBe('verify-me@test.local');

    const detailRes = await fetch(`${MAILPIT_API}/message/${messages[0]!.ID}`);
    const detail = (await detailRes.json()) as MailpitMessageDetail;
    expect(detail.Text).toContain('verify-token-xyz-123');
    expect(detail.HTML).toContain('/verify-email?token=verify-token-xyz-123');

    // Re-running dispatch must not re-enqueue or send duplicate mail
    const dispatchedSecond = await outboxWorker.dispatchPendingEvents();
    expect(dispatchedSecond).toBe(0);

    await new Promise((resolve) => setTimeout(resolve, 600));
    const afterRes = await fetch(`${MAILPIT_API}/messages`);
    const afterJson = (await afterRes.json()) as { total: number };
    expect(afterJson.total).toBe(1);
  });
});
