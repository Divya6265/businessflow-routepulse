import * as React from 'react';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  Building2,
  ClipboardList,
  CreditCard,
  DollarSign,
  Factory,
  FileText,
  FolderTree,
  LayoutDashboard,
  MapPin,
  Navigation,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserCheck,
  Users,
  Warehouse,
} from 'lucide-react';
import type { BreadcrumbItem, SidebarNavGroup } from '@workspace/ui';

export const CORE_NAV_GROUPS: readonly SidebarNavGroup[] = [
  {
    id: 'core',
    label: 'Core Platform',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        href: '/dashboard',
        icon: React.createElement(LayoutDashboard, { className: 'h-4 w-4', 'aria-hidden': true }),
      },
      {
        id: 'company-profile',
        label: 'Company Profile',
        href: '/company/profile',
        icon: React.createElement(Building2, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'settings.company.view',
      },
      {
        id: 'team',
        label: 'Team & Roles',
        href: '/team',
        icon: React.createElement(Users, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'users.membership.view',
      },
      {
        id: 'audit-logs',
        label: 'Audit Logs',
        href: '/audit-logs',
        icon: React.createElement(ClipboardList, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'audit.log.view',
      },
      {
        id: 'billing',
        label: 'Billing & Plans',
        href: '/billing',
        icon: React.createElement(CreditCard, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'billing.subscription.view',
      },
      {
        id: 'notifications',
        label: 'Notifications',
        href: '/notifications',
        icon: React.createElement(Bell, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'notifications.notification.view',
      },
      {
        id: 'settings',
        label: 'Settings',
        href: '/settings/profile',
        icon: React.createElement(Settings, { className: 'h-4 w-4', 'aria-hidden': true }),
      },
    ],
  },
  {
    id: 'businessflow',
    label: 'BusinessFlow',
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id: 'bf-categories',
        label: 'Categories',
        href: '/businessflow/categories',
        icon: React.createElement(FolderTree, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'products.category.view',
      },
      {
        id: 'bf-products',
        label: 'Products & Variants',
        href: '/businessflow/products',
        icon: React.createElement(Package, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'products.product.view',
      },
      {
        id: 'bf-inventory',
        label: 'Warehouses & Inventory',
        href: '/businessflow/inventory',
        icon: React.createElement(Warehouse, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: ['inventory.warehouse.view', 'inventory.stock.view'],
      },
      {
        id: 'bf-transfers',
        label: 'Stock Transfers',
        href: '/businessflow/transfers',
        icon: React.createElement(ArrowLeftRight, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'inventory.stock.view',
      },
      {
        id: 'bf-customers',
        label: 'Customers',
        href: '/businessflow/customers',
        icon: React.createElement(UserCheck, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'customers.customer.view',
      },
      {
        id: 'bf-suppliers',
        label: 'Suppliers',
        href: '/businessflow/suppliers',
        icon: React.createElement(Factory, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'suppliers.supplier.view',
      },
      {
        id: 'bf-purchase-orders',
        label: 'Purchase Orders',
        href: '/businessflow/purchase-orders',
        icon: React.createElement(ShoppingBag, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'purchases.order.view',
      },
      {
        id: 'bf-sales-orders',
        label: 'Sales Orders',
        href: '/businessflow/sales-orders',
        icon: React.createElement(ShoppingCart, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'sales.order.view',
      },
      {
        id: 'bf-returns',
        label: 'Returns (RMA)',
        href: '/businessflow/returns',
        icon: React.createElement(RotateCcw, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'sales.return.view',
      },
    ],
  },
  {
    id: 'routepulse',
    label: 'RoutePulse',
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id: 'rp-fleet',
        label: 'Drivers & Vehicles',
        href: '/routepulse/fleet',
        icon: React.createElement(Truck, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: ['routepulse.driver.view', 'routepulse.vehicle.view'],
      },
      {
        id: 'rp-routes',
        label: 'Routes',
        href: '/routepulse/routes',
        icon: React.createElement(MapPin, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'routepulse.route.view',
      },
      {
        id: 'rp-deliveries',
        label: 'Deliveries',
        href: '/routepulse/deliveries',
        icon: React.createElement(Activity, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'routepulse.delivery.view',
      },
      {
        id: 'rp-tracking',
        label: 'Live Tracking',
        href: '/routepulse/tracking',
        icon: React.createElement(Navigation, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'routepulse.tracking.view',
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id: 'fin-overview',
        label: 'Overview & P&L',
        href: '/finance',
        icon: React.createElement(DollarSign, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'finance.report.view',
      },
      {
        id: 'fin-invoices',
        label: 'Invoices',
        href: '/finance/invoices',
        icon: React.createElement(FileText, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'finance.invoice.view',
      },
      {
        id: 'fin-expenses',
        label: 'Expenses',
        href: '/finance/expenses',
        icon: React.createElement(Receipt, { className: 'h-4 w-4', 'aria-hidden': true }),
        requiredPermissions: 'finance.expense.view',
      },
    ],
  },
];

const CORE_ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/company/profile': 'Company Profile',
  '/team': 'Team & Roles',
  '/audit-logs': 'Audit Logs',
  '/billing': 'Billing & Plans',
  '/notifications': 'Notifications',
  '/settings/profile': 'Account Settings',
};

const BUSINESSFLOW_ROUTE_TITLES: Record<string, string> = {
  '/businessflow/categories': 'Categories',
  '/businessflow/products': 'Products & Variants',
  '/businessflow/inventory': 'Warehouses & Inventory',
  '/businessflow/transfers': 'Stock Transfers',
  '/businessflow/customers': 'Customers',
  '/businessflow/suppliers': 'Suppliers',
  '/businessflow/purchase-orders': 'Purchase Orders',
  '/businessflow/sales-orders': 'Sales Orders',
  '/businessflow/returns': 'Returns (RMA)',
};

const ROUTEPULSE_ROUTE_TITLES: Record<string, string> = {
  '/routepulse/fleet': 'Drivers & Vehicles',
  '/routepulse/routes': 'Routes',
  '/routepulse/deliveries': 'Deliveries',
  '/routepulse/tracking': 'Live Tracking',
};

const FINANCE_ROUTE_TITLES: Record<string, string> = {
  '/finance': 'Overview & P&L',
  '/finance/invoices': 'Invoices',
  '/finance/expenses': 'Expenses',
};

export function getBreadcrumbsForPath(pathname: string): BreadcrumbItem[] {
  const finTitle = FINANCE_ROUTE_TITLES[pathname];
  if (finTitle) {
    return [{ label: 'Finance', href: '/finance' }, { label: finTitle }];
  }

  if (pathname.startsWith('/finance/invoices/')) {
    return [
      { label: 'Finance', href: '/finance' },
      { label: 'Invoices', href: '/finance/invoices' },
      { label: 'Invoice Details' },
    ];
  }

  const rpTitle = ROUTEPULSE_ROUTE_TITLES[pathname];
  if (rpTitle) {
    return [{ label: 'RoutePulse', href: '/routepulse/deliveries' }, { label: rpTitle }];
  }

  if (pathname.startsWith('/routepulse/routes/')) {
    return [
      { label: 'RoutePulse', href: '/routepulse/routes' },
      { label: 'Routes', href: '/routepulse/routes' },
      { label: 'Route Details' },
    ];
  }

  if (pathname.startsWith('/routepulse/deliveries/')) {
    return [
      { label: 'RoutePulse', href: '/routepulse/deliveries' },
      { label: 'Deliveries', href: '/routepulse/deliveries' },
      { label: 'Delivery Details' },
    ];
  }

  const bfTitle = BUSINESSFLOW_ROUTE_TITLES[pathname];
  if (bfTitle) {
    return [{ label: 'BusinessFlow', href: '/businessflow/products' }, { label: bfTitle }];
  }

  if (pathname.startsWith('/businessflow/products/')) {
    return [
      { label: 'BusinessFlow', href: '/businessflow/products' },
      { label: 'Products & Variants', href: '/businessflow/products' },
      { label: 'Product Details' },
    ];
  }

  if (pathname.startsWith('/businessflow/purchase-orders/')) {
    return [
      { label: 'BusinessFlow', href: '/businessflow/products' },
      { label: 'Purchase Orders', href: '/businessflow/purchase-orders' },
      { label: 'Purchase Order Details' },
    ];
  }

  if (pathname.startsWith('/businessflow/returns/')) {
    return [
      { label: 'BusinessFlow', href: '/businessflow/returns' },
      { label: 'Returns (RMA)', href: '/businessflow/returns' },
      { label: 'Return Details' },
    ];
  }

  if (pathname.startsWith('/businessflow/sales-orders/')) {
    return [
      { label: 'BusinessFlow', href: '/businessflow/products' },
      { label: 'Sales Orders', href: '/businessflow/sales-orders' },
      { label: 'Sales Order Details' },
    ];
  }

  const coreTitle = CORE_ROUTE_TITLES[pathname];
  if (!coreTitle || pathname === '/dashboard') {
    return [{ label: 'Core Platform' }, { label: 'Dashboard' }];
  }
  return [{ label: 'Core Platform', href: '/dashboard' }, { label: coreTitle }];
}
