'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  CreateDriverInput,
  DriverAvailabilityStatus,
  DriverStatus,
  DriverSummary,
  UpdateDriverInput,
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
  useToast,
} from '@workspace/ui';
import { ApiClientError } from '../../../lib/api-client';
import { createDriver, updateDriver } from '../../../lib/routepulse-api';

interface DriverDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driver?: DriverSummary | null;
}

type DriverFieldErrors = Partial<
  Record<'name' | 'email' | 'phone' | 'licenseNumber' | 'availabilityStatus' | 'status', string>
>;

const AVAILABILITY_OPTIONS: { value: DriverAvailabilityStatus; label: string }[] = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'UNAVAILABLE', label: 'Unavailable' },
  { value: 'ON_DELIVERY', label: 'On Delivery' },
];

const STATUS_OPTIONS: { value: DriverStatus; label: string }[] = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];

function extractFieldErrors(error: ApiClientError): DriverFieldErrors {
  const mapped: DriverFieldErrors = {};
  for (const detail of error.details) {
    if (!detail.field) {
      continue;
    }
    const key = detail.field as keyof DriverFieldErrors;
    if (
      key === 'name' ||
      key === 'email' ||
      key === 'phone' ||
      key === 'licenseNumber' ||
      key === 'availabilityStatus' ||
      key === 'status'
    ) {
      mapped[key] = detail.message;
    }
  }
  return mapped;
}

export function DriverDialog({ open, onOpenChange, driver }: DriverDialogProps) {
  const isEditing = Boolean(driver);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const wasOpenRef = React.useRef(false);

  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [licenseNumber, setLicenseNumber] = React.useState('');
  const [availabilityStatus, setAvailabilityStatus] =
    React.useState<DriverAvailabilityStatus>('AVAILABLE');
  const [status, setStatus] = React.useState<DriverStatus>('ACTIVE');
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<DriverFieldErrors>({});

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setName(driver?.name ?? '');
      setEmail(driver?.email ?? '');
      setPhone(driver?.phone ?? '');
      setLicenseNumber(driver?.licenseNumber ?? '');
      setAvailabilityStatus(driver?.availabilityStatus ?? 'AVAILABLE');
      setStatus(driver?.status ?? 'ACTIVE');
      setSubmitError(null);
      setFieldErrors({});
    }
    wasOpenRef.current = open;
  }, [open, driver]);

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedEmail = email.trim();
      const trimmedPhone = phone.trim();
      const trimmedLicense = licenseNumber.trim();

      if (driver) {
        const payload: UpdateDriverInput = {
          name: name.trim(),
          email: trimmedEmail ? trimmedEmail : null,
          phone: trimmedPhone ? trimmedPhone : null,
          licenseNumber: trimmedLicense ? trimmedLicense : null,
          availabilityStatus,
          status,
        };
        return updateDriver(driver.id, payload);
      }

      const payload: CreateDriverInput = {
        name: name.trim(),
        email: trimmedEmail ? trimmedEmail : null,
        phone: trimmedPhone ? trimmedPhone : null,
        licenseNumber: trimmedLicense ? trimmedLicense : null,
        availabilityStatus,
      };
      return createDriver(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rp-drivers'] });
      toast({
        title: isEditing ? 'Driver updated' : 'Driver created',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
        setFieldErrors(extractFieldErrors(err));
        return;
      }
      setSubmitError(err instanceof Error ? err.message : 'Failed to save driver.');
    },
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutation.isPending) {
      return;
    }

    setSubmitError(null);
    if (!name.trim()) {
      setFieldErrors({ name: 'Driver name is required.' });
      return;
    }

    setFieldErrors({});
    mutation.mutate();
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
          <DialogTitle>{isEditing ? 'Edit Driver' : 'New Driver'}</DialogTitle>
          <DialogDescription>
            Manage driver contact details, license info, and dispatch availability.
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

          <FormField id="driver-name" label="Driver name" required error={fieldErrors.name}>
            <Input
              id="driver-name"
              placeholder="e.g. Alex Rivera"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldErrors.name) {
                  setFieldErrors((prev) => ({ ...prev, name: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.name)}
              disabled={mutation.isPending}
              required
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="driver-email" label="Email" error={fieldErrors.email}>
              <Input
                id="driver-email"
                type="email"
                placeholder="driver@company.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.email)}
                disabled={mutation.isPending}
              />
            </FormField>

            <FormField id="driver-phone" label="Phone" error={fieldErrors.phone}>
              <Input
                id="driver-phone"
                placeholder="+1 555 0199"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (fieldErrors.phone) {
                    setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.phone)}
                disabled={mutation.isPending}
              />
            </FormField>
          </div>

          <FormField
            id="driver-license"
            label="License number"
            error={fieldErrors.licenseNumber}
          >
            <Input
              id="driver-license"
              placeholder="e.g. DL-849201"
              value={licenseNumber}
              onChange={(e) => {
                setLicenseNumber(e.target.value);
                if (fieldErrors.licenseNumber) {
                  setFieldErrors((prev) => ({ ...prev, licenseNumber: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.licenseNumber)}
              disabled={mutation.isPending}
            />
          </FormField>

          <div className={`grid gap-4 ${isEditing ? 'sm:grid-cols-2' : ''}`}>
            <FormField
              id="driver-availability"
              label="Availability"
              error={fieldErrors.availabilityStatus}
            >
              <SelectInput
                id="driver-availability"
                value={availabilityStatus}
                onValueChange={(value) => setAvailabilityStatus(value as DriverAvailabilityStatus)}
                options={AVAILABILITY_OPTIONS}
                disabled={mutation.isPending}
              />
            </FormField>

            {isEditing ? (
              <FormField id="driver-status" label="Status" error={fieldErrors.status}>
                <SelectInput
                  id="driver-status"
                  value={status}
                  onValueChange={(value) => setStatus(value as DriverStatus)}
                  options={STATUS_OPTIONS}
                  disabled={mutation.isPending}
                />
              </FormField>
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
                ? 'Saving...'
                : isEditing
                  ? 'Save changes'
                  : 'Create driver'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
