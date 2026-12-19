'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CreateWarehouseSchema,
  type CreateWarehouseInput,
  type WarehouseSummary,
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
import { createWarehouse, updateWarehouse } from '../../../lib/businessflow-api';

interface WarehouseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warehouse?: WarehouseSummary | null;
}

export function WarehouseDialog({ open, onOpenChange, warehouse }: WarehouseDialogProps) {
  const isEditing = Boolean(warehouse);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateWarehouseInput>({
    resolver: zodResolver(CreateWarehouseSchema) as Resolver<CreateWarehouseInput>,
    defaultValues: {
      name: '',
      code: '',
      address: '',
      status: 'ACTIVE',
    },
  });

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      form.reset({
        name: warehouse?.name ?? '',
        code: warehouse?.code ?? '',
        address: warehouse?.address ?? '',
        status: warehouse?.status ?? 'ACTIVE',
      });
    }
    wasOpenRef.current = open;
  }, [open, warehouse, form]);

  const mutation = useMutation({
    mutationFn: async (values: CreateWarehouseInput) => {
      const payload = {
        name: values.name,
        code: values.code.toUpperCase(),
        address: values.address?.trim() ? values.address.trim() : null,
        status: values.status,
      };
      return warehouse ? updateWarehouse(warehouse.id, payload) : createWarehouse(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-warehouses'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      toast({
        title: isEditing ? 'Warehouse updated' : 'Warehouse created',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save warehouse.');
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
          <DialogTitle>{isEditing ? 'Edit Warehouse' : 'New Warehouse'}</DialogTitle>
          <DialogDescription>
            Manage storage locations used for inventory, receiving, and order fulfillment.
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

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="wh-name"
              label="Warehouse name"
              required
              error={form.formState.errors.name?.message}
            >
              <Input
                id="wh-name"
                placeholder="e.g. Main Distribution Center"
                hasError={Boolean(form.formState.errors.name)}
                {...form.register('name')}
              />
            </FormField>

            <FormField
              id="wh-code"
              label="Warehouse code"
              required
              error={form.formState.errors.code?.message}
            >
              <Input
                id="wh-code"
                placeholder="e.g. WH-MAIN"
                hasError={Boolean(form.formState.errors.code)}
                {...form.register('code')}
              />
            </FormField>
          </div>

          <FormField id="wh-address" label="Address">
            <Textarea
              id="wh-address"
              placeholder="Street, city, postal code"
              {...form.register('address')}
            />
          </FormField>

          <FormField id="wh-status" label="Status">
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <SelectInput
                  id="wh-status"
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
                  : 'Create warehouse'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
