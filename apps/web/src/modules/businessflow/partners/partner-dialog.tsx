'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CreateCustomerSchema,
  CreateSupplierSchema,
  type CustomerSummary,
  type SupplierSummary,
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
import {
  createCustomer,
  createSupplier,
  updateCustomer,
  updateSupplier,
} from '../../../lib/businessflow-api';

interface PartnerFormValues {
  name: string;
  email?: string | null;
  phone?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  address?: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

interface PartnerDialogProps {
  mode: 'customer' | 'supplier';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  partner?: CustomerSummary | SupplierSummary | null;
}

export function PartnerDialog({ mode, open, onOpenChange, partner }: PartnerDialogProps) {
  const isCustomer = mode === 'customer';
  const isEditing = Boolean(partner);
  const label = isCustomer ? 'Customer' : 'Supplier';
  const queryKey = isCustomer ? 'bf-customers' : 'bf-suppliers';

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<PartnerFormValues>({
    resolver: zodResolver(
      isCustomer ? CreateCustomerSchema : CreateSupplierSchema,
    ) as unknown as Resolver<PartnerFormValues>,
    defaultValues: {
      name: '',
      email: null,
      phone: '',
      billingAddress: '',
      shippingAddress: '',
      address: '',
      status: 'ACTIVE',
    },
  });

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      const cust = isCustomer ? (partner as CustomerSummary | null | undefined) : null;
      const supp = !isCustomer ? (partner as SupplierSummary | null | undefined) : null;
      form.reset({
        name: partner?.name ?? '',
        email: partner?.email ?? null,
        phone: partner?.phone ?? '',
        billingAddress: cust?.billingAddress ?? '',
        shippingAddress: cust?.shippingAddress ?? '',
        address: supp?.address ?? '',
        status: partner?.status ?? 'ACTIVE',
      });
    }
    wasOpenRef.current = open;
  }, [open, partner, isCustomer, form]);

  const mutation = useMutation({
    mutationFn: async (values: PartnerFormValues) => {
      const cleanEmail = values.email?.trim() ? values.email.trim() : null;
      const cleanPhone = values.phone?.trim() ? values.phone.trim() : null;

      if (isCustomer) {
        const payload = {
          name: values.name,
          email: cleanEmail,
          phone: cleanPhone,
          billingAddress: values.billingAddress?.trim() ? values.billingAddress.trim() : null,
          shippingAddress: values.shippingAddress?.trim() ? values.shippingAddress.trim() : null,
          status: values.status,
        };
        return partner ? updateCustomer(partner.id, payload) : createCustomer(payload);
      }

      const payload = {
        name: values.name,
        email: cleanEmail,
        phone: cleanPhone,
        address: values.address?.trim() ? values.address.trim() : null,
        status: values.status,
      };
      return partner ? updateSupplier(partner.id, payload) : createSupplier(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [queryKey] });
      toast({
        title: `${label} ${isEditing ? 'updated' : 'created'}`,
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : `Failed to save ${label.toLowerCase()}.`);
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
          <DialogTitle>
            {isEditing ? `Edit ${label}` : `New ${label}`}
          </DialogTitle>
          <DialogDescription>
            {isCustomer
              ? 'Manage buyer contact and delivery addresses for sales orders.'
              : 'Manage vendor contact information for purchase orders.'}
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
            id={`${mode}-name`}
            label={`${label} name`}
            required
            error={form.formState.errors.name?.message}
          >
            <Input
              id={`${mode}-name`}
              placeholder={isCustomer ? 'e.g. Retail Mart Ltd' : 'e.g. Global Supply Co'}
              hasError={Boolean(form.formState.errors.name)}
              {...form.register('name')}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id={`${mode}-email`}
              label="Email"
              error={form.formState.errors.email?.message}
            >
              <Input
                id={`${mode}-email`}
                type="email"
                placeholder="contact@company.com"
                hasError={Boolean(form.formState.errors.email)}
                {...form.register('email', {
                  setValueAs: (v: unknown) =>
                    typeof v === 'string' && v.trim() === '' ? null : v,
                })}
              />
            </FormField>

            <FormField
              id={`${mode}-phone`}
              label="Phone"
              error={form.formState.errors.phone?.message}
            >
              <Input
                id={`${mode}-phone`}
                placeholder="+1 555 0100"
                hasError={Boolean(form.formState.errors.phone)}
                {...form.register('phone')}
              />
            </FormField>
          </div>

          {isCustomer ? (
            <>
              <FormField
                id="customer-billing"
                label="Billing address"
                error={form.formState.errors.billingAddress?.message}
              >
                <Textarea
                  id="customer-billing"
                  placeholder="Billing street, city, postal code"
                  {...form.register('billingAddress')}
                />
              </FormField>
              <FormField
                id="customer-shipping"
                label="Shipping address"
                error={form.formState.errors.shippingAddress?.message}
              >
                <Textarea
                  id="customer-shipping"
                  placeholder="Shipping street, city, postal code"
                  {...form.register('shippingAddress')}
                />
              </FormField>
            </>
          ) : (
            <FormField
              id="supplier-address"
              label="Address"
              error={form.formState.errors.address?.message}
            >
              <Textarea
                id="supplier-address"
                placeholder="Vendor street, city, postal code"
                {...form.register('address')}
              />
            </FormField>
          )}

          <FormField id={`${mode}-status`} label="Status">
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <SelectInput
                  id={`${mode}-status`}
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
                  : `Create ${label.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
