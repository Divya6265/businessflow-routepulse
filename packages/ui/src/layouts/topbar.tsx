'use client';

import * as React from 'react';
import { LogOut, Menu, Moon, Settings, Sun, User } from 'lucide-react';
import { Button } from '../components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu';
import { useTheme } from '../themes/theme-provider';

export interface TopbarUser {
  name: string;
  email: string;
}

export interface TopbarProps {
  onOpenMobileMenu?: () => void;
  leftSlot?: React.ReactNode;
  tenantSwitcherSlot?: React.ReactNode;
  user?: TopbarUser | null;
  onNavigateSettings?: () => void;
  onLogout?: () => void;
}

export function Topbar({
  onOpenMobileMenu,
  leftSlot,
  tenantSwitcherSlot,
  user,
  onNavigateSettings,
  onLogout,
}: TopbarProps) {
  const { resolvedTheme, toggleTheme } = useTheme();

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        {onOpenMobileMenu ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Open navigation menu"
            onClick={onOpenMobileMenu}
            className="lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </Button>
        ) : null}
        {tenantSwitcherSlot}
        {leftSlot ? <div className="hidden min-w-0 sm:block">{leftSlot}</div> : null}
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={toggleTheme}
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>

        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="gap-2">
                <User className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                <span className="max-w-32 truncate">{user.name}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <p className="truncate text-sm font-medium text-text-primary">{user.name}</p>
                <p className="truncate text-xs font-normal text-text-secondary">{user.email}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {onNavigateSettings ? (
                <DropdownMenuItem onSelect={onNavigateSettings}>
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  <span>Account settings</span>
                </DropdownMenuItem>
              ) : null}
              {onLogout ? (
                <DropdownMenuItem onSelect={onLogout} className="text-danger focus:text-danger">
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  );
}
