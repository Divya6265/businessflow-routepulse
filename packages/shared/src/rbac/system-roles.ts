import { PERMISSION_KEYS, type PermissionKey } from './permissions';

export interface SystemRoleDefinition {
  readonly slug:
    | 'owner'
    | 'admin'
    | 'manager'
    | 'accountant'
    | 'inventory_manager'
    | 'sales_staff'
    | 'purchase_staff'
    | 'warehouse_staff'
    | 'delivery_manager'
    | 'driver';
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly PermissionKey[];
}

const ALL_KEYS: readonly PermissionKey[] = [...PERMISSION_KEYS];

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    slug: 'owner',
    name: 'Owner',
    description: 'Full administrative and operational control over the company.',
    permissions: ALL_KEYS,
  },
  {
    slug: 'admin',
    name: 'Admin',
    description: 'Day-to-day company administration across BusinessFlow and RoutePulse.',
    permissions: ALL_KEYS.filter((key) => key !== 'roles.permission.manage'),
  },
  {
    slug: 'manager',
    name: 'Manager',
    description: 'Oversees BusinessFlow and RoutePulse operations and reports.',
    permissions: [
      'settings.company.view',
      'users.membership.view',
      'roles.role.view',
      'audit.log.view',
      'notifications.notification.view',
      'notifications.notification.manage',
      'products.category.view',
      'products.category.create',
      'products.category.update',
      'products.product.view',
      'products.product.create',
      'products.product.update',
      'inventory.warehouse.view',
      'inventory.stock.view',
      'inventory.stock.adjust',
      'inventory.stock.transfer',
      'customers.customer.view',
      'customers.customer.create',
      'customers.customer.update',
      'suppliers.supplier.view',
      'suppliers.supplier.create',
      'suppliers.supplier.update',
      'sales.order.view',
      'sales.order.create',
      'sales.order.update',
      'sales.order.approve',
      'sales.order.cancel',
      'purchases.order.view',
      'purchases.order.create',
      'purchases.order.update',
      'purchases.order.approve',
      'purchases.order.receive',
      'purchases.order.cancel',
      'reports.businessflow.view',
      'routepulse.driver.view',
      'routepulse.vehicle.view',
      'routepulse.delivery.view',
      'routepulse.delivery.create',
      'routepulse.delivery.assign',
      'routepulse.delivery.update_status',
      'routepulse.report.view',
    ],
  },
  {
    slug: 'accountant',
    name: 'Accountant',
    description: 'Views financial transactions, sales, purchases, and operational reports.',
    permissions: [
      'settings.company.view',
      'notifications.notification.view',
      'customers.customer.view',
      'suppliers.supplier.view',
      'sales.order.view',
      'purchases.order.view',
      'reports.businessflow.view',
      'routepulse.delivery.view',
      'routepulse.report.view',
      'audit.log.view',
    ],
  },
  {
    slug: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Manages products, variants, categories, warehouses, and stock movements.',
    permissions: [
      'notifications.notification.view',
      'products.category.view',
      'products.category.create',
      'products.category.update',
      'products.category.delete',
      'products.product.view',
      'products.product.create',
      'products.product.update',
      'products.product.delete',
      'inventory.warehouse.view',
      'inventory.warehouse.create',
      'inventory.warehouse.update',
      'inventory.warehouse.delete',
      'inventory.stock.view',
      'inventory.stock.adjust',
      'inventory.stock.transfer',
      'reports.businessflow.view',
    ],
  },
  {
    slug: 'sales_staff',
    name: 'Sales Staff',
    description: 'Manages customers and sales orders.',
    permissions: [
      'notifications.notification.view',
      'products.category.view',
      'products.product.view',
      'inventory.warehouse.view',
      'inventory.stock.view',
      'customers.customer.view',
      'customers.customer.create',
      'customers.customer.update',
      'sales.order.view',
      'sales.order.create',
      'sales.order.update',
    ],
  },
  {
    slug: 'purchase_staff',
    name: 'Purchase Staff',
    description: 'Manages suppliers, purchase orders, and goods receipt.',
    permissions: [
      'notifications.notification.view',
      'products.category.view',
      'products.product.view',
      'inventory.warehouse.view',
      'inventory.stock.view',
      'suppliers.supplier.view',
      'suppliers.supplier.create',
      'suppliers.supplier.update',
      'purchases.order.view',
      'purchases.order.create',
      'purchases.order.update',
      'purchases.order.receive',
    ],
  },
  {
    slug: 'warehouse_staff',
    name: 'Warehouse Staff',
    description: 'Handles warehouse stock viewing, transfers, receiving, and dispatch.',
    permissions: [
      'notifications.notification.view',
      'products.product.view',
      'inventory.warehouse.view',
      'inventory.stock.view',
      'inventory.stock.adjust',
      'inventory.stock.transfer',
      'purchases.order.view',
      'purchases.order.receive',
      'sales.order.view',
      'routepulse.delivery.view',
    ],
  },
  {
    slug: 'delivery_manager',
    name: 'Delivery Manager',
    description: 'Manages RoutePulse drivers, vehicles, deliveries, and assignments.',
    permissions: [
      'notifications.notification.view',
      'sales.order.view',
      'customers.customer.view',
      'routepulse.driver.view',
      'routepulse.driver.manage',
      'routepulse.vehicle.view',
      'routepulse.vehicle.manage',
      'routepulse.delivery.view',
      'routepulse.delivery.create',
      'routepulse.delivery.assign',
      'routepulse.delivery.update_status',
      'routepulse.delivery.cancel',
      'routepulse.report.view',
    ],
  },
  {
    slug: 'driver',
    name: 'Driver',
    description: 'Views assigned deliveries and records delivery status and proof of delivery.',
    permissions: [
      'notifications.notification.view',
      'routepulse.delivery.view',
      'routepulse.delivery.update_status',
    ],
  },
] as const;

export type SystemRoleSlug = SystemRoleDefinition['slug'];
