import { createZodDto } from 'nestjs-zod';
import { RecordLocationPingSchema, TrackingHistoryQuerySchema } from '@workspace/shared';

export class RecordLocationPingDto extends createZodDto(RecordLocationPingSchema) {}
export class TrackingHistoryQueryDto extends createZodDto(TrackingHistoryQuerySchema) {}
