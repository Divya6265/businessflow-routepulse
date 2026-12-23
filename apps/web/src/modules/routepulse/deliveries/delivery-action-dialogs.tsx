'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALLOWED_POD_MIME_TYPES,
  MAX_POD_FILE_BYTES,
  type AllowedPodMimeType,
  type DeliveryAttachmentType,
  type DeliveryDetail,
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
import { listWarehouses } from '../../../lib/businessflow-api';
import {
  assignDelivery,
  attachDeliveryEvidence,
  completeDelivery,
  failDelivery,
  listDrivers,
  listVehicles,
  presignDeliveryAttachment,
  returnDelivery,
  uploadFileToPresignedUrl,
} from '../../../lib/routepulse-api';
import { useAuth } from '../../../providers/auth-provider';

const ALLOWED_POD_MIME_SET = new Set<string>(ALLOWED_POD_MIME_TYPES);

function toLocalDateTimeInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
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

function invalidateDeliveryQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  delivery: DeliveryDetail,
  includeInventory = false,
) {
  void queryClient.invalidateQueries({ queryKey: ['rp-delivery', delivery.id] });
  void queryClient.invalidateQueries({ queryKey: ['rp-deliveries'] });
  void queryClient.invalidateQueries({ queryKey: ['rp-so-allocations'] });
  void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', delivery.salesOrderId] });
  void queryClient.invalidateQueries({ queryKey: ['bf-sales-orders'] });
  void queryClient.invalidateQueries({ queryKey: ['rp-drivers'] });
  void queryClient.invalidateQueries({ queryKey: ['rp-vehicles'] });
  if (includeInventory) {
    void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
    void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
  }
}

export interface DeliveryActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  delivery: DeliveryDetail;
}

