import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ApiErrorResponseSchema,
  apiPaginatedSchema,
  apiSuccessSchema,
  CreateCompanySchema,
  LoginSchema,
  PaginationQuerySchema,
  RegisterSchema,
  SwitchCompanySchema,
  UpdateMembershipSchema,
} from '../index';

describe('shared Zod schemas', () => {
  it('normalizes email to lowercase and trims whitespace on RegisterSchema and LoginSchema', () => {
    const reg = RegisterSchema.parse({
      name: '  Alice Admin  ',
      email: '  Alice.Admin@Example.COM ',
      password: 'Password123',
    });

    expect(reg.name).toBe('Alice Admin');
    expect(reg.email).toBe('alice.admin@example.com');

    const login = LoginSchema.parse({
      email: '  USER@Company.IO  ',
      password: 'secret',
    });
    expect(login.email).toBe('user@company.io');
  });

  it('rejects weak passwords without uppercase, lowercase, or digit or under 8 chars', () => {
    const weakCases = ['short1A', 'alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere'];

    for (const password of weakCases) {
      const result = RegisterSchema.safeParse({
        name: 'Alice',
        email: 'alice@example.com',
        password,
      });
      expect(result.success).toBe(false);
    }
  });

  it('coerces pagination defaults and enforces 1..100 limit bounds', () => {
    const defaults = PaginationQuerySchema.parse({});
    expect(defaults.page).toBe(1);
    expect(defaults.limit).toBe(20);
    expect(defaults.order).toBe('desc');

    const coerced = PaginationQuerySchema.parse({ page: '3', limit: '50', search: '  acme  ' });
    expect(coerced.page).toBe(3);
    expect(coerced.limit).toBe(50);
    expect(coerced.search).toBe('acme');

    expect(PaginationQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('validates UUID fields and conditional refinements', () => {
    expect(SwitchCompanySchema.safeParse({ companyId: 'not-a-uuid' }).success).toBe(false);
    expect(
      SwitchCompanySchema.safeParse({ companyId: '550e8400-e29b-41d4-a716-446655440000' }).success,
    ).toBe(true);

    expect(UpdateMembershipSchema.safeParse({}).success).toBe(false);
    expect(UpdateMembershipSchema.safeParse({ status: 'ACTIVE' }).success).toBe(true);

    expect(
      CreateCompanySchema.safeParse({ name: 'Acme Logistics', slug: 'Invalid_Slug!' }).success,
    ).toBe(false);
    expect(
      CreateCompanySchema.safeParse({ name: 'Acme Logistics', slug: 'acme-logistics' }).success,
    ).toBe(true);
  });

  it('parses standard API success, paginated, and error envelopes', () => {
    const success = apiSuccessSchema(z.object({ id: z.string() })).parse({
      success: true,
      data: { id: 'abc' },
    });
    expect(success.data.id).toBe('abc');

    const paginated = apiPaginatedSchema(z.object({ name: z.string() })).parse({
      success: true,
      data: [{ name: 'Item 1' }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    expect(paginated.meta.total).toBe(1);

    const err = ApiErrorResponseSchema.parse({
      success: false,
      error: {
        code: 'TENANT_ACCESS_DENIED',
        message: 'Company access denied',
        details: [{ field: 'companyId', message: 'Not a member' }],
      },
    });
    expect(err.error.code).toBe('TENANT_ACCESS_DENIED');
  });
});
