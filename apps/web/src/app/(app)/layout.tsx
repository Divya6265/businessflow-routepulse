'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ApplicationLayout, LoadingState, TenantSwitcher } from '@workspace/ui';
import { CORE_NAV_GROUPS, getBreadcrumbsForPath } from '../../modules/core/navigation';
import { NotificationsBell } from '../../modules/core/notifications-bell';
import { useAuth } from '../../providers/auth-provider';

export default function AuthenticatedAppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    activeCompanyId,
    memberships,
    permissions,
    isLoading,
    isAuthenticated,
    switchCompany,
    logout,
  } = useAuth();

  React.useEffect(() => {
    if (isLoading) {
      return;
    }
    if (!isAuthenticated) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname || '/dashboard')}`);
      return;
    }
    if (memberships.length === 0) {
      router.replace('/onboarding/company');
      return;
    }
    if (!activeCompanyId && memberships[0]) {
      void switchCompany(memberships[0].companyId);
    }
  }, [isLoading, isAuthenticated, memberships, activeCompanyId, pathname, router, switchCompany]);

  if (isLoading || !isAuthenticated || memberships.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md">
          <LoadingState rows={4} label="Loading workspace..." />
        </div>
      </div>
    );
  }

  const companies = memberships.map((m) => ({
    id: m.companyId,
    name: m.companyName,
    slug: m.companySlug,
  }));

  return (
    <ApplicationLayout
      navGroups={CORE_NAV_GROUPS}
      currentPath={pathname}
      userPermissions={permissions}
      onNavigate={(href) => router.push(href)}
      breadcrumbs={getBreadcrumbsForPath(pathname)}
      brandSlot={
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span>BusinessFlow</span>
          <span className="rounded bg-primary-tint px-1.5 py-0.5 text-[10px] text-primary">
            +RoutePulse
          </span>
        </span>
      }
      tenantSwitcherSlot={
        <div className="flex items-center gap-2">
          <TenantSwitcher
            companies={companies}
            activeCompanyId={activeCompanyId}
            onSelectCompany={(companyId) => void switchCompany(companyId)}
            onCreateCompany={() => router.push('/onboarding/company')}
          />
          <NotificationsBell />
        </div>
      }
      user={user ? { name: user.name, email: user.email } : null}
      onNavigateSettings={() => router.push('/settings/profile')}
      onLogout={() => {
        void logout().then(() => router.replace('/login'));
      }}
    >
      {children}
    </ApplicationLayout>
  );
}
