import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { companies } from './companies.schema';
import { users } from './users.schema';

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 160 }).notNull(),
    message: text('message').notNull(),
    type: varchar('type', { length: 24 }).notNull().default('INFO'),
    linkHref: varchar('link_href', { length: 255 }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'notifications_type_chk',
      sql`${table.type} IN ('INFO', 'SUCCESS', 'WARNING', 'ERROR')`,
    ),
    index('notifications_company_user_created_idx').on(
      table.companyId,
      table.userId,
      table.createdAt,
    ),
    index('notifications_company_user_read_idx').on(
      table.companyId,
      table.userId,
      table.readAt,
    ),
  ],
);
