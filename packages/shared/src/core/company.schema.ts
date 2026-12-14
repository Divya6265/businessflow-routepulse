import { z } from 'zod';
import { CompanyStatusSchema, MembershipStatusSchema } from '../common/enums';
import { AuthRoleRefSchema, NormalizedEmailSchema } from './auth.schema';

const SlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters')
  .max(64, 'Slug must be at most 64 characters')
  .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens');

export const CreateCompanySchema = z.object({
  name: z.string().trim().min(2, 'Company name must be at least 2 characters').max(120),
  slug: SlugSchema.optional(),
  email: NormalizedEmailSchema.optional().or(z.literal('')).transform((v) => (v === '' ? undefined : v)),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(500).optional(),
});
export type CreateCompanyInput = z.infer<typeof CreateCompanySchema>;

export const UpdateCompanySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    email: NormalizedEmailSchema.nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.email !== undefined ||
      value.phone !== undefined ||
      value.address !== undefined,
    { message: 'At least one company field must be provided' },
  );
export type UpdateCompanyInput = z.infer<typeof UpdateCompanySchema>;

export const SwitchCompanySchema = z.object({
  companyId: z.string().uuid('Invalid company ID'),
});
export type SwitchCompanyInput = z.infer<typeof SwitchCompanySchema>;

export const CompanySummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  status: CompanyStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CompanySummary = z.infer<typeof CompanySummarySchema>;

export const CompanyMembershipSummarySchema = z.object({
  membershipId: z.string().uuid(),
  companyId: z.string().uuid(),
  companyName: z.string(),
  companySlug: z.string(),
  companyStatus: CompanyStatusSchema,
  status: MembershipStatusSchema,
  roles: z.array(AuthRoleRefSchema),
  joinedAt: z.string().datetime().nullable(),
});
export type CompanyMembershipSummary = z.infer<typeof CompanyMembershipSummarySchema>;
