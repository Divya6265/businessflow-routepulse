'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  InvoiceDateSchema,
  MAX_RECEIPT_FILE_BYTES,
  normalizeMoneyString,
  PositiveMoneyStringSchema,
  type AllowedReceiptMimeType,
  type CreateExpenseInput,
  type ExpenseDetail,
  type ExpenseSummary,
  type UpdateExpenseInput,
} from '@workspace/shared';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  SelectInput,
  Textarea,
  useToast,
} from '@workspace/ui';
import { ApiClientError } from '../../../lib/api-client';
import {
  attachExpenseReceipt,
  createExpense,
  listExpenseCategories,
  presignExpenseReceipt,
  updateExpense,
  uploadFileToPresignedUrl,
} from '../../../lib/finance-api';
import { useAuth } from '../../../providers/auth-provider';

export interface ExpenseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expense?: ExpenseSummary | ExpenseDetail | null;
}

type ExpenseFieldErrors = Partial<
  Record<
    'categoryId' | 'vendorName' | 'description' | 'amount' | 'expenseDate' | 'reference' | 'notes' | 'receipt',
    string
  >
>;

interface SaveExpenseResult {
  expense: ExpenseDetail;
  receiptUploadError?: string;
}

const ALLOWED_RECEIPT_MIME_SET = new Set<string>(ALLOWED_RECEIPT_MIME_TYPES);
const RECEIPT_ACCEPT = ALLOWED_RECEIPT_MIME_TYPES.join(',');

function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateReceiptFile(file: File): string | null {
  if (!ALLOWED_RECEIPT_MIME_SET.has(file.type)) {
    return 'Unsupported file type. Upload a PNG, JPEG, WebP image, or PDF document.';
  }
  if (file.size < 1 || file.size > MAX_RECEIPT_FILE_BYTES) {
    return 'Receipt file size must be between 1 byte and 10 MB.';
  }
  return null;
}

function extractFieldErrors(error: ApiClientError): ExpenseFieldErrors {
  const mapped: ExpenseFieldErrors = {};
  for (const detail of error.details) {
    if (!detail.field) {
      continue;
    }
    const key = detail.field as keyof ExpenseFieldErrors;
    if (
      key === 'categoryId' ||
      key === 'vendorName' ||
      key === 'description' ||
      key === 'amount' ||
      key === 'expenseDate' ||
      key === 'reference' ||
      key === 'notes'
    ) {
      mapped[key] = detail.message;
    }
  }
  return mapped;
}

