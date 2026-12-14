import { z } from 'zod';
import { SortOrderSchema } from './enums';

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? undefined : value))
    .optional(),
  sortBy: z.string().trim().min(1).max(64).optional(),
  order: SortOrderSchema.default('desc'),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
