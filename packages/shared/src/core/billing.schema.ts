import { z } from 'zod';
import { BillingCycleSchema, SubscriptionStatusSchema } from '../common/enums';
import { MoneyStringSchema } from '../common/money';

export const BillingPlanSummarySchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  monthlyPrice: MoneyStringSchema,
  yearlyPrice: MoneyStringSchema,
  maxUsers: z.number().int().positive(),
  maxWarehouses: z.number().int().positive(),
  maxDrivers: z.number().int().positive(),
  isActive: z.boolean(),
});
export type BillingPlanSummary = z.infer<typeof BillingPlanSummarySchema>;

export const BillingUsageSchema = z.object({
  usersCount: z.number().int().nonnegative(),
  warehousesCount: z.number().int().nonnegative(),
  driversCount: z.number().int().nonnegative(),
});
export type BillingUsage = z.infer<typeof BillingUsageSchema>;

export const CompanySubscriptionDetailSchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  plan: BillingPlanSummarySchema,
  status: SubscriptionStatusSchema,
  billingCycle: BillingCycleSchema,
  currentPeriodStart: z.string().datetime(),
  currentPeriodEnd: z.string().datetime(),
  cancelAtPeriodEnd: z.boolean(),
  trialEndsAt: z.string().datetime().nullable(),
  cancelledAt: z.string().datetime().nullable(),
  usage: BillingUsageSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CompanySubscriptionDetail = z.infer<typeof CompanySubscriptionDetailSchema>;

export const ChangePlanSchema = z.object({
  planSlug: z.string().trim().min(1, 'Plan slug is required').max(60),
  billingCycle: BillingCycleSchema.default('MONTHLY'),
});
export type ChangePlanInput = z.infer<typeof ChangePlanSchema>;
