'use client';

import * as React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { hasRequiredPermissions } from '../components/permission-guard';
import { Badge } from '../components/badge';
import { cn } from '../lib/utils';

export interface SidebarNavItem {
  id: string;
  label: string;
  href: string;
  icon?: React.ReactNode;
  requiredPermissions?: string | readonly string[];
  badge?: string;
  disabled?: boolean;
}

export interface SidebarNavGroup {
  id: string;
  label: string;
  items: readonly SidebarNavItem[];
  collapsible?: boolean;
  defaultOpen?: boolean;
}

export interface SidebarProps {
  groups: readonly SidebarNavGroup[];
  currentPath: string;
  userPermissions: readonly string[];
  onNavigate?: (href: string) => void;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  brandSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
}

export function Sidebar({
  groups,
  currentPath,
  userPermissions,
  onNavigate,
  collapsed = false,
  onCollapsedChange,
  mobileOpen = false,
  onMobileOpenChange,
  brandSlot,
  footerSlot,
}: SidebarProps) {
  React.useEffect(() => {
    if (!mobileOpen || !onMobileOpenChange) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onMobileOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onMobileOpenChange]);

  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          !item.requiredPermissions ||
          hasRequiredPermissions(userPermissions, item.requiredPermissions, 'any'),
      ),
    }))
    .filter((group) => group.items.length > 0);

  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const group of groups) {
      const hasActiveItem = group.items.some(
        (item) =>
          !item.disabled &&
          (currentPath === item.href || currentPath.startsWith(`${item.href}/`)),
      );
      initial[group.id] = hasActiveItem || (group.defaultOpen ?? true);
    }
    return initial;
  });

  React.useEffect(() => {
    setOpenGroups((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const group of groups) {
        const hasActiveItem = group.items.some(
          (item) =>
            !item.disabled &&
            (currentPath === item.href || currentPath.startsWith(`${item.href}/`)),
        );
        if (hasActiveItem && next[group.id] !== true) {
          next[group.id] = true;
          changed = true;
        } else if (next[group.id] === undefined) {
          next[group.id] = group.defaultOpen ?? true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [currentPath, groups]);

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupId]: !(prev[groupId] ?? true),
    }));
  };

  const renderNav = (isCollapsed: boolean, closeMobileOnClick: boolean) => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-border px-4">
        {!isCollapsed ? (
          <div className="truncate font-semibold text-text-primary">
            {brandSlot ?? 'BusinessFlow'}
          </div>
        ) : (
          <div className="mx-auto font-bold text-primary">BF</div>
        )}
        {closeMobileOnClick && onMobileOpenChange ? (
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => onMobileOpenChange(false)}
            className="rounded-[var(--radius-control)] p-1.5 text-text-secondary hover:bg-background hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : onCollapsedChange ? (
          <button
            type="button"
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => onCollapsedChange(!isCollapsed)}
            className="hidden rounded-[var(--radius-control)] p-1.5 text-text-secondary hover:bg-background hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:inline-flex"
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-5 overflow-y-auto p-3">
        {visibleGroups.map((group) => {
          const isGroupOpen = !group.collapsible || isCollapsed || (openGroups[group.id] ?? true);
          const listId = `sidebar-group-${group.id}-${closeMobileOnClick ? 'mobile' : 'desktop'}`;

          return (
            <div key={group.id} className="space-y-1">
              {!isCollapsed ? (
                group.collapsible ? (
                  <button
                    type="button"
                    aria-expanded={isGroupOpen}
                    aria-controls={listId}
                    onClick={() => toggleGroup(group.id)}
                    className="flex w-full items-center justify-between rounded-[var(--radius-control)] px-2.5 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary transition-colors hover:bg-background hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span>{group.label}</span>
                    {isGroupOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <p className="px-2.5 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    {group.label}
                  </p>
                )
              ) : null}
              {isGroupOpen ? (
                <ul id={listId} className="space-y-1">
                  {group.items.map((item) => {
                    const isActive =
                      currentPath === item.href || currentPath.startsWith(`${item.href}/`);

                    if (item.disabled) {
                      return (
                        <li key={item.id}>
                          <span
                            aria-disabled="true"
                            className={cn(
                              'flex cursor-not-allowed items-center justify-between gap-2 rounded-[var(--radius-input)] px-2.5 py-2 text-sm text-text-secondary opacity-60',
                              isCollapsed && 'justify-center',
                            )}
                          >
                            <span className="flex items-center gap-2.5 truncate">
                              {item.icon}
                              {!isCollapsed ? <span className="truncate">{item.label}</span> : null}
                            </span>
                            {!isCollapsed && item.badge ? (
                              <Badge variant="neutral" className="text-[10px]">
                                {item.badge}
                              </Badge>
                            ) : null}
                          </span>
                        </li>
                      );
                    }

                    return (
                      <li key={item.id}>
                        <a
                          href={item.href}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={(event) => {
                            if (onNavigate) {
                              event.preventDefault();
                              onNavigate(item.href);
                            }
                            if (closeMobileOnClick && onMobileOpenChange) {
                              onMobileOpenChange(false);
                            }
                          }}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-[var(--radius-input)] px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                            isActive
                              ? 'bg-primary-tint text-primary'
                              : 'text-text-secondary hover:bg-background hover:text-text-primary',
                            isCollapsed && 'justify-center',
                          )}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            {item.icon}
                            {!isCollapsed ? <span className="truncate">{item.label}</span> : null}
                          </span>
                          {!isCollapsed && item.badge ? (
                            <Badge variant="primary" className="text-[10px]">
                              {item.badge}
                            </Badge>
                          ) : null}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
      </nav>

      {footerSlot && !isCollapsed ? (
        <div className="border-t border-border p-3">{footerSlot}</div>
      ) : null}
    </div>
  );

  return (
    <>
      <aside
        aria-label="Desktop sidebar"
        className={cn(
          'hidden shrink-0 border-r border-border bg-surface transition-[width] duration-150 lg:block',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        {renderNav(collapsed, false)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <div
            className="fixed inset-0 bg-text-primary/40"
            onClick={() => onMobileOpenChange?.(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 border-r border-border bg-surface shadow-xl">
            {renderNav(false, true)}
          </aside>
        </div>
      ) : null}
    </>
  );
}
