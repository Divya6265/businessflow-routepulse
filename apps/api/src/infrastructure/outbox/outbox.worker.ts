import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import type { Job } from 'pg-boss';
import { DatabaseService } from '../database/database.service';
import { outboxEvents } from '../database/schema';
import { JobsService } from '../jobs/jobs.service';
import { MailService } from '../mail/mail.service';

export const EMAIL_OUTBOX_QUEUE = 'core.email.send';

export interface EmailJobPayload {
  outboxEventId: string;
  eventType: string;
  companyId: string | null;
  payload: Record<string, unknown>;
}

@Injectable()
export class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private pollTimer: NodeJS.Timeout | null = null;
  private isDispatching = false;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly jobsService: JobsService,
    private readonly mailService: MailService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.jobsService.registerQueue(EMAIL_OUTBOX_QUEUE);
    await this.jobsService.work<EmailJobPayload>(EMAIL_OUTBOX_QUEUE, (job) =>
      this.handleEmailJob(job),
    );

    if (this.jobsService.isPollingEnabled) {
      this.pollTimer = setInterval(() => {
        void this.dispatchPendingEvents().catch((error) => {
          this.logger.error(
            'Outbox dispatch cycle failed',
            error instanceof Error ? error.stack : String(error),
          );
        });
      }, 2000);
      this.pollTimer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async dispatchPendingEvents(limit = 50): Promise<number> {
    if (this.isDispatching) {
      return 0;
    }
    this.isDispatching = true;

    try {
      return await this.databaseService.runInWorkerTransaction(async (tx) => {
        const now = new Date();
        const pending = await tx
          .select()
          .from(outboxEvents)
          .where(and(isNull(outboxEvents.processedAt), lte(outboxEvents.nextAttemptAt, now)))
          .orderBy(asc(outboxEvents.occurredAt))
          .limit(limit)
          .for('update', { skipLocked: true });

        let dispatched = 0;

        for (const event of pending) {
          try {
            if (this.isEmailEvent(event.eventType)) {
              await this.jobsService.send<EmailJobPayload>(
                EMAIL_OUTBOX_QUEUE,
                {
                  outboxEventId: event.id,
                  eventType: event.eventType,
                  companyId: event.companyId,
                  payload: event.payload,
                },
                {
                  singletonKey: event.id,
                  retryLimit: 5,
                  retryBackoff: true,
                },
              );
            }

            await tx
              .update(outboxEvents)
              .set({
                processedAt: new Date(),
                lastError: null,
              })
              .where(eq(outboxEvents.id, event.id));
            dispatched += 1;
          } catch (error) {
            const nextAttempts = event.attempts + 1;
            const backoffSeconds = Math.min(300, Math.pow(2, nextAttempts) * 5);
            const nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000);
            const errorMessage = error instanceof Error ? error.message : String(error);

            await tx
              .update(outboxEvents)
              .set({
                attempts: nextAttempts,
                nextAttemptAt,
                lastError: errorMessage,
              })
              .where(eq(outboxEvents.id, event.id));
          }
        }

        return dispatched;
      });
    } finally {
      this.isDispatching = false;
    }
  }

  private isEmailEvent(eventType: string): boolean {
    return (
      eventType === 'core.auth.verification_email.v1' ||
      eventType === 'core.auth.password_reset_email.v1' ||
      eventType === 'core.company.invitation_email.v1'
    );
  }

  async handleEmailJob(job: Job<EmailJobPayload>): Promise<void> {
    const { eventType, payload } = job.data;

    switch (eventType) {
      case 'core.auth.verification_email.v1':
        await this.mailService.sendVerificationEmail({
          to: String(payload.to),
          name: String(payload.name),
          token: String(payload.token),
        });
        break;
      case 'core.auth.password_reset_email.v1':
        await this.mailService.sendPasswordResetEmail({
          to: String(payload.to),
          name: String(payload.name),
          token: String(payload.token),
        });
        break;
      case 'core.company.invitation_email.v1':
        await this.mailService.sendCompanyInvitationEmail({
          to: String(payload.to),
          companyName: String(payload.companyName),
          inviterName: String(payload.inviterName),
          roleName: String(payload.roleName),
          token: String(payload.token),
        });
        break;
      default:
        this.logger.warn(`Ignoring unknown email outbox event type: ${eventType}`);
    }
  }
}
