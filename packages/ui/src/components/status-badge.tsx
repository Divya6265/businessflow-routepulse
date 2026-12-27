import { Badge, type BadgeProps } from './badge';

export type StatusTone = NonNullable<BadgeProps['variant']>;

const STATUS_TONE_MAP: Record<string, StatusTone> = {
  DRAFT: 'neutral',
  INACTIVE: 'neutral',
  PENDING: 'warning',
  PARTIALLY_RECEIVED: 'warning',
  PARTIALLY_DELIVERED: 'warning',
  CONFIRMED: 'info',
  ASSIGNED: 'info',
  PROCESSING: 'info',
  IN_TRANSIT: 'primary',
  ACTIVE: 'success',
  RECEIVED: 'success',
  DELIVERED: 'success',
  COMPLETED: 'success',
  ACCEPTED: 'success',
  CANCELLED: 'danger',
  FAILED: 'danger',
  RETURNED: 'danger',
  SUSPENDED: 'danger',
  REVOKED: 'danger',
  EXPIRED: 'neutral',
  ISSUED: 'info',
  PARTIALLY_PAID: 'warning',
  PAID: 'success',
  OVERDUE: 'danger',
  VOID: 'neutral',
  VOIDED: 'neutral',
  RECORDED: 'success',
  PLANNED: 'info',
  IN_PROGRESS: 'primary',
  REQUESTED: 'warning',
  APPROVED: 'info',
  REFUNDED: 'success',
  REJECTED: 'danger',
  TRIALING: 'info',
  PAST_DUE: 'danger',
};

function formatStatusLabel(status: string): string {
  return status
    .trim()
    .toUpperCase()
    .replace(/_/g, ' ');
}

export interface StatusBadgeProps {
  status: string;
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const normalized = status.trim().toUpperCase();
  const tone = STATUS_TONE_MAP[normalized] ?? 'neutral';

  return (
    <Badge variant={tone} className={className}>
      {label ?? formatStatusLabel(normalized)}
    </Badge>
  );
}
