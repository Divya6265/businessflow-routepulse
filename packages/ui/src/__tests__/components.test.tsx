import * as React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ConfirmationDialog,
  DataTable,
  DatePicker,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  PermissionGuard,
  Sidebar,
  StatusBadge,
  TenantSwitcher,
  Textarea,
} from '../index';

describe('@workspace/ui components and layouts', () => {
  it('wires FormField label, hint, and error accessibility attributes', () => {
    render(
      <FormField id="company-name" label="Company Name" hint="Shown on invoices" error="Name is required" required>
        <Input placeholder="Acme Corp" />
      </FormField>,
    );

    const input = screen.getByLabelText(/Company Name/i);
    expect(input).toHaveAttribute('id', 'company-name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toContain('company-name-hint');
    expect(input.getAttribute('aria-describedby')).toContain('company-name-error');
    expect(screen.getByRole('alert')).toHaveTextContent('Name is required');
  });

  it('renders StatusBadge with semantic classes and explicit status label text', () => {
    render(
      <div>
        <StatusBadge status="DELIVERED" />
        <StatusBadge status="PENDING" />
        <StatusBadge status="CANCELLED" />
      </div>,
    );

    const delivered = screen.getByText('DELIVERED');
    expect(delivered.className).toContain('text-success');

    const pending = screen.getByText('PENDING');
    expect(pending.className).toContain('text-warning');

    const cancelled = screen.getByText('CANCELLED');
    expect(cancelled.className).toContain('text-danger');
  });

  it('handles ConfirmationDialog confirm and cancel/Escape without accidental confirm', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <ConfirmationDialog
        open
        onOpenChange={onOpenChange}
        title="Revoke access"
        description="This removes member access immediately."
        confirmLabel="Revoke"
        variant="danger"
        onConfirm={onConfirm}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();

    rerender(
      <ConfirmationDialog
        open
        onOpenChange={onOpenChange}
        title="Revoke access"
        description="This removes member access immediately."
        confirmLabel="Revoke"
        variant="danger"
        onConfirm={onConfirm}
      />,
    );

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('supports DataTable sorting and Pagination page changes', async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    const onPageChange = vi.fn();

    render(
      <div>
        <DataTable
          columns={[
            { key: 'name', header: 'Name', sortable: true, render: (row) => row.name },
            { key: 'status', header: 'Status', render: (row) => <StatusBadge status={row.status} /> },
          ]}
          data={[
            { id: '1', name: 'Alpha', status: 'ACTIVE' },
            { id: '2', name: 'Beta', status: 'SUSPENDED' },
          ]}
          rowKey={(row) => row.id}
          sortBy="name"
          order="asc"
          onSortChange={onSortChange}
        />
        <Pagination page={2} limit={10} total={30} totalPages={3} onPageChange={onPageChange} />
      </div>,
    );

    await user.click(screen.getByRole('button', { name: /Name/i }));
    expect(onSortChange).toHaveBeenCalledWith('name', 'desc');

    await user.click(screen.getByRole('button', { name: /Next/i }));
    expect(onPageChange).toHaveBeenCalledWith(3);

    await user.click(screen.getByRole('button', { name: /Previous/i }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it('enforces PermissionGuard all/any gating with optional fallback', () => {
    render(
      <div>
        <PermissionGuard
          userPermissions={['users.membership.view']}
          required="users.membership.manage"
          fallback={<span>Access restricted</span>}
        >
          <button type="button">Invite member</button>
        </PermissionGuard>
        <PermissionGuard
          userPermissions={['audit.log.view']}
          required={['users.membership.manage', 'audit.log.view']}
          mode="any"
        >
          <span>Audit link</span>
        </PermissionGuard>
      </div>,
    );

    expect(screen.queryByRole('button', { name: 'Invite member' })).not.toBeInTheDocument();
    expect(screen.getByText('Access restricted')).toBeInTheDocument();
    expect(screen.getByText('Audit link')).toBeInTheDocument();
  });

  it('allows switching active company via TenantSwitcher', async () => {
    const user = userEvent.setup();
    const onSelectCompany = vi.fn();

    render(
      <TenantSwitcher
        companies={[
          { id: 'comp-a', name: 'Alpha Trade', slug: 'alpha-trade' },
          { id: 'comp-b', name: 'Beta Logistics', slug: 'beta-logistics' },
        ]}
        activeCompanyId="comp-a"
        onSelectCompany={onSelectCompany}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Switch active company/i });
    expect(trigger).toHaveTextContent('Alpha Trade');

    await user.click(trigger);
    await user.click(await screen.findByText('Beta Logistics'));
    expect(onSelectCompany).toHaveBeenCalledWith('comp-b');
  });

  it('renders EmptyState, LoadingState, and ErrorState with retry action', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    render(
      <div>
        <EmptyState title="No members yet" description="Invite your first teammate." />
        <LoadingState rows={2} label="Loading records" />
        <ErrorState message="Failed to load audit logs" onRetry={onRetry} />
      </div>,
    );

    expect(screen.getByText('No members yet')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading records' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('closes Sidebar mobile drawer on Escape key press and filters nav items by permission', async () => {
    const user = userEvent.setup();
    const onMobileOpenChange = vi.fn();

    render(
      <Sidebar
        mobileOpen
        onMobileOpenChange={onMobileOpenChange}
        currentPath="/dashboard"
        userPermissions={['settings.company.view']}
        groups={[
          {
            id: 'core',
            label: 'Core',
            items: [
              { id: 'dashboard', label: 'Dashboard', href: '/dashboard' },
              {
                id: 'company',
                label: 'Company Profile',
                href: '/settings/company',
                requiredPermissions: 'settings.company.view',
              },
              {
                id: 'audit',
                label: 'Audit Logs',
                href: '/audit-logs',
                requiredPermissions: 'audit.log.view',
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getAllByText('Company Profile').length).toBeGreaterThan(0);
    expect(screen.queryByText('Audit Logs')).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(onMobileOpenChange).toHaveBeenCalledWith(false);
  });

  it('supports collapsible Sidebar groups with active-path auto-expand and permission hiding', async () => {
    const user = userEvent.setup();

    render(
      <Sidebar
        currentPath="/businessflow/sales-orders"
        userPermissions={['sales.order.view']}
        groups={[
          {
            id: 'bf-catalog',
            label: 'Catalog',
            collapsible: true,
            defaultOpen: false,
            items: [
              {
                id: 'products',
                label: 'Products',
                href: '/businessflow/products',
                requiredPermissions: 'products.product.view',
              },
            ],
          },
          {
            id: 'bf-orders',
            label: 'Orders',
            collapsible: true,
            defaultOpen: false,
            items: [
              {
                id: 'sales-orders',
                label: 'Sales Orders',
                href: '/businessflow/sales-orders',
                requiredPermissions: 'sales.order.view',
              },
            ],
          },
        ]}
      />,
    );

    // Group with zero authorized items is hidden
    expect(screen.queryByRole('button', { name: 'Catalog' })).not.toBeInTheDocument();

    // Group matching currentPath auto-expands
    const ordersToggle = screen.getByRole('button', { name: 'Orders' });
    expect(ordersToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Sales Orders' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(ordersToggle);
    expect(ordersToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Sales Orders' })).not.toBeInTheDocument();
  });

  it('renders DatePicker and Textarea with error accessibility attributes', async () => {
    const user = userEvent.setup();
    const onDateChange = vi.fn();

    render(
      <div>
        <FormField id="order-date" label="Order Date" error="Date required">
          <DatePicker hasError onChange={onDateChange} />
        </FormField>
        <FormField id="order-notes" label="Notes" error="Too short">
          <Textarea hasError placeholder="Delivery instructions" />
        </FormField>
      </div>,
    );

    const dateInput = screen.getByLabelText(/Order Date/i);
    expect(dateInput).toHaveAttribute('type', 'date');
    expect(dateInput).toHaveAttribute('aria-invalid', 'true');
    await user.type(dateInput, '2026-12-15');
    expect(onDateChange).toHaveBeenCalled();

    const notesInput = screen.getByLabelText(/Notes/i);
    expect(notesInput.tagName).toBe('TEXTAREA');
    expect(notesInput).toHaveAttribute('aria-invalid', 'true');
  });
});
