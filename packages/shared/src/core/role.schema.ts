import { z } from 'zod';

const RoleSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9_]+$/, 'Role slug may only contain lowercase letters, numbers, and underscores');

export const CreateRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(80),
  slug: RoleSlugSchema.optional(),
  description: z.string().trim().max(300).optional(),
  permissionKeys: z.array(z.string().trim().min(1)).default([]),
});
export type CreateRoleInput = z.infer<typeof CreateRoleSchema>;

export const UpdateRoleSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(300).nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: 'At least one role field must be provided',
  });
export type UpdateRoleInput = z.infer<typeof UpdateRoleSchema>;

export const AssignRolePermissionsSchema = z.object({
  permissionKeys: z.array(z.string().trim().min(1)),
});
export type AssignRolePermissionsInput = z.infer<typeof AssignRolePermissionsSchema>;

export const PermissionSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string(),
  module: z.string(),
  resource: z.string(),
  action: z.string(),
  description: z.string().nullable(),
});
export type PermissionSummary = z.infer<typeof PermissionSummarySchema>;

export const RoleSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid().nullable(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  isSystem: z.boolean(),
  permissions: z.array(z.string()),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type RoleSummary = z.infer<typeof RoleSummarySchema>;
