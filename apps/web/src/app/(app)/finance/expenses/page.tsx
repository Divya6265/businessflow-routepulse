'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  formatMoneyDisplay,
  MAX_RECEIPT_FILE_BYTES,
  type AllowedReceiptMimeType,
  type ExpenseCategoryStatus,
  type ExpenseCategorySummary,
  type ExpenseStatus,
  type ExpenseSummary,
} from '@workspace/shared';
import {
  Button,
  ConfirmationDialog,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  FilterPanel,
  FormField,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  Textarea,
  useToast,
  type DataTableColumn,
} from '@workspace/ui';
import { ApiClientError } from '../../../../lib/api-client';
import {
  attachExpenseReceipt,
  deleteExpenseCategory,
  getExpense,
  listExpenseCategories,
  listExpenses,
  presignExpenseReceipt,
  recordExpense,
  uploadFileToPresignedUrl,
  voidExpense,
} from '../../../../lib/finance-api';
import { ExpenseCategoryDialog } from '../../../../modules/finance/expenses/expense-category-dialog';
import { ExpenseFormDialog } from '../../../../modules/finance/expenses/expense-form-dialog';
import { useAuth } from '../../../../providers/auth-provider';

type ExpensesTab = 'expenses' | 'categories';

const EXPENSE_STATUS_OPTIONS: Array<{ value: 'ALL' | ExpenseStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'RECORDED', label: 'Recorded' },
  { value: 'VOIDED', label: 'Voided' },
];

const CATEGORY_STATUS_OPTIONS: Array<{ value: 'ALL' | ExpenseCategoryStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];