export function ExpenseFormDialog({ open, onOpenChange, expense }: ExpenseFormDialogProps) {
  const isEditing = Boolean(expense);
  const { activeCompanyId } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const wasOpenRef = React.useRef(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [categoryId, setCategoryId] = React.useState('');
  const [vendorName, setVendorName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [expenseDate, setExpenseDate] = React.useState(todayUtcIsoDate);
  const [reference, setReference] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [stepLabel, setStepLabel] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<ExpenseFieldErrors>({});

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setCategoryId(expense?.categoryId ?? '');
      setVendorName(expense?.vendorName ?? '');
      setDescription(expense?.description ?? '');
      setAmount(expense?.amount ?? '');
      setExpenseDate(expense?.expenseDate ?? todayUtcIsoDate());
      setReference(expense?.reference ?? '');
      setNotes(expense?.notes ?? '');
      setSelectedFile(null);
      setStepLabel(null);
      setSubmitError(null);
      setFieldErrors({});
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
    wasOpenRef.current = open;
  }, [open, expense]);

  const categoriesQuery = useQuery({
    queryKey: ['finance-expense-categories', activeCompanyId, 'active-select'],
    enabled: Boolean(open && activeCompanyId),
    queryFn: () => listExpenseCategories({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const categoryOptions = React.useMemo(() => {
    const activeOptions = (categoriesQuery.data?.data ?? []).map((cat) => ({
      value: cat.id,
      label: cat.name,
    }));
    if (expense && !activeOptions.some((opt) => opt.value === expense.categoryId)) {
      return [
        {
          value: expense.categoryId,
          label: `${expense.categoryName} (Inactive)`,
        },
        ...activeOptions,
      ];
    }
    return activeOptions;
  }, [categoriesQuery.data, expense]);

  const mutation = useMutation({
    mutationFn: async (
      payload:
        | { mode: 'create'; data: CreateExpenseInput; receiptFile: File | null }
        | { mode: 'update'; id: string; data: UpdateExpenseInput; receiptFile: File | null },
    ): Promise<SaveExpenseResult> => {
      setStepLabel(payload.mode === 'update' ? 'Saving expense...' : 'Creating expense...');
      const savedExpense =
        payload.mode === 'update'
          ? await updateExpense(payload.id, payload.data)
          : await createExpense(payload.data);

      if (!payload.receiptFile) {
        return { expense: savedExpense };
      }

      setStepLabel('Uploading receipt...');
      try {
        const presign = await presignExpenseReceipt(savedExpense.id, {
          fileName: payload.receiptFile.name,
          mimeType: payload.receiptFile.type as AllowedReceiptMimeType,
          fileSize: payload.receiptFile.size,
        });
        await uploadFileToPresignedUrl(presign.uploadUrl, payload.receiptFile);
        const updatedWithReceipt = await attachExpenseReceipt(savedExpense.id, {
          fileId: presign.fileId,
        });
        return { expense: updatedWithReceipt };
      } catch (uploadErr) {
        // Expense is already persisted; return gracefully so we close the dialog and avoid duplicates.
        return {
          expense: savedExpense,
          receiptUploadError:
            uploadErr instanceof Error ? uploadErr.message : 'Receipt upload failed.',
        };
      }
    },
    onSuccess: ({ expense: savedExpense, receiptUploadError }) => {
      setStepLabel(null);
      void queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });

      if (receiptUploadError) {
        toast({
          title: isEditing
            ? 'Expense updated, but receipt upload failed'
            : 'Expense created, but receipt upload failed',
          description: `${savedExpense.expenseNumber} was saved. ${receiptUploadError} You can retry using Attach Receipt on the expense row.`,
          variant: 'warning',
          durationMs: 8000,
        });
      } else {
        toast({
          title: isEditing
            ? `Expense ${savedExpense.expenseNumber} updated`
            : `Expense ${savedExpense.expenseNumber} created`,
          variant: 'success',
        });
      }

      onOpenChange(false);
    },
    onError: (err) => {
      setStepLabel(null);
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
        setFieldErrors(extractFieldErrors(err));
        return;
      }
      setSubmitError(err instanceof Error ? err.message : 'Failed to save expense.');
    },
  });

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      setFieldErrors((prev) => ({ ...prev, receipt: undefined }));
      return;
    }

    const validationError = validateReceiptFile(file);
    if (validationError) {
      setSelectedFile(null);
      event.target.value = '';
      setFieldErrors((prev) => ({ ...prev, receipt: validationError }));
      return;
    }

    setFieldErrors((prev) => ({ ...prev, receipt: undefined }));
    setSelectedFile(file);
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setFieldErrors((prev) => ({ ...prev, receipt: undefined }));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutation.isPending) {
      return;
    }

    setSubmitError(null);
    const nextErrors: ExpenseFieldErrors = {};

    if (!categoryId) {
      nextErrors.categoryId = 'Expense category is required.';
    }

    const trimmedVendor = vendorName.trim();
    if (!trimmedVendor) {
      nextErrors.vendorName = 'Vendor name is required.';
    } else if (trimmedVendor.length > 160) {
      nextErrors.vendorName = 'Vendor name must be 160 characters or fewer.';
    }

    const trimmedDescription = description.trim();
    if (!trimmedDescription) {
      nextErrors.description = 'Description is required.';
    } else if (trimmedDescription.length > 500) {
      nextErrors.description = 'Description must be 500 characters or fewer.';
    }

    const parsedAmount = PositiveMoneyStringSchema.safeParse(amount);
    if (!parsedAmount.success) {
      nextErrors.amount = parsedAmount.error.issues[0]?.message ?? 'Enter a valid amount.';
    }

    const parsedDate = InvoiceDateSchema.safeParse(expenseDate);
    if (!parsedDate.success) {
      nextErrors.expenseDate = parsedDate.error.issues[0]?.message ?? 'Enter a valid expense date.';
    }

    const trimmedReference = reference.trim();
    if (trimmedReference.length > 120) {
      nextErrors.reference = 'Reference must be 120 characters or fewer.';
    }

    const trimmedNotes = notes.trim();
    if (trimmedNotes.length > 1000) {
      nextErrors.notes = 'Notes must be 1,000 characters or fewer.';
    }

    if (selectedFile) {
      const receiptError = validateReceiptFile(selectedFile);
      if (receiptError) {
        nextErrors.receipt = receiptError;
      }
    }

    if (Object.keys(nextErrors).length > 0 || !parsedAmount.success || !parsedDate.success) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    const normalizedAmount = normalizeMoneyString(parsedAmount.data);

    if (expense) {
      const updatePayload: UpdateExpenseInput = {
        categoryId,
        vendorName: trimmedVendor,
        description: trimmedDescription,
        amount: normalizedAmount,
        expenseDate: parsedDate.data,
        reference: trimmedReference ? trimmedReference : null,
        notes: trimmedNotes ? trimmedNotes : null,
      };
      mutation.mutate({
        mode: 'update',
        id: expense.id,
        data: updatePayload,
        receiptFile: selectedFile,
      });
      return;
    }

    const createPayload: CreateExpenseInput = {
      categoryId,
      vendorName: trimmedVendor,
      description: trimmedDescription,
      amount: normalizedAmount,
      expenseDate: parsedDate.data,
      reference: trimmedReference ? trimmedReference : null,
      notes: trimmedNotes ? trimmedNotes : null,
    };
    mutation.mutate({
      mode: 'create',
      data: createPayload,
      receiptFile: selectedFile,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!mutation.isPending) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Draft Expense' : 'New Expense'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? `Update draft expense ${expense?.expenseNumber ?? ''} and optionally replace its receipt.`
              : 'Record a draft operating expense. You can attach a receipt now or after saving.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {submitError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {submitError}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="expense-category"
              label="Category"
              required
              error={fieldErrors.categoryId}
              hint={
                !categoriesQuery.isLoading && categoryOptions.length === 0
                  ? 'No active categories found. Create one in the Categories tab first.'
                  : undefined
              }
            >
              <SelectInput
                id="expense-category"
                value={categoryId}
                onValueChange={(value) => {
                  setCategoryId(value);
                  if (fieldErrors.categoryId) {
                    setFieldErrors((prev) => ({ ...prev, categoryId: undefined }));
                  }
                }}
                options={categoryOptions}
                placeholder={
                  categoriesQuery.isLoading ? 'Loading categories...' : 'Select a category'
                }
                disabled={mutation.isPending || categoriesQuery.isLoading}
                hasError={Boolean(fieldErrors.categoryId)}
              />
            </FormField>

            <FormField
              id="expense-date"
              label="Expense date"
              required
              error={fieldErrors.expenseDate}
            >
              <DatePicker
                id="expense-date"
                value={expenseDate}
                onChange={(e) => {
                  setExpenseDate(e.target.value);
                  if (fieldErrors.expenseDate) {
                    setFieldErrors((prev) => ({ ...prev, expenseDate: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.expenseDate)}
                disabled={mutation.isPending}
                required
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="expense-vendor" label="Vendor" required error={fieldErrors.vendorName}>
              <Input
                id="expense-vendor"
                placeholder="e.g. City Fuel Station"
                maxLength={160}
                value={vendorName}
                onChange={(e) => {
                  setVendorName(e.target.value);
                  if (fieldErrors.vendorName) {
                    setFieldErrors((prev) => ({ ...prev, vendorName: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.vendorName)}
                disabled={mutation.isPending}
                required
              />
            </FormField>

            <FormField id="expense-amount" label="Amount" required error={fieldErrors.amount}>
              <Input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (fieldErrors.amount) {
                    setFieldErrors((prev) => ({ ...prev, amount: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.amount)}
                disabled={mutation.isPending}
                required
              />
            </FormField>
          </div>

          <FormField
            id="expense-description"
            label="Description"
            required
            error={fieldErrors.description}
          >
            <Input
              id="expense-description"
              placeholder="Brief description of the expense"
              maxLength={500}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (fieldErrors.description) {
                  setFieldErrors((prev) => ({ ...prev, description: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.description)}
              disabled={mutation.isPending}
              required
            />
          </FormField>

          <FormField
            id="expense-reference"
            label="Reference (optional)"
            error={fieldErrors.reference}
          >
            <Input
              id="expense-reference"
              placeholder="Vendor invoice #, receipt #..."
              maxLength={120}
              value={reference}
              onChange={(e) => {
                setReference(e.target.value);
                if (fieldErrors.reference) {
                  setFieldErrors((prev) => ({ ...prev, reference: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.reference)}
              disabled={mutation.isPending}
            />
          </FormField>

          <FormField id="expense-notes" label="Notes (optional)" error={fieldErrors.notes}>
            <Textarea
              id="expense-notes"
              placeholder="Additional internal notes"
              maxLength={1000}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                if (fieldErrors.notes) {
                  setFieldErrors((prev) => ({ ...prev, notes: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.notes)}
              disabled={mutation.isPending}
            />
          </FormField>

          <div className="space-y-2">
            <FormField
              id="expense-receipt"
              label="Receipt attachment (optional)"
              error={fieldErrors.receipt}
              hint={
                expense?.receiptFileId
                  ? 'A receipt is already attached. Selecting a new file will replace it (PNG, JPEG, WebP, or PDF up to 10 MB).'
                  : 'PNG, JPEG, WebP, or PDF up to 10 MB.'
              }
            >
              <input
                ref={fileInputRef}
                id="expense-receipt"
                type="file"
                accept={RECEIPT_ACCEPT}
                onChange={handleFileChange}
                disabled={mutation.isPending}
                className="block w-full rounded-[var(--radius-input)] border border-border bg-surface px-3 py-2 text-sm text-text-primary file:me-3 file:rounded-[var(--radius-control)] file:border-0 file:bg-primary-tint file:px-3 file:py-1 file:text-xs file:font-medium file:text-primary hover:file:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              />
            </FormField>
            {selectedFile ? (
              <div className="flex items-center justify-between gap-2 rounded-[var(--radius-input)] border border-border bg-background/50 px-3 py-1.5 text-xs">
                <span className="truncate text-text-primary">
                  {selectedFile.name} ({formatFileSize(selectedFile.size)})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFile}
                  disabled={mutation.isPending}
                >
                  Remove
                </Button>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending
                ? stepLabel ?? 'Saving...'
                : isEditing
                  ? 'Save changes'
                  : 'Create expense'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
