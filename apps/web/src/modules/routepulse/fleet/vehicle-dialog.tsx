'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
  VehicleStatus,
  VehicleSummary,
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
import { createVehicle, updateVehicle } from '../../../lib/routepulse-api';

interface VehicleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicle?: VehicleSummary | null;
}

type VehicleFieldErrors = Partial<
  Record<'registrationNumber' | 'vehicleType' | 'capacity' | 'status', string>
>;

const VEHICLE_STATUS_OPTIONS: { value: VehicleStatus; label: string }[] = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'INACTIVE', label: 'Inactive' },
];

function extractFieldErrors(error: ApiClientError): VehicleFieldErrors {
  const mapped: VehicleFieldErrors = {};
  for (const detail of error.details) {
    if (!detail.field) {
      continue;
    }
    const key = detail.field as keyof VehicleFieldErrors;
    if (
      key === 'registrationNumber' ||
      key === 'vehicleType' ||
      key === 'capacity' ||
      key === 'status'
    ) {
      mapped[key] = detail.message;
    }
  }
  return mapped;
}

export function VehicleDialog({ open, onOpenChange, vehicle }: VehicleDialogProps) {
  const isEditing = Boolean(vehicle);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const wasOpenRef = React.useRef(false);

  const [registrationNumber, setRegistrationNumber] = React.useState('');
  const [vehicleType, setVehicleType] = React.useState('');
  const [capacity, setCapacity] = React.useState('');
  const [status, setStatus] = React.useState<VehicleStatus>('ACTIVE');
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<VehicleFieldErrors>({});

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setRegistrationNumber(vehicle?.registrationNumber ?? '');
      setVehicleType(vehicle?.vehicleType ?? '');
      setCapacity(vehicle?.capacity ?? '');
      setStatus(vehicle?.status ?? 'ACTIVE');
      setSubmitError(null);
      setFieldErrors({});
    }
    wasOpenRef.current = open;
  }, [open, vehicle]);

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedCapacity = capacity.trim();

      if (vehicle) {
        const payload: UpdateVehicleInput = {
          registrationNumber: registrationNumber.trim(),
          vehicleType: vehicleType.trim(),
          capacity: trimmedCapacity ? trimmedCapacity : null,
          status,
        };
        return updateVehicle(vehicle.id, payload);
      }

      const payload: CreateVehicleInput = {
        registrationNumber: registrationNumber.trim(),
        vehicleType: vehicleType.trim(),
        capacity: trimmedCapacity ? trimmedCapacity : null,
      };
      return createVehicle(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rp-vehicles'] });
      toast({
        title: isEditing ? 'Vehicle updated' : 'Vehicle created',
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
      setSubmitError(err instanceof Error ? err.message : 'Failed to save vehicle.');
    },
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutation.isPending) {
      return;
    }

    setSubmitError(null);
    const nextErrors: VehicleFieldErrors = {};
    if (!registrationNumber.trim()) {
      nextErrors.registrationNumber = 'Registration number is required.';
    }
    if (!vehicleType.trim()) {
      nextErrors.vehicleType = 'Vehicle type is required.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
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
          <DialogTitle>{isEditing ? 'Edit Vehicle' : 'New Vehicle'}</DialogTitle>
          <DialogDescription>
            Register delivery vehicles, types, capacity, and operational status.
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
              id="vehicle-registration"
              label="Registration number"
              required
              error={fieldErrors.registrationNumber}
            >
              <Input
                id="vehicle-registration"
                placeholder="e.g. VAN-042"
                value={registrationNumber}
                onChange={(e) => {
                  setRegistrationNumber(e.target.value);
                  if (fieldErrors.registrationNumber) {
                    setFieldErrors((prev) => ({ ...prev, registrationNumber: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.registrationNumber)}
                disabled={mutation.isPending}
                required
              />
            </FormField>

            <FormField
              id="vehicle-type"
              label="Vehicle type"
              required
              error={fieldErrors.vehicleType}
            >
              <Input
                id="vehicle-type"
                placeholder="e.g. Delivery Van"
                value={vehicleType}
                onChange={(e) => {
                  setVehicleType(e.target.value);
                  if (fieldErrors.vehicleType) {
                    setFieldErrors((prev) => ({ ...prev, vehicleType: undefined }));
                  }
                }}
                hasError={Boolean(fieldErrors.vehicleType)}
                disabled={mutation.isPending}
                required
              />
            </FormField>
          </div>

          <FormField id="vehicle-capacity" label="Capacity" error={fieldErrors.capacity}>
            <Input
              id="vehicle-capacity"
              placeholder="e.g. 1200 kg / 8 pallets"
              value={capacity}
              onChange={(e) => {
                setCapacity(e.target.value);
                if (fieldErrors.capacity) {
                  setFieldErrors((prev) => ({ ...prev, capacity: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.capacity)}
              disabled={mutation.isPending}
            />
          </FormField>

          {isEditing ? (
            <FormField id="vehicle-status" label="Status" error={fieldErrors.status}>
              <SelectInput
                id="vehicle-status"
                value={status}
                onValueChange={(value) => setStatus(value as VehicleStatus)}
                options={VEHICLE_STATUS_OPTIONS}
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
                  : 'Create vehicle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
