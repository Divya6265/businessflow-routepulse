import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { companies } from './companies.schema';
import { users } from './users.schema';

export const files = pgTable(
  'files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    storageProvider: varchar('storage_provider', { length: 32 }).notNull().default('s3'),
    bucket: varchar('bucket', { length: 120 }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    fileSize: integer('file_size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    unique('files_company_id_id_uq').on(table.companyId, table.id),
    unique('files_storage_key_uq').on(table.storageKey),
    check('files_file_size_pos_chk', sql`${table.fileSize} > 0`),
    index('files_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const processedEvents = pgTable(
  'processed_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    consumerName: varchar('consumer_name', { length: 120 }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('processed_events_company_event_consumer_uq').on(
      table.companyId,
      table.eventId,
      table.consumerName,
    ),
    index('processed_events_company_processed_idx').on(table.companyId, table.processedAt),
  ],
);
