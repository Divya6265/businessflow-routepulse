import { describe, expect, it } from 'vitest';
import {
  PERMISSION_KEYS,
  RecordLocationPingSchema,
  SYSTEM_ROLES,
  TrackingHistoryQuerySchema,
} from '../index';

describe('RoutePulse GPS tracking contracts', () => {
  it('validates coordinate and metric bounds in RecordLocationPingSchema', () => {
    const valid = RecordLocationPingSchema.parse({
      latitude: 12.9716,
      longitude: 77.5946,
      speedKph: 42.5,
      headingDegrees: 180,
      accuracyMeters: 8.2,
    });
    expect(valid.latitude).toBe(12.9716);

    expect(
      RecordLocationPingSchema.safeParse({ latitude: 95, longitude: 0 }).success,
    ).toBe(false);
    expect(
      RecordLocationPingSchema.safeParse({ latitude: 0, longitude: 200 }).success,
    ).toBe(false);
    expect(
      RecordLocationPingSchema.safeParse({ latitude: 0, longitude: 0, speedKph: -1 }).success,
    ).toBe(false);
  });

  it('parses TrackingHistoryQuerySchema defaults', () => {
    const q = TrackingHistoryQuerySchema.parse({});
    expect(q.page).toBe(1);
    expect(q.limit).toBe(20);
  });

  it('registers tracking RBAC permissions and role grants', () => {
    expect(PERMISSION_KEYS).toContain('routepulse.tracking.view');
    expect(PERMISSION_KEYS).toContain('routepulse.tracking.submit');

    const bySlug = new Map(SYSTEM_ROLES.map((r) => [r.slug, r.permissions]));
    expect(bySlug.get('owner')).toContain('routepulse.tracking.submit');
    expect(bySlug.get('admin')).toContain('routepulse.tracking.submit');
    expect(bySlug.get('delivery_manager')).toContain('routepulse.tracking.submit');
    expect(bySlug.get('driver')).toContain('routepulse.tracking.submit');
    expect(bySlug.get('manager')).toContain('routepulse.tracking.view');
    expect(bySlug.get('manager')).not.toContain('routepulse.tracking.submit');
    expect(bySlug.get('sales_staff')).not.toContain('routepulse.tracking.view');
  });
});
