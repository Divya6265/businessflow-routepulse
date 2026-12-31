import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { companies } from './companies.schema';

export const billingPlans = pgTable(
  'billing_plans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 60 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }).notNull(),
    yearlyPrice: numeric('yearly_price', { precision: 12, scale: 2 }).notNull(),
    maxUsers: integer('max_users').notNull(),
    maxWarehouses: integer('max_warehouses').notNull(),
    maxDrivers: integer('max_drivers').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('billing_plans_slug_uq').on(table.slug),
    check('billing_plans_monthly_nonneg_chk', sql`${table.monthlyPrice} >= 0`),
    check('billing_plans_yearly_nonneg_chk', sql`${table.yearlyPrice} >= 0`),
    check('billing_plans_limits_pos_chk', sql`${table.maxUsers} > 0 AND ${table.maxWarehouses} > 0 AND ${table.maxDrivers} > 0`),
  ],
);

export const companySubscriptions = pgTable(
  'company_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => billingPlans.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 32 }).notNull().default('TRIALING'),
    billingCycle: varchar('billing_cycle', { length: 16 }).notNull().default('MONTHLY'),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true })
      .notNull()
      .defaultNow(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    razorpayOrderId: varchar('razorpay_order_id', { length: 120 }),
    razorpayPaymentId: varchar('razorpay_payment_id', { length: 120 }),
    pendingPlanSlug: varchar('pending_plan_slug', { length: 60 }),
    pendingBillingCycle: varchar('pending_billing_cycle', { length: 16 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('company_subscriptions_company_uq').on(table.companyId),
    check(
      'company_subscriptions_status_chk',
      sql`${table.status} IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED')`,
    ),
    check(
      'company_subscriptions_cycle_chk',
      sql`${table.billingCycle} IN ('MONTHLY', 'YEARLY')`,
    ),
    index('company_subscriptions_plan_idx').on(table.planId),
    index('company_subscriptions_status_idx').on(table.status),
    uniqueIndex('company_subscriptions_razorpay_order_uq')
      .on(table.razorpayOrderId)
      .where(sql`${table.razorpayOrderId} IS NOT NULL`),
  ],
);
