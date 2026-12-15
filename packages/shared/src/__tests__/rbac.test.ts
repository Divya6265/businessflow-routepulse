import { describe, expect, it } from 'vitest';
import { PERMISSION_KEYS, PERMISSIONS, SYSTEM_ROLES } from '../index';

describe('RBAC permissions and system roles catalog', () => {
  it('enforces module.resource.action naming with zero duplicate permission keys', () => {
    const pattern = /^[a-z]+\.[a-z_]+\.[a-z_]+$/;
    for (const perm of PERMISSIONS) {
      expect(perm.key).toMatch(pattern);
      expect(perm.key).toBe(`${perm.module}.${perm.resource}.${perm.action}`);
    }

    const uniqueKeys = new Set(PERMISSION_KEYS);
    expect(uniqueKeys.size).toBe(PERMISSION_KEYS.length);
  });

  it('defines all 10 system roles with valid permission keys', () => {
    expect(SYSTEM_ROLES).toHaveLength(10);

    const slugs = SYSTEM_ROLES.map((r) => r.slug);
    expect(slugs).toEqual([
      'owner',
      'admin',
      'manager',
      'accountant',
      'inventory_manager',
      'sales_staff',
      'purchase_staff',
      'warehouse_staff',
      'delivery_manager',
      'driver',
    ]);

    const keySet = new Set<string>(PERMISSION_KEYS);
    for (const role of SYSTEM_ROLES) {
      expect(role.permissions.length).toBeGreaterThan(0);
      for (const permKey of role.permissions) {
        expect(keySet.has(permKey)).toBe(true);
      }
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
    }
  });

  it('grants Owner all permissions and strictly restricts Driver permissions', () => {
    const owner = SYSTEM_ROLES.find((r) => r.slug === 'owner');
    const driver = SYSTEM_ROLES.find((r) => r.slug === 'driver');

    expect(owner).toBeDefined();
    expect(driver).toBeDefined();

    expect(new Set(owner!.permissions)).toEqual(new Set(PERMISSION_KEYS));

    expect(driver!.permissions).toContain('routepulse.delivery.view');
    expect(driver!.permissions).toContain('routepulse.delivery.update_status');
    expect(driver!.permissions).not.toContain('settings.company.update');
    expect(driver!.permissions).not.toContain('users.membership.manage');
    expect(driver!.permissions).not.toContain('suppliers.supplier.create');
    expect(driver!.permissions).not.toContain('sales.order.create');
    expect(driver!.permissions).not.toContain('purchases.order.cancel');
  });

  it('grants purchases.order.cancel to Owner/Admin/Manager and inventory.warehouse.view to Sales Staff', () => {
    const owner = SYSTEM_ROLES.find((r) => r.slug === 'owner')!;
    const admin = SYSTEM_ROLES.find((r) => r.slug === 'admin')!;
    const manager = SYSTEM_ROLES.find((r) => r.slug === 'manager')!;
    const purchaseStaff = SYSTEM_ROLES.find((r) => r.slug === 'purchase_staff')!;
    const salesStaff = SYSTEM_ROLES.find((r) => r.slug === 'sales_staff')!;

    expect(PERMISSION_KEYS).toContain('purchases.order.cancel');
    expect(owner.permissions).toContain('purchases.order.cancel');
    expect(admin.permissions).toContain('purchases.order.cancel');
    expect(manager.permissions).toContain('purchases.order.cancel');
    expect(purchaseStaff.permissions).not.toContain('purchases.order.cancel');
    expect(salesStaff.permissions).toContain('inventory.warehouse.view');
  });
});
