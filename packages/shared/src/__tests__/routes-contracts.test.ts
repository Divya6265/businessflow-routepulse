import { describe, expect, it } from 'vitest';
import {
  AddRouteStopSchema,
  AssignRouteSchema,
  CreateRouteSchema,
  PERMISSION_KEYS,
  ReorderRouteStopsSchema,
  RouteQuerySchema,
  SYSTEM_ROLES,
  UpdateRouteSchema,
} from '../index';

const uuid1 = '11111111-1111-4111-8111-111111111111';
const uuid2 = '22222222-2222-4222-8222-222222222222';

describe('RoutePulse routes contracts', () => {
  it('validates CreateRouteSchema and rejects duplicate deliveryIds', () => {
    const valid = CreateRouteSchema.parse({
      name: 'Morning North Run',
      routeDate: '2026-12-28',
      driverId: uuid1,
      vehicleId: uuid2,
      deliveryIds: [uuid1, uuid2],
    });
    expect(valid.name).toBe('Morning North Run');
    expect(valid.deliveryIds).toHaveLength(2);

    const dup = CreateRouteSchema.safeParse({
      name: 'Duplicate Stop Run',
      routeDate: '2026-12-28',
      deliveryIds: [uuid1, uuid1],
    });
    expect(dup.success).toBe(false);
  });

  it('requires at least one field in UpdateRouteSchema', () => {
    expect(UpdateRouteSchema.safeParse({}).success).toBe(false);
    expect(UpdateRouteSchema.safeParse({ name: 'Updated Run' }).success).toBe(true);
  });

  it('validates AssignRouteSchema and AddRouteStopSchema', () => {
    expect(AssignRouteSchema.safeParse({ driverId: uuid1, vehicleId: uuid2 }).success).toBe(true);
    expect(
      AddRouteStopSchema.safeParse({
        deliveryId: uuid1,
        estimatedArrivalAt: '2026-12-28T10:30:00Z',
        notes: 'Ring loading bay bell',
      }).success,
    ).toBe(true);
  });

  it('validates ReorderRouteStopsSchema and rejects duplicate stopIds', () => {
    expect(ReorderRouteStopsSchema.safeParse({ stopIds: [uuid2, uuid1] }).success).toBe(true);
    expect(ReorderRouteStopsSchema.safeParse({ stopIds: [] }).success).toBe(false);
    expect(ReorderRouteStopsSchema.safeParse({ stopIds: [uuid1, uuid1] }).success).toBe(false);
  });

  it('parses RouteQuerySchema defaults', () => {
    const parsed = RouteQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.sortBy).toBe('created_at');
  });

  it('registers route RBAC permissions and role grants', () => {
    expect(PERMISSION_KEYS).toContain('routepulse.route.view');
    expect(PERMISSION_KEYS).toContain('routepulse.route.create');
    expect(PERMISSION_KEYS).toContain('routepulse.route.update');
    expect(PERMISSION_KEYS).toContain('routepulse.route.delete');

    const bySlug = new Map(SYSTEM_ROLES.map((r) => [r.slug, r.permissions]));
    expect(bySlug.get('owner')).toContain('routepulse.route.delete');
    expect(bySlug.get('admin')).toContain('routepulse.route.delete');
    expect(bySlug.get('delivery_manager')).toContain('routepulse.route.delete');
    expect(bySlug.get('manager')).toContain('routepulse.route.update');
    expect(bySlug.get('manager')).not.toContain('routepulse.route.delete');
    expect(bySlug.get('driver')).toContain('routepulse.route.view');
    expect(bySlug.get('driver')).not.toContain('routepulse.route.create');
    expect(bySlug.get('sales_staff')).not.toContain('routepulse.route.view');
  });
});
