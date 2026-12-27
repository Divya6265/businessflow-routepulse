'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CreateExpenseCategorySchema,
  UpdateExpenseCategorySchema,
  type CreateExpenseCategoryInput,
  type ExpenseCategoryStatus,
  type ExpenseCategorySummary,
  type UpdateExpenseCategoryInput,
} from '@workspace/shared';
import {
  Button,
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
import { createExpenseCategory, updateExpenseCategory } from '../../../lib/finance-api';

export interface ExpenseCategoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category?: ExpenseCategorySummary | null;
}

type CategoryFieldErrors = Partial<Record<'name' | 'description' | 'status', string>>;

const STATUS_OPTIONS: Array<{ value: ExpenseCategoryStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];

function extractFieldErrors(error: ApiClientError): CategoryFieldErrors {
  const mapped: CategoryFieldErrors = {};
  for (const detail of error.details) {
    if (!detail.field) {
      continue;
    }
    const key = detail.field as keyof CategoryFieldErrors;
    if (key === 'name' || key === 'description' || key === 'status') {
      mapped[key] = detail.message;
    }
  }
  return mapped;
}

export function ExpenseCategoryDialog({
  open,
  onOpenChange,
  category,
}: ExpenseCategoryDialogProps) {
  const isEditing = Boolean(category);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const wasOpenRef = React.useRef(false);

  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [status, setStatus] = React.useState<ExpenseCategoryStatus>('ACTIVE');
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<CategoryFieldErrors>({});

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setName(category?.name ?? '');
      setDescription(category?.description ?? '');
      setStatus(category?.status ?? 'ACTIVE');
      setSubmitError(null);
      setFieldErrors({});
    }
    wasOpenRef.current = open;
  }, [open, category]);

  const mutation = useMutation({
    mutationFn: async (
      payload:
        | { mode: 'create'; data: CreateExpenseCategoryInput }
        | { mode: 'update'; id: string; data: UpdateExpenseCategoryInput },
    ) => {
      if (payload.mode === 'update') {
        return updateExpenseCategory(payload.id, payload.data);
      }
      return createExpenseCategory(payload.data);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['finance-expense-categories'] });
      if (isEditing) {
        void queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
      }
      toast({
        title: isEditing ? `Category "${saved.name}" updated` : `Category "${saved.name}" created`,
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          const duplicateMessage =
            err.message || 'An expense category with this name already exists.';
          setSubmitError(duplicateMessage);
          setFieldErrors((prev) => ({ ...prev, name: duplicateMessage }));
          return;
        }
        setSubmitError(err.message);
        setFieldErrors(extractFieldErrors(err));
        return;
      }
      setSubmitError(err instanceof Error ? err.message : 'Failed to save expense category.');
    },
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutation.isPending) {
      return;
    }

    setSubmitError(null);
    setFieldErrors({});

    const trimmedDescription = description.trim();

    if (category) {
      const parsed = UpdateExpenseCategorySchema.safeParse({
        name: name.trim(),
        description: trimmedDescription ? trimmedDescription : null,
        status,
      });
      if (!parsed.success) {
        const nextErrors: CategoryFieldErrors = {};
        for (const issue of parsed.error.issues) {
          const field = issue.path[0];
          if (field === 'name' || field === 'description' || field === 'status') {
            nextErrors[field] = issue.message;
          }
        }
        setFieldErrors(nextErrors);
        if (Object.keys(nextErrors).length === 0) {
          setSubmitError(parsed.error.issues[0]?.message ?? 'Please review the form fields.');
        }
        return;
      }
      mutation.mutate({ mode: 'update', id: category.id, data: parsed.data });
      return;
    }

    const parsed = CreateExpenseCategorySchema.safeParse({
      name: name.trim(),
      description: trimmedDescription ? trimmedDescription : null,
    });
    if (!parsed.success) {
      const nextErrors: CategoryFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'name' || field === 'description') {
          nextErrors[field] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      if (Object.keys(nextErrors).length === 0) {
        setSubmitError(parsed.error.issues[0]?.message ?? 'Please review the form fields.');
      }
      return;
    }

    mutation.mutate({ mode: 'create', data: parsed.data });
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Expense Category' : 'New Expense Category'}</DialogTitle>
          <DialogDescription>
            Organize operating expenses for filtering and Profit &amp; Loss reporting.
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

          <FormField id="expense-category-name" label="Category name" required error={fieldErrors.name}>
            <Input
              id="expense-category-name"
              placeholder="e.g. Fuel & Logistics"
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldErrors.name) {
                  setFieldErrors((prev) => ({ ...prev, name: undefined }));
                }
                if (submitError) {
                  setSubmitError(null);
                }
              }}
              hasError={Boolean(fieldErrors.name)}
              disabled={mutation.isPending}
              required
            />
          </FormField>

          <FormField
            id="expense-category-description"
            label="Description (optional)"
            error={fieldErrors.description}
          >
            <Textarea
              id="expense-category-description"
              placeholder="What types of expenses belong in this category?"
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
            />
          </FormField>

          {isEditing ? (
            <FormField id="expense-category-status" label="Status" error={fieldErrors.status}>
              <SelectInput
                id="expense-category-status"
                value={status}
                onValueChange={(value) => setStatus(value as ExpenseCategoryStatus)}
                options={STATUS_OPTIONS}
                disabled={mutation.isPending}
              />
            </FormField>
          ) : null}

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
                ? 'Saving...'
                : isEditing
                  ? 'Save changes'
                  : 'Create category'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