const ALLOWED_RECEIPT_MIME_SET = new Set<string>(ALLOWED_RECEIPT_MIME_TYPES);
const RECEIPT_ACCEPT = ALLOWED_RECEIPT_MIME_TYPES.join(',');

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function FinanceExpensesPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const canViewExpenses = permissions.includes('finance.expense.view');
  const canCreateExpense = permissions.includes('finance.expense.create');
  const canUpdateExpense = permissions.includes('finance.expense.update');
  const canRecordExpense = permissions.includes('finance.expense.record');
  const canVoidExpense = permissions.includes('finance.expense.void');
  const canManageCategories = permissions.includes('finance.category.manage');

  const [activeTab, setActiveTab] = React.useState<ExpensesTab>('expenses');
  const expensesTabRef = React.useRef<HTMLButtonElement | null>(null);
  const categoriesTabRef = React.useRef<HTMLButtonElement | null>(null);

  // Expenses filters & pagination
  const [expenseSearch, setExpenseSearch] = React.useState('');
  const [expenseStatus, setExpenseStatus] = React.useState<'ALL' | ExpenseStatus>('ALL');
  const [expenseCategory, setExpenseCategory] = React.useState<string>('ALL');
  const [expenseFrom, setExpenseFrom] = React.useState('');
  const [expenseTo, setExpenseTo] = React.useState('');
  const [expensePage, setExpensePage] = React.useState(1);

  // Categories filters & pagination
  const [categorySearch, setCategorySearch] = React.useState('');
  const [categoryStatus, setCategoryStatus] = React.useState<'ALL' | ExpenseCategoryStatus>('ALL');
  const [categoryPage, setCategoryPage] = React.useState(1);

  // Dialog states
  const [expenseDialogOpen, setExpenseDialogOpen] = React.useState(false);
  const [editingExpense, setEditingExpense] = React.useState<ExpenseSummary | null>(null);
  const [recordingExpense, setRecordingExpense] = React.useState<ExpenseSummary | null>(null);

  const [voidingExpense, setVoidingExpense] = React.useState<ExpenseSummary | null>(null);
  const [voidReason, setVoidReason] = React.useState('');
  const [voidError, setVoidError] = React.useState<string | null>(null);

  const [categoryDialogOpen, setCategoryDialogOpen] = React.useState(false);
  const [editingCategory, setEditingCategory] = React.useState<ExpenseCategorySummary | null>(null);
  const [deletingCategory, setDeletingCategory] = React.useState<ExpenseCategorySummary | null>(
    null,
  );

  // Row receipt actions
  const rowFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const receiptUploadTargetIdRef = React.useRef<string | null>(null);
  const [uploadingReceiptId, setUploadingReceiptId] = React.useState<string | null>(null);
  const [downloadingReceiptId, setDownloadingReceiptId] = React.useState<string | null>(null);

  const categoryFilterQuery = useQuery({
    queryKey: ['finance-expense-categories', activeCompanyId, 'filter-options'],
    enabled: Boolean(activeCompanyId && canViewExpenses),
    queryFn: () => listExpenseCategories({ page: 1, limit: 100 }),
  });

  const categoryFilterOptions = React.useMemo(
    () => [
      { value: 'ALL', label: 'All categories' },
      ...(categoryFilterQuery.data?.data ?? []).map((cat) => ({
        value: cat.id,
        label: cat.status === 'INACTIVE' ? `${cat.name} (Inactive)` : cat.name,
      })),
    ],
    [categoryFilterQuery.data],
  );

  const expensesQuery = useQuery({
    queryKey: [
      'finance-expenses',
      activeCompanyId,
      expensePage,
      expenseSearch,
      expenseStatus,
      expenseCategory,
      expenseFrom,
      expenseTo,
    ],
    enabled: Boolean(activeCompanyId && canViewExpenses && activeTab === 'expenses'),
    queryFn: () =>
      listExpenses({
        page: expensePage,
        limit: 20,
        search: expenseSearch.trim() || undefined,
        status: expenseStatus === 'ALL' ? undefined : expenseStatus,
        categoryId: expenseCategory === 'ALL' ? undefined : expenseCategory,
        from: expenseFrom || undefined,
        to: expenseTo || undefined,
      }),
  });

  const categoriesQuery = useQuery({
    queryKey: [
      'finance-expense-categories',
      activeCompanyId,
      'list',
      categoryPage,
      categorySearch,
      categoryStatus,
    ],
    enabled: Boolean(activeCompanyId && canViewExpenses && activeTab === 'categories'),
    queryFn: () =>
      listExpenseCategories({
        page: categoryPage,
        limit: 20,
        search: categorySearch.trim() || undefined,
        status: categoryStatus === 'ALL' ? undefined : categoryStatus,
      }),
  });

  const recordExpenseMutation = useMutation({
    mutationFn: (id: string) => recordExpense(id),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
      toast({
        title: `Expense ${updated.expenseNumber} recorded`,
        variant: 'success',
      });
      setRecordingExpense(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to record expense',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const voidExpenseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string | null }) =>
      voidExpense(id, { reason }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
      toast({
        title: `Expense ${updated.expenseNumber} voided`,
        variant: 'success',
      });
      setVoidingExpense(null);
      setVoidReason('');
      setVoidError(null);
    },
    onError: (err) => {
      setVoidError(err instanceof Error ? err.message : 'Unable to void expense.');
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (id: string) => deleteExpenseCategory(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['finance-expense-categories'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
      toast({ title: 'Expense category deleted', variant: 'success' });
      setDeletingCategory(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to delete category',
        description:
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const attachReceiptMutation = useMutation({
    mutationFn: async ({ expenseId, file }: { expenseId: string; file: File }) => {
      const presign = await presignExpenseReceipt(expenseId, {
        fileName: file.name,
        mimeType: file.type as AllowedReceiptMimeType,
        fileSize: file.size,
      });
      await uploadFileToPresignedUrl(presign.uploadUrl, file);
      return attachExpenseReceipt(expenseId, { fileId: presign.fileId });
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
      toast({
        title: `Receipt attached to ${updated.expenseNumber}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      toast({
        title: 'Receipt upload failed',
        description: err instanceof Error ? err.message : 'Unable to upload receipt file.',
        variant: 'danger',
      });
    },
    onSettled: () => {
      setUploadingReceiptId(null);
    },
  });

  const handleOpenReceipt = React.useCallback(
    async (expenseId: string) => {
      if (downloadingReceiptId) {
        return;
      }
      setDownloadingReceiptId(expenseId);
      try {
        const detail = await getExpense(expenseId);
        const url = detail.receipt?.downloadUrl;
        if (!url || !isSafeHttpUrl(url)) {
          toast({
            title: 'Receipt unavailable',
            description: 'No downloadable receipt URL was returned for this expense.',
            variant: 'warning',
          });
          return;
        }
        const opened = window.open(url, '_blank', 'noopener,noreferrer');
        if (!opened) {
          toast({
            title: 'Popup blocked',
            description: 'Allow popups for this site to view or download the receipt.',
            variant: 'warning',
          });
        }
      } catch (err) {
        toast({
          title: 'Unable to load receipt',
          description: err instanceof Error ? err.message : 'Request failed.',
          variant: 'danger',
        });
      } finally {
        setDownloadingReceiptId(null);
      }
    },
    [downloadingReceiptId, toast],
  );

  const handleTriggerAttachReceipt = React.useCallback(
    (expenseId: string) => {
      if (uploadingReceiptId) {
        return;
      }
      receiptUploadTargetIdRef.current = expenseId;
      if (rowFileInputRef.current) {
        rowFileInputRef.current.value = '';
        rowFileInputRef.current.click();
      }
    },
    [uploadingReceiptId],
  );

  const handleRowFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    const expenseId = receiptUploadTargetIdRef.current;
    event.target.value = '';
    receiptUploadTargetIdRef.current = null;

    if (!file || !expenseId) {
      return;
    }
    if (!ALLOWED_RECEIPT_MIME_SET.has(file.type)) {
      toast({
        title: 'Unsupported file type',
        description: 'Upload a PNG, JPEG, WebP image, or PDF document.',
        variant: 'danger',
      });
      return;
    }
    if (file.size < 1 || file.size > MAX_RECEIPT_FILE_BYTES) {
      toast({
        title: 'Invalid file size',
        description: 'Receipt file size must be between 1 byte and 10 MB.',
        variant: 'danger',
      });
      return;
    }

    setUploadingReceiptId(expenseId);
    attachReceiptMutation.mutate({ expenseId, file });
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    event.preventDefault();
    const nextTab: ExpensesTab =
      event.key === 'Home'
        ? 'expenses'
        : event.key === 'End'
          ? 'categories'
          : activeTab === 'expenses'
            ? 'categories'
            : 'expenses';
    setActiveTab(nextTab);
    if (nextTab === 'expenses') {
      expensesTabRef.current?.focus();
    } else {
      categoriesTabRef.current?.focus();
    }
  };

  const expenseColumns: DataTableColumn<ExpenseSummary>[] = [
    {
      key: 'expenseNumber',
      header: 'Expense #',
      render: (row) => (
        <span className="font-mono text-sm font-medium text-text-primary">{row.expenseNumber}</span>
      ),
    },
    {
      key: 'expenseDate',
      header: 'Date',
      render: (row) => <span className="whitespace-nowrap">{row.expenseDate}</span>,
    },
    {
      key: 'vendorName',
      header: 'Vendor',
      render: (row) => <span className="font-medium text-text-primary">{row.vendorName}</span>,
    },
    {
      key: 'categoryName',
      header: 'Category',
      render: (row) => <span className="text-text-secondary">{row.categoryName}</span>,
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <span className="block max-w-[220px] truncate text-text-secondary" title={row.description}>
          {row.description}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (row) => (
        <span className="whitespace-nowrap font-medium text-text-primary">
          {formatMoneyDisplay(row.amount)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'receipt',
      header: 'Receipt',
      render: (row) => {
        if (row.receiptFileId) {
          return (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloadingReceiptId === row.id}
              onClick={() => void handleOpenReceipt(row.id)}
            >
              {downloadingReceiptId === row.id ? 'Loading...' : 'View / Download'}
            </Button>
          );
        }
        if (row.status !== 'VOIDED' && canUpdateExpense) {
          return (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={uploadingReceiptId !== null}
              onClick={() => handleTriggerAttachReceipt(row.id)}
            >
              {uploadingReceiptId === row.id ? 'Uploading...' : 'Attach Receipt'}
            </Button>
          );
        }
        return <span className="text-text-secondary">—</span>;
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => {
        const showEdit = row.status === 'DRAFT' && canUpdateExpense;
        const showRecord = row.status === 'DRAFT' && canRecordExpense;
        const showVoid = (row.status === 'DRAFT' || row.status === 'RECORDED') && canVoidExpense;

        if (!showEdit && !showRecord && !showVoid) {
          return <span className="text-text-secondary">—</span>;
        }

        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {showEdit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingExpense(row);
                  setExpenseDialogOpen(true);
                }}
              >
                Edit
              </Button>
            ) : null}
            {showRecord ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setRecordingExpense(row)}
              >
                Record
              </Button>
            ) : null}
            {showVoid ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setVoidingExpense(row);
                  setVoidReason('');
                  setVoidError(null);
                }}
              >
                Void
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const categoryColumns: DataTableColumn<ExpenseCategorySummary>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (row) => <span className="font-medium text-text-primary">{row.name}</span>,
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <span className="text-text-secondary">{row.description?.trim() ? row.description : '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    ...(canManageCategories
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: ExpenseCategorySummary) => (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingCategory(row);
                    setCategoryDialogOpen(true);
                  }}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeletingCategory(row)}
                >
                  Delete
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  if (!canViewExpenses) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Expenses & Categories"
          description="Track operating expenses, attach receipts, and organize expense categories."
        />
        <ErrorState
          title="Restricted access"
          message="You do not have permission to view finance expenses."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses & Categories"
        description="Track operating expenses, attach receipts, and organize expense categories."
        actions={
          activeTab === 'expenses' ? (
            <PermissionGuard userPermissions={permissions} required="finance.expense.create">
              <Button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setExpenseDialogOpen(true);
                }}
              >
                New Expense
              </Button>
            </PermissionGuard>
          ) : (
            <PermissionGuard userPermissions={permissions} required="finance.category.manage">
              <Button
                type="button"
                onClick={() => {
                  setEditingCategory(null);
                  setCategoryDialogOpen(true);
                }}
              >
                New Category
              </Button>
            </PermissionGuard>
          )
        }
      />

      <div
        role="tablist"
        aria-label="Expense sections"
        onKeyDown={handleTabKeyDown}
        className="flex gap-2 border-b border-border"
      >
        <button
          ref={expensesTabRef}
          id="tab-expenses"
          type="button"
          role="tab"
          aria-selected={activeTab === 'expenses'}
          aria-controls="panel-expenses"
          tabIndex={activeTab === 'expenses' ? 0 : -1}
          onClick={() => setActiveTab('expenses')}
          className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            activeTab === 'expenses'
              ? 'border-primary text-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          Expenses
        </button>
        <button
          ref={categoriesTabRef}
          id="tab-categories"
          type="button"
          role="tab"
          aria-selected={activeTab === 'categories'}
          aria-controls="panel-categories"
          tabIndex={activeTab === 'categories' ? 0 : -1}
          onClick={() => setActiveTab('categories')}
          className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            activeTab === 'categories'
              ? 'border-primary text-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          Categories
        </button>
      </div>

      {activeTab === 'expenses' ? (
        <div
          id="panel-expenses"
          role="tabpanel"
          aria-labelledby="tab-expenses"
          className="space-y-4"
        >
          <FilterPanel>
            <SearchInput
              value={expenseSearch}
              onChange={(val) => {
                setExpenseSearch(val);
                setExpensePage(1);
              }}
              placeholder="Search expense #, vendor, or description..."
              className="w-full sm:w-72"
            />
            <SelectInput
              aria-label="Filter expenses by status"
              value={expenseStatus}
              onValueChange={(val) => {
                setExpenseStatus(val as 'ALL' | ExpenseStatus);
                setExpensePage(1);
              }}
              options={EXPENSE_STATUS_OPTIONS}
              className="w-full sm:w-44"
            />
            <SelectInput
              aria-label="Filter expenses by category"
              value={expenseCategory}
              onValueChange={(val) => {
                setExpenseCategory(val);
                setExpensePage(1);
              }}
              options={categoryFilterOptions}
              className="w-full sm:w-52"
            />
            <div className="flex flex-wrap items-center gap-2">
              <DatePicker
                aria-label="From date"
                value={expenseFrom}
                max={expenseTo || undefined}
                onChange={(e) => {
                  setExpenseFrom(e.target.value);
                  setExpensePage(1);
                }}
                className="w-40"
              />
              <span className="text-xs text-text-secondary">to</span>
              <DatePicker
                aria-label="To date"
                value={expenseTo}
                min={expenseFrom || undefined}
                onChange={(e) => {
                  setExpenseTo(e.target.value);
                  setExpensePage(1);
                }}
                className="w-40"
              />
              {expenseFrom || expenseTo ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setExpenseFrom('');
                    setExpenseTo('');
                    setExpensePage(1);
                  }}
                >
                  Clear dates
                </Button>
              ) : null}
            </div>
          </FilterPanel>

          <DataTable
            columns={expenseColumns}
            data={expensesQuery.data?.data ?? []}
            rowKey={(row) => row.id}
            isLoading={expensesQuery.isLoading || !activeCompanyId}
            error={
              expensesQuery.isError
                ? expensesQuery.error instanceof Error
                  ? expensesQuery.error.message
                  : 'Failed to load expenses.'
                : null
            }
            onRetry={() => void expensesQuery.refetch()}
            emptyState={
              <EmptyState
                title="No expenses found"
                description="Log operating expenses and attach receipts to track them in your Profit & Loss summary."
                action={
                  canCreateExpense ? (
                    <Button
                      type="button"
                      onClick={() => {
                        setEditingExpense(null);
                        setExpenseDialogOpen(true);
                      }}
                    >
                      New Expense
                    </Button>
                  ) : undefined
                }
              />
            }
          />

          {expensesQuery.data?.meta ? (
            <Pagination
              page={expensesQuery.data.meta.page}
              totalPages={expensesQuery.data.meta.totalPages}
              total={expensesQuery.data.meta.total}
              limit={expensesQuery.data.meta.limit}
              onPageChange={setExpensePage}
            />
          ) : null}
        </div>
      ) : (
        <div
          id="panel-categories"
          role="tabpanel"
          aria-labelledby="tab-categories"
          className="space-y-4"
        >
          <FilterPanel>
            <SearchInput
              value={categorySearch}
              onChange={(val) => {
                setCategorySearch(val);
                setCategoryPage(1);
              }}
              placeholder="Search category name or description..."
              className="w-full sm:w-80"
            />
            <SelectInput
              aria-label="Filter categories by status"
              value={categoryStatus}
              onValueChange={(val) => {
                setCategoryStatus(val as 'ALL' | ExpenseCategoryStatus);
                setCategoryPage(1);
              }}
              options={CATEGORY_STATUS_OPTIONS}
              className="w-full sm:w-44"
            />
          </FilterPanel>

          <DataTable
            columns={categoryColumns}
            data={categoriesQuery.data?.data ?? []}
            rowKey={(row) => row.id}
            isLoading={categoriesQuery.isLoading || !activeCompanyId}
            error={
              categoriesQuery.isError
                ? categoriesQuery.error instanceof Error
                  ? categoriesQuery.error.message
                  : 'Failed to load expense categories.'
                : null
            }
            onRetry={() => void categoriesQuery.refetch()}
            emptyState={
              <EmptyState
                title="No expense categories found"
                description="Create expense categories to organize operating costs and P&L breakdowns."
                action={
                  canManageCategories ? (
                    <Button
                      type="button"
                      onClick={() => {
                        setEditingCategory(null);
                        setCategoryDialogOpen(true);
                      }}
                    >
                      New Category
                    </Button>
                  ) : undefined
                }
              />
            }
          />

          {categoriesQuery.data?.meta ? (
            <Pagination
              page={categoriesQuery.data.meta.page}
              totalPages={categoriesQuery.data.meta.totalPages}
              total={categoriesQuery.data.meta.total}
              limit={categoriesQuery.data.meta.limit}
              onPageChange={setCategoryPage}
            />
          ) : null}
        </div>
      )}

      {/* Hidden shared file input for row-level Attach Receipt action */}
      <input
        ref={rowFileInputRef}
        type="file"
        accept={RECEIPT_ACCEPT}
        className="sr-only"
        aria-label="Upload expense receipt"
        tabIndex={-1}
        onChange={handleRowFileChange}
      />

      <ExpenseFormDialog
        open={expenseDialogOpen}
        onOpenChange={(open) => {
          setExpenseDialogOpen(open);
          if (!open) {
            setEditingExpense(null);
          }
        }}
        expense={editingExpense}
      />

      <ExpenseCategoryDialog
        open={categoryDialogOpen}
        onOpenChange={(open) => {
          setCategoryDialogOpen(open);
          if (!open) {
            setEditingCategory(null);
          }
        }}
        category={editingCategory}
      />

      <ConfirmationDialog
        open={Boolean(recordingExpense)}
        onOpenChange={(open) => {
          if (!open && !recordExpenseMutation.isPending) {
            setRecordingExpense(null);
          }
        }}
        title="Record expense?"
        description={`Expense "${recordingExpense?.expenseNumber ?? ''}" (${recordingExpense ? formatMoneyDisplay(recordingExpense.amount) : ''}) will move from DRAFT to RECORDED and be included in Profit & Loss totals.`}
        confirmLabel="Record expense"
        isLoading={recordExpenseMutation.isPending}
        onConfirm={() => {
          if (recordingExpense) {
            recordExpenseMutation.mutate(recordingExpense.id);
          }
        }}
      />

      <Dialog
        open={Boolean(voidingExpense)}
        onOpenChange={(open) => {
          if (!open && !voidExpenseMutation.isPending) {
            setVoidingExpense(null);
            setVoidReason('');
            setVoidError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Void expense</DialogTitle>
            <DialogDescription>
              Expense <span className="font-mono">{voidingExpense?.expenseNumber ?? ''}</span> will
              be marked VOIDED and excluded from Profit &amp; Loss totals.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!voidingExpense || voidExpenseMutation.isPending) {
                return;
              }
              setVoidError(null);
              const trimmed = voidReason.trim();
              voidExpenseMutation.mutate({
                id: voidingExpense.id,
                reason: trimmed ? trimmed : null,
              });
            }}
            className="space-y-4"
          >
            {voidError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                {voidError}
              </div>
            ) : null}

            <FormField id="void-expense-reason" label="Reason (optional)">
              <Textarea
                id="void-expense-reason"
                maxLength={500}
                placeholder="Explain why this expense is being voided..."
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                disabled={voidExpenseMutation.isPending}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setVoidingExpense(null);
                  setVoidReason('');
                  setVoidError(null);
                }}
                disabled={voidExpenseMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={voidExpenseMutation.isPending}>
                {voidExpenseMutation.isPending ? 'Voiding...' : 'Void expense'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deletingCategory)}
        onOpenChange={(open) => {
          if (!open && !deleteCategoryMutation.isPending) {
            setDeletingCategory(null);
          }
        }}
        title="Delete expense category?"
        description={`"${deletingCategory?.name ?? ''}" will be deactivated and removed from active selection. Existing expenses referencing this category will keep their historical label.`}
        confirmLabel="Delete category"
        variant="danger"
        isLoading={deleteCategoryMutation.isPending}
        onConfirm={() => {
          if (deletingCategory) {
            deleteCategoryMutation.mutate(deletingCategory.id);
          }
        }}
      />
    </div>
  );
}
