'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  InventoryBalanceSummary,
  StockMovementSummary,
  StockMovementType,
  WarehouseSummary,
} from '@workspace/shared';
import {
  Badge,
  Button,
  ConfirmationDialog,
  DataTable,
  DatePicker,
  EmptyState,
  FilterPanel,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@workspace/ui';
import {
  deleteWarehouse,
  listInventory,
  listStockMovements,
  listWarehouses,
} from '../../../../lib/businessflow-api';
import { StockAdjustmentDialog } from '../../../../modules/businessflow/inventory/stock-adjustment-dialog';
import { WarehouseDialog } from '../../../../modules/businessflow/inventory/warehouse-dialog';
import { useAuth } from '../../../../providers/auth-provider';

type InventoryTab = 'balances' | 'movements' | 'warehouses';

export default function InventoryPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const canViewStock = permissions.includes('inventory.stock.view');
  const canViewWarehouses = permissions.includes('inventory.warehouse.view');

  const [activeTab, setActiveTab] = React.useState<InventoryTab>(
    canViewStock ? 'balances' : 'warehouses',
  );
  const userPickedTabRef = React.useRef(false);

  React.useEffect(() => {
    if (userPickedTabRef.current) {
      return;
    }
    if (canViewStock && activeTab !== 'balances') {
      setActiveTab('balances');
    } else if (!canViewStock && canViewWarehouses && activeTab !== 'warehouses') {
      setActiveTab('warehouses');
    }
  }, [canViewStock, canViewWarehouses, activeTab]);

  // Balances state
  const [balSearch, setBalSearch] = React.useState('');
  const [balWarehouse, setBalWarehouse] = React.useState('ALL');
  const [lowStockOnly, setLowStockOnly] = React.useState<'ALL' | 'LOW'>('ALL');
  const [balPage, setBalPage] = React.useState(1);

  // Movements state
  const [movWarehouse, setMovWarehouse] = React.useState('ALL');
  const [movType, setMovType] = React.useState<'ALL' | StockMovementType>('ALL');
  const [movFrom, setMovFrom] = React.useState('');
  const [movTo, setMovTo] = React.useState('');
  const [movPage, setMovPage] = React.useState(1);

  // Dialogs
  const [adjustOpen, setAdjustOpen] = React.useState(false);
  const [warehouseDialogOpen, setWarehouseDialogOpen] = React.useState(false);
  const [editingWarehouse, setEditingWarehouse] = React.useState<WarehouseSummary | null>(null);
  const [deletingWarehouse, setDeletingWarehouse] = React.useState<WarehouseSummary | null>(null);

  const warehousesQuery = useQuery({
    queryKey: ['bf-warehouses', activeCompanyId],
    enabled: Boolean(activeCompanyId && canViewWarehouses),
    queryFn: () => listWarehouses({ page: 1, limit: 100 }),
  });

  const inventoryQuery = useQuery({
    queryKey: ['bf-inventory', activeCompanyId, balPage, balSearch, balWarehouse, lowStockOnly],
    enabled: Boolean(activeCompanyId && canViewStock && activeTab === 'balances'),
    queryFn: () =>
      listInventory({
        page: balPage,
        limit: 20,
        search: balSearch.trim() || undefined,
        warehouseId: balWarehouse === 'ALL' ? undefined : balWarehouse,
        lowStock: lowStockOnly === 'LOW' ? true : undefined,
      }),
  });

  const movementsQuery = useQuery({
    queryKey: ['bf-stock-movements', activeCompanyId, movPage, movWarehouse, movType, movFrom, movTo],
    enabled: Boolean(activeCompanyId && canViewStock && activeTab === 'movements'),
    queryFn: () =>
      listStockMovements({
        page: movPage,
        limit: 20,
        warehouseId: movWarehouse === 'ALL' ? undefined : movWarehouse,
        movementType: movType === 'ALL' ? undefined : movType,
        from: movFrom ? new Date(`${movFrom}T00:00:00.000Z`).toISOString() : undefined,
        to: movTo ? new Date(`${movTo}T23:59:59.999Z`).toISOString() : undefined,
      }),
  });

  const deleteWarehouseMutation = useMutation({
    mutationFn: (id: string) => deleteWarehouse(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-warehouses'] });
      toast({ title: 'Warehouse deleted', variant: 'success' });
      setDeletingWarehouse(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to delete warehouse',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const warehouses = React.useMemo(() => warehousesQuery.data?.data ?? [], [warehousesQuery.data]);
  const warehouseFilterOptions = React.useMemo(
    () => [
      { value: 'ALL', label: 'All warehouses' },
      ...warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` })),
    ],
    [warehouses],
  );

  const balanceColumns: DataTableColumn<InventoryBalanceSummary>[] = [
    {
      key: 'product',
      header: 'Product / Variant',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">
            {row.productName} — {row.variantName}
          </p>
          <p className="font-mono text-xs text-text-secondary">{row.sku}</p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      render: (row) => `${row.warehouseName} (${row.warehouseCode})`,
    },
    {
      key: 'onHand',
      header: 'On Hand',
      render: (row) => row.quantityOnHand,
    },
    {
      key: 'reserved',
      header: 'Reserved',
      render: (row) => row.quantityReserved,
    },
    {
      key: 'available',
      header: 'Available',
      render: (row) => <span className="font-semibold text-text-primary">{row.quantityAvailable}</span>,
    },
    {
      key: 'health',
      header: 'Stock Health',
      render: (row) =>
        row.quantityAvailable <= 0 ? (
          <Badge variant="danger">Out of Stock</Badge>
        ) : row.quantityAvailable <= 10 ? (
          <Badge variant="warning">Low Stock</Badge>
        ) : (
          <Badge variant="success">In Stock</Badge>
        ),
    },
  ];

  const movementColumns: DataTableColumn<StockMovementSummary>[] = [
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (row) => new Date(row.createdAt).toLocaleString(),
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => <Badge variant="neutral">{row.movementType}</Badge>,
    },
    {
      key: 'quantity',
      header: 'Qty',
      render: (row) => (
        <span className={row.quantity >= 0 ? 'font-medium text-success' : 'font-medium text-danger'}>
          {row.quantity > 0 ? `+${row.quantity}` : row.quantity}
        </span>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      render: (row) => row.warehouseName,
    },
    {
      key: 'sku',
      header: 'Product / SKU',
      render: (row) => (
        <div>
          <p className="text-sm text-text-primary">{row.productName}</p>
          <p className="font-mono text-xs text-text-secondary">{row.sku}</p>
        </div>
      ),
    },
    {
      key: 'ref',
      header: 'Reference',
      render: (row) => row.referenceType ?? '—',
    },
    {
      key: 'notes',
      header: 'Notes',
      render: (row) => (
        <span className="block max-w-xs truncate text-xs text-text-secondary">
          {row.notes ?? '—'}
        </span>
      ),
    },
  ];

  const warehouseColumns: DataTableColumn<WarehouseSummary>[] = [
    {
      key: 'name',
      header: 'Warehouse',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.name}</p>
          <p className="font-mono text-xs text-text-secondary">{row.code}</p>
        </div>
      ),
    },
    {
      key: 'address',
      header: 'Address',
      render: (row) => row.address ?? '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2">
          <PermissionGuard userPermissions={permissions} required="inventory.warehouse.update">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingWarehouse(row);
                setWarehouseDialogOpen(true);
              }}
            >
              Edit
            </Button>
          </PermissionGuard>
          <PermissionGuard userPermissions={permissions} required="inventory.warehouse.delete">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeletingWarehouse(row)}
            >
              Delete
            </Button>
          </PermissionGuard>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Warehouses & Inventory"
        description="Track on-hand, reserved, and available stock across warehouses with an auditable movement ledger."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PermissionGuard userPermissions={permissions} required="inventory.stock.adjust">
              <Button type="button" variant="outline" onClick={() => setAdjustOpen(true)}>
                + Adjust Stock
              </Button>
            </PermissionGuard>
            <PermissionGuard userPermissions={permissions} required="inventory.warehouse.create">
              <Button
                type="button"
                onClick={() => {
                  setEditingWarehouse(null);
                  setWarehouseDialogOpen(true);
                }}
              >
                + New Warehouse
              </Button>
            </PermissionGuard>
          </div>
        }
      />

      <div role="tablist" aria-label="Inventory sections" className="flex gap-2 border-b border-border">
        {canViewStock ? (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'balances'}
              onClick={() => {
                userPickedTabRef.current = true;
                setActiveTab('balances');
              }}
              className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === 'balances'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Stock Balances
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'movements'}
              onClick={() => {
                userPickedTabRef.current = true;
                setActiveTab('movements');
              }}
              className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === 'movements'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Stock Movements
            </button>
          </>
        ) : null}
        {canViewWarehouses ? (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'warehouses'}
            onClick={() => {
              userPickedTabRef.current = true;
              setActiveTab('warehouses');
            }}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === 'warehouses'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            Warehouses
          </button>
        ) : null}
      </div>

      {activeTab === 'balances' && canViewStock ? (
        <div className="space-y-4">
          <FilterPanel>
            <SearchInput
              value={balSearch}
              onChange={(val) => {
                setBalSearch(val);
                setBalPage(1);
              }}
              placeholder="Search product or SKU..."
              className="w-full sm:w-72"
            />
            <SelectInput
              aria-label="Filter by warehouse"
              value={balWarehouse}
              onValueChange={(val) => {
                setBalWarehouse(val);
                setBalPage(1);
              }}
              options={warehouseFilterOptions}
              className="w-full sm:w-52"
            />
            <SelectInput
              aria-label="Filter stock health"
              value={lowStockOnly}
              onValueChange={(val) => {
                setLowStockOnly(val as 'ALL' | 'LOW');
                setBalPage(1);
              }}
              options={[
                { value: 'ALL', label: 'All stock levels' },
                { value: 'LOW', label: 'Low / out of stock' },
              ]}
              className="w-full sm:w-48"
            />
          </FilterPanel>

          <DataTable
            columns={balanceColumns}
            data={inventoryQuery.data?.data ?? []}
            rowKey={(row) => row.id}
            isLoading={inventoryQuery.isLoading || !activeCompanyId}
            error={
              inventoryQuery.isError
                ? inventoryQuery.error instanceof Error
                  ? inventoryQuery.error.message
                  : 'Failed to load inventory.'
                : null
            }
            onRetry={() => void inventoryQuery.refetch()}
            emptyState={
              <EmptyState
                title="No inventory records"
                description="Record a stock adjustment or receive a purchase order to populate balances."
              />
            }
          />

          {inventoryQuery.data?.meta ? (
            <Pagination
              page={inventoryQuery.data.meta.page}
              totalPages={inventoryQuery.data.meta.totalPages}
              total={inventoryQuery.data.meta.total}
              limit={inventoryQuery.data.meta.limit}
              onPageChange={setBalPage}
            />
          ) : null}
        </div>
      ) : null}

      {activeTab === 'movements' && canViewStock ? (
        <div className="space-y-4">
          <FilterPanel>
            <SelectInput
              aria-label="Filter movements by warehouse"
              value={movWarehouse}
              onValueChange={(val) => {
                setMovWarehouse(val);
                setMovPage(1);
              }}
              options={warehouseFilterOptions}
              className="w-full sm:w-52"
            />
            <SelectInput
              aria-label="Filter by movement type"
              value={movType}
              onValueChange={(val) => {
                setMovType(val as 'ALL' | StockMovementType);
                setMovPage(1);
              }}
              options={[
                { value: 'ALL', label: 'All types' },
                { value: 'ADJUSTMENT', label: 'Adjustment' },
                { value: 'PURCHASE_RECEIPT', label: 'Purchase Receipt' },
                { value: 'RESERVATION', label: 'Reservation' },
                { value: 'RELEASE', label: 'Release' },
                { value: 'TRANSFER_OUT', label: 'Transfer Out' },
                { value: 'TRANSFER_IN', label: 'Transfer In' },
              ]}
              className="w-full sm:w-48"
            />
            <DatePicker
              aria-label="From date"
              value={movFrom}
              onChange={(e) => {
                setMovFrom(e.target.value);
                setMovPage(1);
              }}
              className="w-full sm:w-40"
            />
            <DatePicker
              aria-label="To date"
              value={movTo}
              onChange={(e) => {
                setMovTo(e.target.value);
                setMovPage(1);
              }}
              className="w-full sm:w-40"
            />
          </FilterPanel>

          <DataTable
            columns={movementColumns}
            data={movementsQuery.data?.data ?? []}
            rowKey={(row) => row.id}
            isLoading={movementsQuery.isLoading || !activeCompanyId}
            error={
              movementsQuery.isError
                ? movementsQuery.error instanceof Error
                  ? movementsQuery.error.message
                  : 'Failed to load stock movements.'
                : null
            }
            onRetry={() => void movementsQuery.refetch()}
            emptyState={
              <EmptyState
                title="No stock movements found"
                description="Auditable ledger entries will appear as stock changes occur."
              />
            }
          />

          {movementsQuery.data?.meta ? (
            <Pagination
              page={movementsQuery.data.meta.page}
              totalPages={movementsQuery.data.meta.totalPages}
              total={movementsQuery.data.meta.total}
              limit={movementsQuery.data.meta.limit}
              onPageChange={setMovPage}
            />
          ) : null}
        </div>
      ) : null}

      {activeTab === 'warehouses' && canViewWarehouses ? (
        <DataTable
          columns={warehouseColumns}
          data={warehouses}
          rowKey={(row) => row.id}
          isLoading={warehousesQuery.isLoading || !activeCompanyId}
          error={
            warehousesQuery.isError
              ? warehousesQuery.error instanceof Error
                ? warehousesQuery.error.message
                : 'Failed to load warehouses.'
              : null
          }
          onRetry={() => void warehousesQuery.refetch()}
          emptyState={
            <EmptyState
              title="No warehouses found"
              description="Create your first warehouse to begin tracking inventory."
            />
          }
        />
      ) : null}

      <StockAdjustmentDialog
        open={adjustOpen}
        onOpenChange={setAdjustOpen}
        warehouses={warehouses}
      />

      <WarehouseDialog
        open={warehouseDialogOpen}
        onOpenChange={setWarehouseDialogOpen}
        warehouse={editingWarehouse}
      />

      <ConfirmationDialog
        open={Boolean(deletingWarehouse)}
        onOpenChange={(open) => {
          if (!open) setDeletingWarehouse(null);
        }}
        title="Delete warehouse?"
        description={`"${deletingWarehouse?.name ?? ''}" cannot be deleted if it holds active stock or open orders.`}
        confirmLabel="Delete warehouse"
        variant="danger"
        isLoading={deleteWarehouseMutation.isPending}
        onConfirm={() => {
          if (deletingWarehouse) {
            deleteWarehouseMutation.mutate(deletingWarehouse.id);
          }
        }}
      />
    </div>
  );
}
