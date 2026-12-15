import { z } from 'zod';
import { CatalogStatusSchema } from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { NormalizedEmailSchema } from '../core/auth.schema';

// Customers
export const CustomerQuerySchema = PaginationQuerySchema.extend({
  status: CatalogStatusSchema.optional(),
  sortBy: z.enum(['name', 'created_at', 'updated_at']).default('name'),
});
export type CustomerQuery = z.infer<typeof CustomerQuerySchema>;

export const CreateCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(160),
  email: NormalizedEmailSchema.nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  billingAddress: z.string().trim().max(500).nullable().optional(),
  shippingAddress: z.string().trim().max(500).nullable().optional(),
  status: CatalogStatusSchema.default('ACTIVE'),
});
export type CreateCustomerInput = z.infer<typeof CreateCustomerSchema>;

export const UpdateCustomerSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    email: NormalizedEmailSchema.nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    billingAddress: z.string().trim().max(500).nullable().optional(),
    shippingAddress: z.string().trim().max(500).nullable().optional(),
    status: CatalogStatusSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.email !== undefined ||
      v.phone !== undefined ||
      v.billingAddress !== undefined ||
      v.shippingAddress !== undefined ||
      v.status !== undefined,
    { message: 'At least one customer field must be provided' },
  );
export type UpdateCustomerInput = z.infer<typeof UpdateCustomerSchema>;

export const CustomerSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  billingAddress: z.string().nullable(),
  shippingAddress: z.string().nullable(),
  status: CatalogStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CustomerSummary = z.infer<typeof CustomerSummarySchema>;

// Suppliers
export const SupplierQuerySchema = PaginationQuerySchema.extend({
  status: CatalogStatusSchema.optional(),
  sortBy: z.enum(['name', 'created_at', 'updated_at']).default('name'),
});
export type SupplierQuery = z.infer<typeof SupplierQuerySchema>;

export const CreateSupplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(160),
  email: NormalizedEmailSchema.nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  status: CatalogStatusSchema.default('ACTIVE'),
});
export type CreateSupplierInput = z.infer<typeof CreateSupplierSchema>;

export const UpdateSupplierSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    email: NormalizedEmailSchema.nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    status: CatalogStatusSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.email !== undefined ||
      v.phone !== undefined ||
      v.address !== undefined ||
      v.status !== undefined,
    { message: 'At least one supplier field must be provided' },
  );
export type UpdateSupplierInput = z.infer<typeof UpdateSupplierSchema>;

export const SupplierSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  status: CatalogStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SupplierSummary = z.infer<typeof SupplierSummarySchema>;
