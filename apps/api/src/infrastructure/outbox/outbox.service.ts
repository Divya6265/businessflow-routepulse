import { Injectable } from '@nestjs/common';
import type { DrizzleTx } from '../database/database.service';
import { outboxEvents } from '../database/schema';

export interface EnqueueOutboxEventInput {
  companyId?: string | null;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

@Injectable()
export class OutboxService {
  async enqueue(tx: DrizzleTx, input: EnqueueOutboxEventInput): Promise<{ id: string }> {
    const [inserted] = await tx
      .insert(outboxEvents)
      .values({
        companyId: input.companyId ?? null,
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        payload: input.payload,
      })
      .returning({ id: outboxEvents.id });

    return inserted;
  }
}
