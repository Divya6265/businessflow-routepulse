'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AuditLogItem } from '@workspace/shared';
import {
  Badge,
  DataTable,
  EmptyState,
  FilterPanel,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  type DataTableColumn,
} from '@workspace/ui';
import { apiRequestPaginated } from '@/lib/api-client';
import { useAuth } from '@/providers/auth-provider';

export default function AuditLogsPage() {
  const { activeCompanyId } = useAuth();
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [actionFilter, setActionFilter] = React.useState('');
  const [entityTypeFilter, setEntityTypeFilter] = React.useState('');
  const [order, setOrder] = React.useState<'asc' | 'desc'>('desc');

  const auditQuery = useQuery({
    queryKey: ['audit-logs', activeCompanyId, page, search, actionFilter, entityTypeFilter, order],
    enabled: Boolean(activeCompanyId),
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        sortBy: 'created_at',
        order,
      });
      if (search.trim()) {
        params.set('search', search.trim());
      }
      if (actionFilter.trim()) {
        params.set('action', actionFilter.trim());
      }
      if (entityTypeFilter.trim()) {
        params.set('entityType', entityTypeFilter.trim());
      }
      return apiRequestPaginated<AuditLogItem>(
        `/companies/${activeCompanyId}/audit-logs?${params.toString()}`,
      );
    },
  });

  const columns: DataTableColumn<AuditLogItem>[] = [
    {
      key: 'created_at',
      header: 'Timestamp',
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-text-secondary">
          {new Date(row.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => <Badge variant="primary">{row.action}</Badge>,
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <div>
          <p className="text-sm font-medium text-text-primary">{row.userName ?? 'System'}</p>
          {row.userEmail ? (
            <p className="text-xs text-text-secondary">{row.userEmail}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'entity',
      header: 'Target',
      render: (row) => (
        <span className="text-xs text-text-secondary">
          {row.entityType} {row.entityId ? `(${row.entityId})` : ''}
        </span>
      ),
    },
  ];

  const hasFilters = Boolean(search || actionFilter || entityTypeFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Append-only security and operational history scoped to your active company."
      />

      <FilterPanel
        hasActiveFilters={hasFilters}
        onReset={() => {
          setSearch('');
          setActionFilter('');
          setEntityTypeFilter('');
          setPage(1);
        }}
      >
        <SearchInput
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          placeholder="Search action or entity..."
          className="w-full max-w-xs"
        />
        <Input
          aria-label="Filter by exact action"
          placeholder="Action (e.g. company.updated)"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          className="w-56"
        />
        <Input
          aria-label="Filter by entity type"
          placeholder="Entity type (e.g. company)"
          value={entityTypeFilter}
          onChange={(e) => {
            setEntityTypeFilter(e.target.value);
            setPage(1);
          }}
          className="w-48"
        />
      </FilterPanel>

      <DataTable
        columns={columns}
        data={auditQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        sortBy="created_at"
        order={order}
        onSortChange={(_sortBy, nextOrder) => {
          setOrder(nextOrder);
          setPage(1);
        }}
        isLoading={auditQuery.isLoading || !activeCompanyId}
        error={
          auditQuery.isError
            ? auditQuery.error instanceof Error
              ? auditQuery.error.message
              : 'Failed to load audit logs.'
            : null
        }
        onRetry={() => void auditQuery.refetch()}
        emptyState={
          <EmptyState
            title="No audit logs found"
            description="No audited events match the current filters for this company."
          />
        }
      />

      {auditQuery.data ? (
        <Pagination
          page={auditQuery.data.meta.page}
          limit={auditQuery.data.meta.limit}
          total={auditQuery.data.meta.total}
          totalPages={auditQuery.data.meta.totalPages}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
