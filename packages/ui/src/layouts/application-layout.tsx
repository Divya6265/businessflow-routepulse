'use client';

import * as React from 'react';
import { Breadcrumbs, type BreadcrumbItem } from './page-header';
import { Sidebar, type SidebarNavGroup } from './sidebar';
import { Topbar, type TopbarUser } from './topbar';

export interface ApplicationLayoutProps {
  navGroups: readonly SidebarNavGroup[];
  currentPath: string;
  userPermissions: readonly string[];
  onNavigate?: (href: string) => void;
  breadcrumbs?: readonly BreadcrumbItem[];
  tenantSwitcherSlot?: React.ReactNode;
  user?: TopbarUser | null;
  onNavigateSettings?: () => void;
  onLogout?: () => void;
  brandSlot?: React.ReactNode;
  sidebarFooterSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function ApplicationLayout({
  navGroups,
  currentPath,
  userPermissions,
  onNavigate,
  breadcrumbs = [],
  tenantSwitcherSlot,
  user,
  onNavigateSettings,
  onLogout,
  brandSlot,
  sidebarFooterSlot,
  children,
}: ApplicationLayoutProps) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <div className="flex min-h-screen bg-background text-text-primary">
      <Sidebar
        groups={navGroups}
        currentPath={currentPath}
        userPermissions={userPermissions}
        onNavigate={onNavigate}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        mobileOpen={mobileOpen}
        onMobileOpenChange={setMobileOpen}
        brandSlot={brandSlot}
        footerSlot={sidebarFooterSlot}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          tenantSwitcherSlot={tenantSwitcherSlot}
          leftSlot={
            breadcrumbs.length > 0 ? (
              <Breadcrumbs items={breadcrumbs} onNavigate={onNavigate} />
            ) : undefined
          }
          user={user}
          onNavigateSettings={onNavigateSettings}
          onLogout={onLogout}
        />

        <main className="flex-1 p-4 lg:p-6">
          {breadcrumbs.length > 0 ? (
            <div className="mb-3 sm:hidden">
              <Breadcrumbs items={breadcrumbs} onNavigate={onNavigate} />
            </div>
          ) : null}
          <div className="mx-auto max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
