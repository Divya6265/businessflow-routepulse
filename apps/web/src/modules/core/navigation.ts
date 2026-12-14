import * as React from 'react';
import {
  Activity,
  Building2,
  ClipboardList,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  Truck,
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
    items: [
      {
        id: 'bf-products',
        label: 'Products & Variants',
        href: '/products',
        icon: React.createElement(Package, { className: 'h-4 w-4', 'aria-hidden': true }),
        badge: 'Phase 2',
        disabled: true,
      },
      {
        id: 'bf-inventory',
        label: 'Inventory & Warehouses',
        href: '/inventory',
        icon: React.createElement(Warehouse, { className: 'h-4 w-4', 'aria-hidden': true }),
        badge: 'Phase 2',
        disabled: true,
      },
      {
        id: 'bf-orders',
        label: 'Sales & Purchases',
        href: '/orders',
        icon: React.createElement(ShoppingCart, { className: 'h-4 w-4', 'aria-hidden': true }),
        badge: 'Phase 2',
        disabled: true,
      },
    ],
  },
  {
    id: 'routepulse',
    label: 'RoutePulse',
    items: [
      {
        id: 'rp-fleet',
        label: 'Drivers & Vehicles',
        href: '/routepulse/fleet',
        icon: React.createElement(Truck, { className: 'h-4 w-4', 'aria-hidden': true }),
        badge: 'Phase 3',
        disabled: true,
      },
      {
        id: 'rp-deliveries',
        label: 'Deliveries',
        href: '/routepulse/deliveries',
        icon: React.createElement(Activity, { className: 'h-4 w-4', 'aria-hidden': true }),
        badge: 'Phase 3',
        disabled: true,
      },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/company/profile': 'Company Profile',
  '/team': 'Team & Roles',
  '/audit-logs': 'Audit Logs',
  '/settings/profile': 'Account Settings',
};

export function getBreadcrumbsForPath(pathname: string): BreadcrumbItem[] {
  const title = ROUTE_TITLES[pathname];
  if (!title || pathname === '/dashboard') {
    return [{ label: 'Core Platform' }, { label: 'Dashboard' }];
  }
  return [
    { label: 'Core Platform', href: '/dashboard' },
    { label: title },
  ];
}
