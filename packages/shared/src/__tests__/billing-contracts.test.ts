import { describe, expect, it } from 'vitest';
import { ChangePlanSchema, PERMISSION_KEYS, SYSTEM_ROLES } from '../index';

describe('SaaS Billing & Subscriptions contracts', () => {
  it('validates ChangePlanSchema defaults', () => {
    const parsed = ChangePlanSchema.parse({ planSlug: 'growth' });
    expect(parsed.billingCycle).toBe('MONTHLY');
    expect(ChangePlanSchema.safeParse({ planSlug: '' }).success).toBe(false);
  });

  it('registers billing permissions and restricts manage to Owner', () => {
    expect(PERMISSION_KEYS).toContain('billing.subscription.view');
    expect(PERMISSION_KEYS).toContain('billing.subscription.manage');

    const bySlug = new Map(SYSTEM_ROLES.map((r) => [r.slug, r.permissions]));
    expect(bySlug.get('owner')).toContain('billing.subscription.manage');
    expect(bySlug.get('admin')).toContain('billing.subscription.view');
    expect(bySlug.get('admin')).not.toContain('billing.subscription.manage');
    expect(bySlug.get('accountant')).toContain('billing.subscription.view');
    expect(bySlug.get('accountant')).not.toContain('billing.subscription.manage');
    expect(bySlug.get('driver')).not.toContain('billing.subscription.view');
  });
});
