export interface PermissionDefinition {
  readonly key: PermissionKey;
  readonly module: string;
  readonly resource: string;
  readonly action: string;
  readonly description: string;
}

export const PERMISSION_CATALOG = [
  // Core Platform
  {
    key: 'settings.company.view',
    module: 'settings',
    resource: 'company',
    action: 'view',
    description: 'View company profile and settings',
  },
  {
    key: 'settings.company.update',
    module: 'settings',
    resource: 'company',
    action: 'update',
    description: 'Update company profile and settings',
  },
  {
    key: 'users.membership.view',
    module: 'users',
    resource: 'membership',
    action: 'view',
    description: 'View company members and invitations',
  },
  {
    key: 'users.membership.manage',
    module: 'users',
    resource: 'membership',
    action: 'manage',
    description: 'Invite, update, and revoke company memberships',
  },
  {
    key: 'roles.role.view',
    module: 'roles',
    resource: 'role',
    action: 'view',
    description: 'View roles within the company',
  },
  {
    key: 'roles.role.manage',
    module: 'roles',
    resource: 'role',
    action: 'manage',
    description: 'Create, update, and delete custom roles',
  },
  {
    key: 'roles.permission.manage',
    module: 'roles',
    resource: 'permission',
    action: 'manage',
    description: 'Assign permissions to roles',
  },
  {
    key: 'audit.log.view',
    module: 'audit',
    resource: 'log',
    action: 'view',
    description: 'View company audit logs',
  },
  {
    key: 'notifications.notification.view',
    module: 'notifications',
    resource: 'notification',
    action: 'view',
    description: 'View notifications',
  },
  {
    key: 'notifications.notification.manage',
    module: 'notifications',
    resource: 'notification',
    action: 'manage',
    description: 'Manage notification preferences and state',
  },

  // BusinessFlow: Products & Categories
  {
    key: 'products.category.view',
    module: 'products',
    resource: 'category',
    action: 'view',
    description: 'View product categories',
  },
  {
    key: 'products.category.create',
    module: 'products',
    resource: 'category',
    action: 'create',
    description: 'Create product categories',
  },
  {
    key: 'products.category.update',
    module: 'products',
    resource: 'category',
    action: 'update',
    description: 'Update product categories',
  },
  {
    key: 'products.category.delete',
    module: 'products',
    resource: 'category',
    action: 'delete',
    description: 'Delete product categories',
  },
  {
    key: 'products.product.view',
    module: 'products',
    resource: 'product',
    action: 'view',
    description: 'View products and variants',
  },
  {
    key: 'products.product.create',
    module: 'products',
    resource: 'product',
    action: 'create',
    description: 'Create products and initial variants',
  },
  {
    key: 'products.product.update',
    module: 'products',
    resource: 'product',
    action: 'update',
    description: 'Update products and manage variants',
  },
  {
    key: 'products.product.delete',
    module: 'products',
    resource: 'product',
    action: 'delete',
    description: 'Soft-delete products and variants',
  },

  // BusinessFlow: Warehouses & Inventory
  {
    key: 'inventory.warehouse.view',
    module: 'inventory',
    resource: 'warehouse',
    action: 'view',
    description: 'View warehouses',
  },
  {
    key: 'inventory.warehouse.create',
    module: 'inventory',
    resource: 'warehouse',
    action: 'create',
    description: 'Create warehouses',
  },
  {
    key: 'inventory.warehouse.update',
    module: 'inventory',
    resource: 'warehouse',
    action: 'update',
    description: 'Update warehouses',
  },
  {
    key: 'inventory.warehouse.delete',
    module: 'inventory',
    resource: 'warehouse',
    action: 'delete',
    description: 'Deactivate or delete warehouses',
  },
  {
    key: 'inventory.stock.view',
    module: 'inventory',
    resource: 'stock',
    action: 'view',
    description: 'View stock balances and stock movements',
  },
  {
    key: 'inventory.stock.adjust',
    module: 'inventory',
    resource: 'stock',
    action: 'adjust',
    description: 'Record inventory adjustments',
  },
  {
    key: 'inventory.stock.transfer',
    module: 'inventory',
    resource: 'stock',
    action: 'transfer',
    description: 'Transfer inventory between warehouses',
  },

  // BusinessFlow: Customers & Suppliers
  {
    key: 'customers.customer.view',
    module: 'customers',
    resource: 'customer',
    action: 'view',
    description: 'View customers',
  },
  {
    key: 'customers.customer.create',
    module: 'customers',
    resource: 'customer',
    action: 'create',
    description: 'Create customers',
  },
  {
    key: 'customers.customer.update',
    module: 'customers',
    resource: 'customer',
    action: 'update',
    description: 'Update customers',
  },
  {
    key: 'customers.customer.delete',
    module: 'customers',
    resource: 'customer',
    action: 'delete',
    description: 'Soft-delete customers',
  },
  {
    key: 'suppliers.supplier.view',
    module: 'suppliers',
    resource: 'supplier',
    action: 'view',
    description: 'View suppliers',
  },
  {
    key: 'suppliers.supplier.create',
    module: 'suppliers',
    resource: 'supplier',
    action: 'create',
    description: 'Create suppliers',
  },
  {
    key: 'suppliers.supplier.update',
    module: 'suppliers',
    resource: 'supplier',
    action: 'update',
    description: 'Update suppliers',
  },
  {
    key: 'suppliers.supplier.delete',
    module: 'suppliers',
    resource: 'supplier',
    action: 'delete',
    description: 'Soft-delete suppliers',
  },

  // BusinessFlow: Sales & Purchases & Reports
  {
    key: 'sales.order.view',
    module: 'sales',
    resource: 'order',
    action: 'view',
    description: 'View sales orders',
  },
  {
    key: 'sales.order.create',
    module: 'sales',
    resource: 'order',
    action: 'create',
    description: 'Create draft sales orders',
  },
  {
    key: 'sales.order.update',
    module: 'sales',
    resource: 'order',
    action: 'update',
    description: 'Update draft sales orders',
  },
  {
    key: 'sales.order.approve',
    module: 'sales',
    resource: 'order',
    action: 'approve',
    description: 'Confirm sales orders and reserve stock',
  },
  {
    key: 'sales.order.cancel',
    module: 'sales',
    resource: 'order',
    action: 'cancel',
    description: 'Cancel sales orders and release reservations',
  },
  {
    key: 'purchases.order.view',
    module: 'purchases',
    resource: 'order',
    action: 'view',
    description: 'View purchase orders',
  },
  {
    key: 'purchases.order.create',
    module: 'purchases',
    resource: 'order',
    action: 'create',
    description: 'Create draft purchase orders',
  },
  {
    key: 'purchases.order.update',
    module: 'purchases',
    resource: 'order',
    action: 'update',
    description: 'Update draft purchase orders',
  },
  {
    key: 'purchases.order.approve',
    module: 'purchases',
    resource: 'order',
    action: 'approve',
    description: 'Approve purchase orders',
  },
  {
    key: 'purchases.order.receive',
    module: 'purchases',
    resource: 'order',
    action: 'receive',
    description: 'Receive purchase order goods into warehouse inventory',
  },
  {
    key: 'purchases.order.cancel',
    module: 'purchases',
    resource: 'order',
    action: 'cancel',
    description: 'Cancel purchase orders',
  },
  {
    key: 'reports.businessflow.view',
    module: 'reports',
    resource: 'businessflow',
    action: 'view',
    description: 'View BusinessFlow KPI and operational reports',
  },

  // RoutePulse: Drivers, Vehicles, Deliveries & Reports
  {
    key: 'routepulse.driver.view',
    module: 'routepulse',
    resource: 'driver',
    action: 'view',
    description: 'View drivers',
  },
  {
    key: 'routepulse.driver.manage',
    module: 'routepulse',
    resource: 'driver',
    action: 'manage',
    description: 'Create, update, and deactivate drivers',
  },
  {
    key: 'routepulse.vehicle.view',
    module: 'routepulse',
    resource: 'vehicle',
    action: 'view',
    description: 'View vehicles',
  },
  {
    key: 'routepulse.vehicle.manage',
    module: 'routepulse',
    resource: 'vehicle',
    action: 'manage',
    description: 'Create, update, and deactivate vehicles',
  },
  {
    key: 'routepulse.delivery.view',
    module: 'routepulse',
    resource: 'delivery',
    action: 'view',
    description: 'View deliveries and proof of delivery',
  },
  {
    key: 'routepulse.delivery.create',
    module: 'routepulse',
    resource: 'delivery',
    action: 'create',
    description: 'Create deliveries from eligible sales orders',
  },
  {
    key: 'routepulse.delivery.assign',
    module: 'routepulse',
    resource: 'delivery',
    action: 'assign',
    description: 'Assign drivers and vehicles to deliveries',
  },
  {
    key: 'routepulse.delivery.update_status',
    module: 'routepulse',
    resource: 'delivery',
    action: 'update_status',
    description: 'Update delivery lifecycle status and submit proof of delivery',
  },
  {
    key: 'routepulse.delivery.cancel',
    module: 'routepulse',
    resource: 'delivery',
    action: 'cancel',
    description: 'Cancel deliveries',
  },
  {
    key: 'routepulse.report.view',
    module: 'routepulse',
    resource: 'report',
    action: 'view',
    description: 'View RoutePulse delivery reports',
  },
] as const;

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]['key'];

export const PERMISSIONS: readonly PermissionDefinition[] = PERMISSION_CATALOG;

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);
