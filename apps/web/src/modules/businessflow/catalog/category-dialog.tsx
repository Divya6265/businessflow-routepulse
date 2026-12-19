'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CreateCategorySchema,
  type CategorySummary,
  type CreateCategoryInput,
  type UpdateCategoryInput,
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
import { Controller, useForm, type Resolver } from 'react-hook-form';
import { createCategory, updateCategory } from '../../../lib/businessflow-api';

interface CategoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category?: CategorySummary | null;
  categories: CategorySummary[];
}

function getDescendantIds(rootId: string, categories: CategorySummary[]): Set<string> {
  const excluded = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const cat of categories) {
      if (cat.parentId && excluded.has(cat.parentId) && !excluded.has(cat.id)) {
        excluded.add(cat.id);
        added = true;
      }
    }
  }
  return excluded;
}

export function CategoryDialog({ open, onOpenChange, category, categories }: CategoryDialogProps) {
  const isEditing = Boolean(category);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateCategoryInput>({
    resolver: zodResolver(CreateCategorySchema) as Resolver<CreateCategoryInput>,
    defaultValues: {
      name: '',
      description: '',
      parentId: null,
      status: 'ACTIVE',
    },
  });

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      form.reset({
        name: category?.name ?? '',
        description: category?.description ?? '',
        parentId: category?.parentId ?? null,
        status: category?.status ?? 'ACTIVE',
      });
    }
    wasOpenRef.current = open;
  }, [open, category, form]);

  const excludedParentIds = React.useMemo(
    () => (category ? getDescendantIds(category.id, categories) : new Set<string>()),
    [category, categories],
  );

  const parentOptions = React.useMemo(
    () => [
      { value: 'NONE', label: 'No parent (root category)' },
      ...categories
        .filter((c) => !excludedParentIds.has(c.id))
        .map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories, excludedParentIds],
  );

  const mutation = useMutation({
    mutationFn: async (values: CreateCategoryInput) => {
      const payload = {
        name: values.name,
        description: values.description?.trim() ? values.description.trim() : null,
        parentId: values.parentId ?? null,
        status: values.status,
      };
      if (category) {
        return updateCategory(category.id, payload as UpdateCategoryInput);
      }
      return createCategory(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-categories'] });
      toast({
        title: isEditing ? 'Category updated' : 'Category created',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save category.');
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Category' : 'New Category'}</DialogTitle>
          <DialogDescription>
            Organize products into a hierarchy for filtering and reporting.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
          {submitError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {submitError}
            </div>
          ) : null}

          <FormField
            id="cat-name"
            label="Category name"
            required
            error={form.formState.errors.name?.message}
          >
            <Input
              id="cat-name"
              placeholder="e.g. Packaging Supplies"
              hasError={Boolean(form.formState.errors.name)}
              {...form.register('name')}
            />
          </FormField>

          <FormField
            id="cat-parent"
            label="Parent category"
            error={form.formState.errors.parentId?.message}
          >
            <Controller
              control={form.control}
              name="parentId"
              render={({ field }) => (
                <SelectInput
                  id="cat-parent"
                  value={field.value ?? 'NONE'}
                  onValueChange={(val) => field.onChange(val === 'NONE' ? null : val)}
                  options={parentOptions}
                  hasError={Boolean(form.formState.errors.parentId)}
                />
              )}
            />
          </FormField>

          <FormField
            id="cat-description"
            label="Description"
            error={form.formState.errors.description?.message}
          >
            <Textarea
              id="cat-description"
              placeholder="Optional description"
              hasError={Boolean(form.formState.errors.description)}
              {...form.register('description')}
            />
          </FormField>

          <FormField id="cat-status" label="Status" error={form.formState.errors.status?.message}>
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <SelectInput
                  id="cat-status"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={[
                    { value: 'ACTIVE', label: 'Active' },
                    { value: 'INACTIVE', label: 'Inactive' },
                  ]}
                />
              )}
            />
          </FormField>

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