export function AssignDeliveryDialog({
  open,
  onOpenChange,
  delivery,
}: DeliveryActionDialogProps) {
  const queryClient = useQueryClient();
  const { activeCompanyId } = useAuth();
  const { toast } = useToast();

  const [driverId, setDriverId] = React.useState('');
  const [vehicleId, setVehicleId] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDriverId(delivery.currentDriverId ?? '');
      setVehicleId(delivery.currentVehicleId ?? '');
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, delivery.currentDriverId, delivery.currentVehicleId]);

  const driversQuery = useQuery({
    queryKey: ['rp-drivers', activeCompanyId, 'active-options'],
    enabled: Boolean(open && activeCompanyId),
    queryFn: () => listDrivers({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const vehiclesQuery = useQuery({
    queryKey: ['rp-vehicles', activeCompanyId, 'active-options'],
    enabled: Boolean(open && activeCompanyId),
    queryFn: () => listVehicles({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const mutation = useMutation({
    mutationFn: () => assignDelivery(delivery.id, { driverId, vehicleId }),
    onSuccess: () => {
      invalidateDeliveryQueries(queryClient, delivery);
      toast({
        title:
          delivery.status === 'PENDING'
            ? 'Driver and vehicle assigned'
            : delivery.status === 'FAILED'
              ? 'Delivery rescheduled and reassigned'
              : 'Delivery reassigned',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Failed to assign driver and vehicle.');
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!driverId) {
      setError('Please select an active driver.');
      return;
    }
    if (!vehicleId) {
      setError('Please select an active vehicle.');
      return;
    }
    setError(null);
    mutation.mutate();
  };

  const title =
    delivery.status === 'FAILED'
      ? `Reschedule / Reassign ${delivery.deliveryNumber}`
      : delivery.status === 'ASSIGNED'
        ? `Reassign ${delivery.deliveryNumber}`
        : `Assign ${delivery.deliveryNumber}`;

  const activeDrivers = driversQuery.data?.data ?? [];
  const activeVehicles = vehiclesQuery.data?.data ?? [];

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
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Select an active driver and active vehicle. Conflict checks prevent double-booking an
            in-transit driver or vehicle.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {error}
            </div>
          ) : null}

          {driversQuery.isError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              Failed to load active drivers:{' '}
              {driversQuery.error instanceof Error ? driversQuery.error.message : 'Request failed.'}
            </div>
          ) : null}

          {vehiclesQuery.isError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              Failed to load active vehicles:{' '}
              {vehiclesQuery.error instanceof Error
                ? vehiclesQuery.error.message
                : 'Request failed.'}
            </div>
          ) : null}

          <FormField id="assign-driver" label="Driver" required>
            <SelectInput
              id="assign-driver"
              value={driverId || undefined}
              onValueChange={setDriverId}
              disabled={driversQuery.isLoading || mutation.isPending}
              placeholder={driversQuery.isLoading ? 'Loading drivers...' : 'Select active driver'}
              options={activeDrivers.map((driver) => ({
                value: driver.id,
                label: `${driver.name} (${driver.availabilityStatus.replace(/_/g, ' ')})`,
              }))}
            />
          </FormField>

          <FormField id="assign-vehicle" label="Vehicle" required>
            <SelectInput
              id="assign-vehicle"
              value={vehicleId || undefined}
              onValueChange={setVehicleId}
              disabled={vehiclesQuery.isLoading || mutation.isPending}
              placeholder={
                vehiclesQuery.isLoading ? 'Loading vehicles...' : 'Select active vehicle'
              }
              options={activeVehicles.map((vehicle) => ({
                value: vehicle.id,
                label: `${vehicle.registrationNumber} — ${vehicle.vehicleType}${
                  vehicle.capacity ? ` (${vehicle.capacity})` : ''
                }`,
              }))}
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
            <Button
              type="submit"
              disabled={
                mutation.isPending || driversQuery.isLoading || vehiclesQuery.isLoading
              }
            >
              {mutation.isPending ? 'Assigning...' : 'Save Assignment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface UploadedEvidenceState {
  fileId: string;
  fileName: string;
  fileSize: number;
  attachmentType: DeliveryAttachmentType;
  fileFingerprint: string;
}

export function CompleteDeliveryDialog({
  open,
  onOpenChange,
  delivery,
}: DeliveryActionDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [deliveredAt, setDeliveredAt] = React.useState('');
  const [receivedBy, setReceivedBy] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [attachmentType, setAttachmentType] = React.useState<DeliveryAttachmentType>('SIGNATURE');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [uploadedEvidence, setUploadedEvidence] = React.useState<UploadedEvidenceState | null>(
    null,
  );
  const [stepLabel, setStepLabel] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDeliveredAt(toLocalDateTimeInputValue(new Date()));
      setReceivedBy(delivery.recipientName ?? '');
      setNotes('');
      setAttachmentType('SIGNATURE');
      setSelectedFile(null);
      setUploadedEvidence(null);
      setStepLabel(null);
      setError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
    wasOpenRef.current = open;
  }, [open, delivery.recipientName]);

  const mutation = useMutation({
    mutationFn: async () => {
      const parsedDeliveredAt = new Date(deliveredAt);
      if (Number.isNaN(parsedDeliveredAt.getTime())) {
        throw new Error('Please enter a valid delivery date and time.');
      }

      let evidence = uploadedEvidence;
      if (selectedFile) {
        const fingerprint = `${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}:${attachmentType}`;
        if (!evidence || evidence.fileFingerprint !== fingerprint) {
          setStepLabel('Uploading evidence...');
          try {
            const presigned = await presignDeliveryAttachment(delivery.id, {
              fileName: selectedFile.name,
              mimeType: selectedFile.type as AllowedPodMimeType,
              fileSize: selectedFile.size,
              attachmentType,
            });
            await uploadFileToPresignedUrl(presigned.uploadUrl, selectedFile);
            await attachDeliveryEvidence(delivery.id, {
              fileId: presigned.fileId,
              attachmentType,
            });
            evidence = {
              fileId: presigned.fileId,
              fileName: selectedFile.name,
              fileSize: selectedFile.size,
              attachmentType,
              fileFingerprint: fingerprint,
            };
            setUploadedEvidence(evidence);
            void queryClient.invalidateQueries({ queryKey: ['rp-delivery', delivery.id] });
          } catch (uploadErr) {
            const message =
              uploadErr instanceof Error ? uploadErr.message : 'Storage upload failed.';
            throw new Error(
              `Evidence upload failed before completing delivery: ${message} Fix the issue or remove the file to complete without an attachment.`,
            );
          }
        }
      }

      setStepLabel('Completing delivery...');
      return completeDelivery(delivery.id, {
        deliveredAt: parsedDeliveredAt.toISOString(),
        receivedBy: receivedBy.trim(),
        recipientSignatureFileId:
          evidence?.attachmentType === 'SIGNATURE' ? evidence.fileId : null,
        notes: notes.trim() ? notes.trim() : null,
      });
    },
    onSuccess: () => {
      invalidateDeliveryQueries(queryClient, delivery);
      toast({
        title: `Delivery ${delivery.deliveryNumber} marked as delivered`,
        variant: 'success',
      });
      setStepLabel(null);
      onOpenChange(false);
    },
    onError: (err) => {
      setStepLabel(null);
      setError(err instanceof Error ? err.message : 'Failed to complete delivery.');
    },
  });

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!ALLOWED_POD_MIME_SET.has(file.type)) {
      setError('Unsupported file type. Upload a PNG, JPEG, WebP image, or PDF document.');
      event.target.value = '';
      setSelectedFile(null);
      return;
    }
    if (file.size < 1 || file.size > MAX_POD_FILE_BYTES) {
      setError('File size must be between 1 byte and 10 MB.');
      event.target.value = '';
      setSelectedFile(null);
      return;
    }
    setError(null);
    setSelectedFile(file);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!deliveredAt || Number.isNaN(new Date(deliveredAt).getTime())) {
      setError('Please enter a valid delivered date and time.');
      return;
    }
    if (!receivedBy.trim()) {
      setError('Recipient name (received by) is required.');
      return;
    }
    setError(null);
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
          <DialogTitle>Complete Delivery — {delivery.deliveryNumber}</DialogTitle>
          <DialogDescription>
            Record proof of delivery. Optionally upload a signature, photo, or document before
            completing.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {error}
            </div>
          ) : null}

          <FormField id="complete-delivered-at" label="Delivered at" required>
            <Input
              id="complete-delivered-at"
              type="datetime-local"
              value={deliveredAt}
              disabled={mutation.isPending}
              onChange={(e) => setDeliveredAt(e.target.value)}
            />
          </FormField>

          <FormField id="complete-received-by" label="Received by" required>
            <Input
              id="complete-received-by"
              maxLength={120}
              placeholder="Full name of recipient"
              value={receivedBy}
              disabled={mutation.isPending}
              onChange={(e) => setReceivedBy(e.target.value)}
            />
          </FormField>

          <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-3">
            <p className="text-sm font-medium text-text-primary">
              Proof of delivery file (optional)
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="complete-attachment-type" label="Evidence type">
                <SelectInput
                  id="complete-attachment-type"
                  value={attachmentType}
                  disabled={mutation.isPending}
                  onValueChange={(value) => setAttachmentType(value as DeliveryAttachmentType)}
                  options={[
                    { value: 'SIGNATURE', label: 'Signature' },
                    { value: 'PHOTO', label: 'Delivery Photo' },
                    { value: 'DOCUMENT', label: 'Signed Document' },
                  ]}
                />
              </FormField>

              <FormField
                id="complete-pod-file"
                label="Upload file"
                hint="PNG, JPEG, WebP, or PDF (max 10 MB)."
              >
                <input
                  ref={fileInputRef}
                  id="complete-pod-file"
                  type="file"
                  accept={ALLOWED_POD_MIME_TYPES.join(',')}
                  disabled={mutation.isPending}
                  onChange={handleFileChange}
                  className="block w-full text-xs text-text-secondary file:mr-3 file:rounded-[var(--radius-input)] file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-text-primary hover:file:bg-surface-muted disabled:opacity-50"
                />
              </FormField>
            </div>

            {selectedFile ? (
              <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
                <span className="truncate">
                  Selected: <strong className="text-text-primary">{selectedFile.name}</strong> (
                  {formatFileSize(selectedFile.size)})
                  {uploadedEvidence?.fileFingerprint ===
                  `${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}:${attachmentType}`
                    ? ' — uploaded & attached'
                    : ''}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={mutation.isPending}
                  onClick={() => {
                    setSelectedFile(null);
                    setUploadedEvidence(null);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                    }
                  }}
                >
                  Clear
                </Button>
              </div>
            ) : uploadedEvidence ? (
              <p className="text-xs text-text-secondary">
                Previously attached: {uploadedEvidence.fileName} ({uploadedEvidence.attachmentType}
                ).
              </p>
            ) : null}
          </div>

          <FormField id="complete-notes" label="POD notes">
            <Textarea
              id="complete-notes"
              maxLength={1000}
              rows={2}
              placeholder="Optional delivery confirmation notes"
              value={notes}
              disabled={mutation.isPending}
              onChange={(e) => setNotes(e.target.value)}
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
              {mutation.isPending ? (stepLabel ?? 'Completing...') : 'Complete Delivery'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function FailDeliveryDialog({ open, onOpenChange, delivery }: DeliveryActionDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [failureReason, setFailureReason] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setFailureReason('');
      setNotes('');
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      failDelivery(delivery.id, {
        failureReason: failureReason.trim(),
        notes: notes.trim() ? notes.trim() : null,
      }),
    onSuccess: () => {
      invalidateDeliveryQueries(queryClient, delivery);
      toast({ title: `Delivery ${delivery.deliveryNumber} marked as failed`, variant: 'success' });
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Failed to record delivery failure.');
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (failureReason.trim().length < 3) {
      setError('Failure reason must be at least 3 characters.');
      return;
    }
    setError(null);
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
          <DialogTitle>Record Failure — {delivery.deliveryNumber}</DialogTitle>
          <DialogDescription>
            Mark this in-transit delivery as failed. Stock is not automatically restocked.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {error}
            </div>
          ) : null}

          <div className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-xs text-text-primary">
            Recording a failure frees the driver and leaves inventory unchanged. After failing, you
            can reschedule/reassign the delivery or explicitly return stock to a warehouse.
          </div>

          <FormField id="fail-reason" label="Failure reason" required>
            <Textarea
              id="fail-reason"
              maxLength={500}
              rows={2}
              placeholder="e.g. Recipient unavailable after two attempts"
              value={failureReason}
              disabled={mutation.isPending}
              onChange={(e) => setFailureReason(e.target.value)}
            />
          </FormField>

          <FormField id="fail-notes" label="Additional notes">
            <Textarea
              id="fail-notes"
              maxLength={1000}
              rows={2}
              placeholder="Optional driver remarks"
              value={notes}
              disabled={mutation.isPending}
              onChange={(e) => setNotes(e.target.value)}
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
            <Button type="submit" variant="danger" disabled={mutation.isPending}>
              {mutation.isPending ? 'Recording...' : 'Record Failure'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReturnDeliveryDialog({
  open,
  onOpenChange,
  delivery,
}: DeliveryActionDialogProps) {
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const { toast } = useToast();
  const canViewWarehouses = permissions.includes('inventory.warehouse.view');

  const [warehouseId, setWarehouseId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setWarehouseId(delivery.warehouseId);
      setNotes('');
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, delivery.warehouseId]);

  const warehousesQuery = useQuery({
    queryKey: ['bf-warehouses', activeCompanyId, 'active-return-options'],
    enabled: Boolean(open && activeCompanyId && canViewWarehouses),
    queryFn: () => listWarehouses({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const mutation = useMutation({
    mutationFn: () =>
      returnDelivery(delivery.id, {
        warehouseId: warehouseId || undefined,
        notes: notes.trim() ? notes.trim() : null,
      }),
    onSuccess: () => {
      invalidateDeliveryQueries(queryClient, delivery, true);
      toast({
        title: `Delivery ${delivery.deliveryNumber} returned to warehouse`,
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Failed to return delivery to warehouse.');
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    mutation.mutate();
  };

  const activeWarehouses = warehousesQuery.data?.data ?? [];
  const warehouseOptions = React.useMemo(() => {
    const options = activeWarehouses.map((w) => ({
      value: w.id,
      label: `${w.name} (${w.code})${w.id === delivery.warehouseId ? ' — SO Warehouse' : ''}`,
    }));
    if (!options.some((o) => o.value === delivery.warehouseId)) {
      options.unshift({
        value: delivery.warehouseId,
        label: `${delivery.warehouseName} — SO Warehouse`,
      });
    }
    return options;
  }, [activeWarehouses, delivery.warehouseId, delivery.warehouseName]);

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
          <DialogTitle>Return to Warehouse — {delivery.deliveryNumber}</DialogTitle>
          <DialogDescription>
            Return stock from this failed delivery to a warehouse via an explicit SALE_RETURN stock
            movement.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {error}
            </div>
          ) : null}

          {warehousesQuery.isError ? (
            <div className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-xs text-text-primary">
              Could not load additional warehouses; defaulting to sales order warehouse{' '}
              <strong>{delivery.warehouseName}</strong>.
            </div>
          ) : null}

          <FormField
            id="return-warehouse"
            label="Return warehouse"
            hint="Defaults to the sales order's fulfilling warehouse."
          >
            <SelectInput
              id="return-warehouse"
              value={warehouseId || undefined}
              onValueChange={setWarehouseId}
              disabled={warehousesQuery.isLoading || mutation.isPending}
              placeholder="Select warehouse"
              options={warehouseOptions}
            />
          </FormField>

          <FormField id="return-notes" label="Return notes">
            <Textarea
              id="return-notes"
              maxLength={1000}
              rows={2}
              placeholder="Optional restocking or inspection notes"
              value={notes}
              disabled={mutation.isPending}
              onChange={(e) => setNotes(e.target.value)}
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
              {mutation.isPending ? 'Returning...' : 'Confirm Return'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
