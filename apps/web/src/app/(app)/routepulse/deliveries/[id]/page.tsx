'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  ErrorState,
  LoadingState,
  PageHeader,
  PermissionGuard,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@workspace/ui';
import { cancelDelivery, getDelivery, startDelivery } from '../../../../../lib/routepulse-api';
import {
  AssignDeliveryDialog,
  CompleteDeliveryDialog,
  FailDeliveryDialog,
  ReturnDeliveryDialog,
} from '../../../../../modules/routepulse/deliveries/delivery-action-dialogs';
import { useAuth } from '../../../../../providers/auth-provider';

function formatTimestamp(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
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

function isSafeDownloadUrl(url: string | null | undefined): url is string {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function DeliveryDetailPage() {
  const params = useParams<{ id: string }>();
  const deliveryId = params.id;
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const { toast } = useToast();

  const [assignOpen, setAssignOpen] = React.useState(false);
  const [startOpen, setStartOpen] = React.useState(false);
  const [completeOpen, setCompleteOpen] = React.useState(false);
  const [failOpen, setFailOpen] = React.useState(false);
  const [returnOpen, setReturnOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const deliveryQuery = useQuery({
    queryKey: ['rp-delivery', deliveryId],
    enabled: Boolean(activeCompanyId && deliveryId),
    queryFn: () => getDelivery(deliveryId),
  });

  const invalidateRelated = (salesOrderId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['rp-delivery', deliveryId] });
    void queryClient.invalidateQueries({ queryKey: ['rp-deliveries'] });
    void queryClient.invalidateQueries({ queryKey: ['rp-so-allocations'] });
    void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', salesOrderId] });
    void queryClient.invalidateQueries({ queryKey: ['bf-sales-orders'] });
    void queryClient.invalidateQueries({ queryKey: ['rp-drivers'] });
    void queryClient.invalidateQueries({ queryKey: ['rp-vehicles'] });
  };

  const startMutation = useMutation({
    mutationFn: () => startDelivery(deliveryId),
    onSuccess: (updated) => {
      invalidateRelated(updated.salesOrderId);
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
      toast({ title: `Delivery ${updated.deliveryNumber} is now in transit`, variant: 'success' });
      setActionError(null);
      setStartOpen(false);
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Unable to start delivery.';
      setActionError(message);
      setStartOpen(false);
      toast({ title: 'Unable to start delivery', description: message, variant: 'danger' });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelDelivery(deliveryId),
    onSuccess: (updated) => {
      invalidateRelated(updated.salesOrderId);
      toast({ title: `Delivery ${updated.deliveryNumber} cancelled`, variant: 'success' });
      setActionError(null);
      setCancelOpen(false);
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Unable to cancel delivery.';
      setActionError(message);
      setCancelOpen(false);
      toast({ title: 'Unable to cancel delivery', description: message, variant: 'danger' });
    },
  });

  if (deliveryQuery.isLoading || !activeCompanyId) {
    return <LoadingState rows={5} label="Loading delivery..." />;
  }

  if (deliveryQuery.isError || !deliveryQuery.data) {
    return (
      <ErrorState
        message={
          deliveryQuery.error instanceof Error
            ? deliveryQuery.error.message
            : 'Failed to load delivery.'
        }
        onRetry={() => void deliveryQuery.refetch()}
      />
    );
  }

  const delivery = deliveryQuery.data;
  const pod = delivery.proofOfDelivery;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Delivery ${delivery.deliveryNumber}`}
        description={`Sales Order: ${delivery.salesOrderNumber} • Customer: ${delivery.customerName} • Warehouse: ${delivery.warehouseName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/routepulse/deliveries">Back to list</Link>
            </Button>

            {delivery.status === 'PENDING' ? (
              <>
                <PermissionGuard userPermissions={permissions} required="routepulse.delivery.assign">
                  <Button
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setAssignOpen(true);
                    }}
                  >
                    Assign
                  </Button>
                </PermissionGuard>
                <PermissionGuard userPermissions={permissions} required="routepulse.delivery.cancel">
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setCancelOpen(true);
                    }}
                  >
                    Cancel
                  </Button>
                </PermissionGuard>
              </>
            ) : null}

            {delivery.status === 'ASSIGNED' ? (
              <>
                <PermissionGuard
                  userPermissions={permissions}
                  required="routepulse.delivery.update_status"
                >
                  <Button
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setStartOpen(true);
                    }}
                  >
                    Start Delivery
                  </Button>
                </PermissionGuard>
                <PermissionGuard userPermissions={permissions} required="routepulse.delivery.assign">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setAssignOpen(true);
                    }}
                  >
                    Reassign
                  </Button>
                </PermissionGuard>
                <PermissionGuard userPermissions={permissions} required="routepulse.delivery.cancel">
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setCancelOpen(true);
                    }}
                  >
                    Cancel
                  </Button>
                </PermissionGuard>
              </>
            ) : null}

            {delivery.status === 'IN_TRANSIT' ? (
              <>
                <PermissionGuard
                  userPermissions={permissions}
                  required="routepulse.delivery.update_status"
                >
                  <Button
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setCompleteOpen(true);
                    }}
                  >
                    Complete + POD
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setActionError(null);
                      setFailOpen(true);
                    }}
                  >
                    Record Failure
                  </Button>
                </PermissionGuard>
              </>
            ) : null}

            {delivery.status === 'FAILED' ? (
              <PermissionGuard userPermissions={permissions} required="routepulse.delivery.assign">
                <Button
                  size="sm"
                  onClick={() => {
                    setActionError(null);
                    setAssignOpen(true);
                  }}
                >
                  Reschedule / Reassign
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActionError(null);
                    setReturnOpen(true);
                  }}
                >
                  Return to Warehouse
                </Button>
              </PermissionGuard>
            ) : null}
          </div>
        }
      />

      {actionError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
        >
          {actionError}
        </div>
      ) : null}

      {delivery.failureReason ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
        >
          <p className="font-medium">Failure Reason</p>
          <p className="mt-1">{delivery.failureReason}</p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Status</CardDescription>
            <CardContent className="p-0 pt-1">
              <StatusBadge status={delivery.status} />
            </CardContent>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Sales Order</CardDescription>
            <CardTitle className="text-base">
              <Link
                href={`/businessflow/sales-orders/${delivery.salesOrderId}`}
                className="font-mono text-primary hover:underline"
              >
                {delivery.salesOrderNumber}
              </Link>
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Delivery Date</CardDescription>
            <CardTitle className="text-base">{delivery.deliveryDate}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Current Assignment</CardDescription>
            <CardTitle className="text-base">
              {delivery.currentDriverName ?? 'Unassigned'}
            </CardTitle>
            {delivery.currentVehicleRegistrationNumber ? (
              <CardDescription className="font-mono text-xs">
                {delivery.currentVehicleRegistrationNumber}
              </CardDescription>
            ) : null}
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Delivery Details</CardTitle>
          <CardDescription>Recipient and destination snapshot captured for this delivery.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-text-secondary">Recipient Name</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {delivery.recipientName || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Recipient Phone</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {delivery.recipientPhone || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Fulfilling Warehouse</dt>
              <dd className="mt-0.5 font-medium text-text-primary">{delivery.warehouseName}</dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-text-secondary">Delivery Address Snapshot</dt>
              <dd className="mt-0.5 whitespace-pre-line font-medium text-text-primary">
                {delivery.deliveryAddressSnapshot || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Created At</dt>
              <dd className="mt-0.5 text-text-primary">{formatTimestamp(delivery.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-text-secondary">Last Updated</dt>
              <dd className="mt-0.5 text-text-primary">{formatTimestamp(delivery.updatedAt)}</dd>
            </div>
            <div>
              <dt className="text-text-secondary">Total Units</dt>
              <dd className="mt-0.5 font-medium text-text-primary">{delivery.totalQuantity}</dd>
            </div>
            {delivery.notes ? (
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-text-secondary">Notes</dt>
                <dd className="mt-0.5 whitespace-pre-line text-text-primary">{delivery.notes}</dd>
              </div>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Delivery Items</CardTitle>
          <CardDescription>
            Line-item quantities allocated from {delivery.salesOrderNumber}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {delivery.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <p className="font-medium text-text-primary">{item.productNameSnapshot}</p>
                    <p className="text-xs text-text-secondary">{item.variantNameSnapshot}</p>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{item.skuSnapshot}</TableCell>
                  <TableCell className="text-right font-medium">{item.quantity}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assignment History</CardTitle>
          <CardDescription>
            Driver and vehicle assignments recorded across this delivery&apos;s lifecycle.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {delivery.assignments.length === 0 ? (
            <p className="text-sm text-text-secondary">No driver or vehicle assigned yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Driver</TableHead>
                  <TableHead>Vehicle</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Assigned At</TableHead>
                  <TableHead>Started At</TableHead>
                  <TableHead>Completed At</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {delivery.assignments.map((assignment) => (
                  <TableRow key={assignment.id}>
                    <TableCell className="font-medium text-text-primary">
                      {assignment.driverName}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {assignment.vehicleRegistrationNumber}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={assignment.status} />
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatTimestamp(assignment.assignedAt)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatTimestamp(assignment.startedAt)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatTimestamp(assignment.completedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Proof of Delivery</CardTitle>
          <CardDescription>
            Recipient confirmation details and uploaded delivery evidence.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {pod ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-text-secondary">Received By</dt>
                <dd className="mt-0.5 font-medium text-text-primary">{pod.receivedBy}</dd>
              </div>
              <div>
                <dt className="text-text-secondary">Delivered At</dt>
                <dd className="mt-0.5 text-text-primary">{formatTimestamp(pod.deliveredAt)}</dd>
              </div>
              <div>
                <dt className="text-text-secondary">Signature File</dt>
                <dd className="mt-0.5">
                  {isSafeDownloadUrl(pod.recipientSignatureUrl) ? (
                    <a
                      href={pod.recipientSignatureUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      Download signature
                    </a>
                  ) : (
                    <span className="text-text-secondary">
                      {pod.recipientSignatureFileId ? 'Link unavailable' : 'None'}
                    </span>
                  )}
                </dd>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-text-secondary">POD Notes</dt>
                <dd className="mt-0.5 whitespace-pre-line text-text-primary">
                  {pod.notes || '—'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-text-secondary">
              Proof of delivery has not been recorded yet.
            </p>
          )}

          <div className="space-y-3 border-t border-border pt-4">
            <h3 className="text-sm font-medium text-text-primary">Uploaded Attachments</h3>
            {delivery.attachments.length === 0 ? (
              <p className="text-sm text-text-secondary">No evidence files attached.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>File</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Uploaded At</TableHead>
                    <TableHead className="text-right">Download</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {delivery.attachments.map((attachment) => (
                    <TableRow key={attachment.id}>
                      <TableCell>
                        <p className="font-medium text-text-primary">{attachment.fileName}</p>
                        <p className="text-xs text-text-secondary">{attachment.mimeType}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant="neutral">{attachment.attachmentType}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {formatFileSize(attachment.fileSize)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {formatTimestamp(attachment.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        {isSafeDownloadUrl(attachment.downloadUrl) ? (
                          <Button asChild variant="outline" size="sm">
                            <a
                              href={attachment.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Download
                            </a>
                          </Button>
                        ) : (
                          <span className="text-xs text-text-secondary">Unavailable</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>
      </Card>

      <AssignDeliveryDialog open={assignOpen} onOpenChange={setAssignOpen} delivery={delivery} />
      <CompleteDeliveryDialog
        open={completeOpen}
        onOpenChange={setCompleteOpen}
        delivery={delivery}
      />
      <FailDeliveryDialog open={failOpen} onOpenChange={setFailOpen} delivery={delivery} />
      <ReturnDeliveryDialog open={returnOpen} onOpenChange={setReturnOpen} delivery={delivery} />

      <ConfirmationDialog
        open={startOpen}
        onOpenChange={setStartOpen}
        title="Start delivery?"
        description={`Starting ${delivery.deliveryNumber} marks it IN TRANSIT and deducts reserved inventory from ${delivery.warehouseName}.`}
        confirmLabel="Start Delivery"
        isLoading={startMutation.isPending}
        onConfirm={() => startMutation.mutate()}
      />

      <ConfirmationDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel delivery?"
        description={`Cancelling ${delivery.deliveryNumber} releases its allocated quantities back to sales order ${delivery.salesOrderNumber}.`}
        confirmLabel="Cancel Delivery"
        variant="danger"
        isLoading={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}
