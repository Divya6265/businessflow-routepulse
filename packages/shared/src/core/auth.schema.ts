import { z } from 'zod';
import { CompanyStatusSchema, MembershipStatusSchema, UserStatusSchema } from '../common/enums';

export const NormalizedEmailSchema = z.string().trim().toLowerCase().email('Enter a valid email address');

export const StrongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

export const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: NormalizedEmailSchema,
  password: StrongPasswordSchema,
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: NormalizedEmailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const VerifyEmailSchema = z.object({
  token: z.string().trim().min(1, 'Verification token is required'),
});
export type VerifyEmailInput = z.infer<typeof VerifyEmailSchema>;

export const ResendVerificationSchema = z.object({
  email: NormalizedEmailSchema,
});
export type ResendVerificationInput = z.infer<typeof ResendVerificationSchema>;

export const ForgotPasswordSchema = z.object({
  email: NormalizedEmailSchema,
});
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z.object({
  token: z.string().trim().min(1, 'Reset token is required'),
  newPassword: StrongPasswordSchema,
});
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: NormalizedEmailSchema,
  status: UserStatusSchema,
  emailVerifiedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthRoleRefSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
});
export type AuthRoleRef = z.infer<typeof AuthRoleRefSchema>;

export const AuthMembershipContextSchema = z.object({
  membershipId: z.string().uuid(),
  companyId: z.string().uuid(),
  companyName: z.string(),
  companySlug: z.string(),
  companyStatus: CompanyStatusSchema,
  membershipStatus: MembershipStatusSchema,
  roles: z.array(AuthRoleRefSchema),
});
export type AuthMembershipContext = z.infer<typeof AuthMembershipContextSchema>;

export const AuthTokenResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
  user: AuthUserSchema,
});
export type AuthTokenResponse = z.infer<typeof AuthTokenResponseSchema>;

export const AuthMeResponseSchema = z.object({
  user: AuthUserSchema,
  activeCompanyId: z.string().uuid().nullable(),
  memberships: z.array(AuthMembershipContextSchema),
  permissions: z.array(z.string()),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;
