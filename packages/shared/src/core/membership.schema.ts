import { z } from 'zod';
import { InvitationStatusSchema, MembershipStatusSchema } from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { NormalizedEmailSchema } from './auth.schema';

export const InviteMemberSchema = z.object({
  email: NormalizedEmailSchema,
  roleId: z.string().uuid('Invalid role ID'),
});
export type InviteMemberInput = z.infer<typeof InviteMemberSchema>;

export const AcceptInvitationSchema = z.object({
  token: z.string().trim().min(1, 'Invitation token is required'),
});
export type AcceptInvitationInput = z.infer<typeof AcceptInvitationSchema>;

export const UpdateMembershipSchema = z
  .object({
    status: MembershipStatusSchema.optional(),
    roleId: z.string().uuid('Invalid role ID').optional(),
  })
  .refine((value) => value.status !== undefined || value.roleId !== undefined, {
    message: 'Either status or roleId must be provided',
  });
export type UpdateMembershipInput = z.infer<typeof UpdateMembershipSchema>;

export const MembershipRoleRefSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  isSystem: z.boolean(),
});
export type MembershipRoleRef = z.infer<typeof MembershipRoleRefSchema>;

export const MembershipDetailSchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  userId: z.string().uuid(),
  userName: z.string(),
  userEmail: NormalizedEmailSchema,
  status: MembershipStatusSchema,
  roles: z.array(MembershipRoleRefSchema),
  joinedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type MembershipDetail = z.infer<typeof MembershipDetailSchema>;

export const InvitationSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  email: NormalizedEmailSchema,
  roleId: z.string().uuid(),
  roleName: z.string(),
  roleSlug: z.string(),
  status: InvitationStatusSchema,
  expiresAt: z.string().datetime(),
  acceptedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type InvitationSummary = z.infer<typeof InvitationSummarySchema>;

export const MembershipListQuerySchema = PaginationQuerySchema.extend({
  status: MembershipStatusSchema.optional(),
});
export type MembershipListQuery = z.infer<typeof MembershipListQuerySchema>;
