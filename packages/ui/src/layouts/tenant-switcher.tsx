'use client';

import { Building2, Check, ChevronsUpDown, Plus } from 'lucide-react';
import { Button } from '../components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu';
import { cn } from '../lib/utils';

export interface TenantSwitcherCompany {
  id: string;
  name: string;
  slug: string;
}

export interface TenantSwitcherProps {
  companies: readonly TenantSwitcherCompany[];
  activeCompanyId: string | null;
  onSelectCompany: (companyId: string) => void;
  onCreateCompany?: () => void;
  disabled?: boolean;
  className?: string;
}

export function TenantSwitcher({
  companies,
  activeCompanyId,
  onSelectCompany,
  onCreateCompany,
  disabled = false,
  className,
}: TenantSwitcherProps) {
  const activeCompany = companies.find((company) => company.id === activeCompanyId) ?? null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label="Switch active company"
          className={cn('max-w-64 justify-between gap-2', className)}
        >
          <span className="flex items-center gap-2 truncate">
            <Building2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">
              {activeCompany ? activeCompany.name : 'Select company'}
            </span>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Authorized companies</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {companies.length === 0 ? (
          <div className="px-2.5 py-2 text-xs text-text-secondary">No companies available</div>
        ) : (
          companies.map((company) => {
            const isSelected = company.id === activeCompanyId;
            return (
              <DropdownMenuItem
                key={company.id}
                onSelect={() => {
                  if (!isSelected) {
                    onSelectCompany(company.id);
                  }
                }}
                className="justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-text-primary">{company.name}</p>
                  <p className="truncate text-xs text-text-secondary">{company.slug}</p>
                </div>
                {isSelected ? (
                  <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                ) : null}
              </DropdownMenuItem>
            );
          })
        )}
        {onCreateCompany ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onCreateCompany}>
              <Plus className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Create new company</span>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
