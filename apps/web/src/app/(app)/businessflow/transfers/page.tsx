'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { InventoryTransferSummary } from '@workspace/shared';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FilterPanel,
  LoadingState,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type DataTableColumn,
} from '@workspace/ui';
import { getTransfer, listTransfers, listWarehouses } from '../../../../lib/businessflow-api';
import { CreateTransferDialog } from '../../../../modules/businessflow/inventory/create-transfer-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function TransfersPage() {
  const { activeCompanyId, permissions } = useAuth();
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedTransferId, setSelectedTransferId] = React.useState<string | null>(null);

  const warehousesQuery = useQuery({
    queryKey: ['bf-warehouses', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listWarehouses({ page: 1, limit: 100 }),
  });

  const transfersQuery = useQuery({
    queryKey: ['bf-transfers', activeCompanyId, page, search],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listTransfers({
        page,
        limit: 20,
        search: search.trim() || undefined,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['bf-transfer', selectedTransferId],
    enabled: Boolean(activeCompanyId && selectedTransferId),
    queryFn: () => getTransfer(selectedTransferId!),
  });

  const columns: DataTableColumn<InventoryTransferSummary>[] = [
    {
      key: 'route',
      header: 'Transfer Route',
      render: (row) => (
        <span className="font-medium text-text-primary">
          {row.sourceWarehouseName} → {row.destinationWarehouseName}
        </span>
      ),
    },
    {
      key: 'summary',
      header: 'Items / Units',
      render: (row) => `${row.itemCount} line(s) • ${row.totalQuantity} units`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'createdAt',
      header: 'Created At',
      render: (row) => new Date(row.createdAt).toLocaleString(),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSelectedTransferId(row.id)}
        >
          View
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Transfers"
        description="Transfer stock atomically between warehouses with full movement traceability."
        actions={
          <PermissionGuard userPermissions={permissions} required="inventory.stock.transfer">
            <Button type="button" onClick={() => setCreateOpen(true)}>
              + New Transfer
            </Button>
          </PermissionGuard>
        }
      />

      <FilterPanel>
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search notes or warehouse..."
          className="w-full sm:w-72"
        />
      </FilterPanel>

      <DataTable
        columns={columns}
        data={transfersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={transfersQuery.isLoading || !activeCompanyId}
        error={
          transfersQuery.isError
            ? transfersQuery.error instanceof Error
              ? transfersQuery.error.message
              : 'Failed to load transfers.'
            : null
        }
        onRetry={() => void transfersQuery.refetch()}
        emptyState={
          <EmptyState
            title="No stock transfers found"
            description="Create a transfer to move inventory between warehouses."
          />
        }
      />

      {transfersQuery.data?.meta ? (
        <Pagination
          page={transfersQuery.data.meta.page}
          totalPages={transfersQuery.data.meta.totalPages}
          total={transfersQuery.data.meta.total}
          limit={transfersQuery.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <CreateTransferDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        warehouses={warehousesQuery.data?.data ?? []}
      />

      <Dialog
        open={Boolean(selectedTransferId)}
        onOpenChange={(open) => {
          if (!open) setSelectedTransferId(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Transfer Details</DialogTitle>
            <DialogDescription>
              {detailQuery.data
                ? `${detailQuery.data.sourceWarehouseName} → ${detailQuery.data.destinationWarehouseName}`
                : 'Loading transfer line items...'}
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isLoading ? (
            <LoadingState rows={3} label="Loading transfer..." />
          ) : detailQuery.data ? (
            <div className="space-y-4">
              {detailQuery.data.notes ? (
                <p className="text-sm text-text-secondary">{detailQuery.data.notes}</p>
              ) : null}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product / Variant</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Quantity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detailQuery.data.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        {item.productName} — {item.variantName}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                      <TableCell className="font-medium">{item.quantity}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedTransferId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
