import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

const FINANCE_STATUS_CASES = [
  { status: 'ISSUED', label: 'ISSUED', toneClass: 'text-info' },
  { status: 'PARTIALLY_PAID', label: 'PARTIALLY PAID', toneClass: 'text-warning' },
  { status: 'PAID', label: 'PAID', toneClass: 'text-success' },
  { status: 'OVERDUE', label: 'OVERDUE', toneClass: 'text-danger' },
  { status: 'VOID', label: 'VOID', toneClass: 'text-text-secondary' },
  { status: 'VOIDED', label: 'VOIDED', toneClass: 'text-text-secondary' },
  { status: 'RECORDED', label: 'RECORDED', toneClass: 'text-success' },
] as const;

describe('StatusBadge', () => {
  it.each(FINANCE_STATUS_CASES)(
    'maps Finance status $status to readable label "$label" and semantic tone "$toneClass"',
    ({ status, label, toneClass }) => {
      render(<StatusBadge status={status} />);

      const badge = screen.getByText(label);
      expect(badge).toBeInTheDocument();
      expect(badge.className).toContain(toneClass);
    },
  );

  it('normalizes lowercase and padded Finance status values', () => {
    render(
      <div>
        <StatusBadge status="  partially_paid  " />
        <StatusBadge status="overdue" />
      </div>,
    );

    expect(screen.getByText('PARTIALLY PAID').className).toContain('text-warning');
    expect(screen.getByText('OVERDUE').className).toContain('text-danger');
  });

  it('preserves existing non-Finance status tones without regression', () => {
    render(
      <div>
        <StatusBadge status="DELIVERED" />
        <StatusBadge status="CANCELLED" />
      </div>,
    );

    expect(screen.getByText('DELIVERED').className).toContain('text-success');
    expect(screen.getByText('CANCELLED').className).toContain('text-danger');
  });

  it('uses distinct semantic tone classes across key Finance lifecycle states', () => {
    render(
      <div>
        <StatusBadge status="ISSUED" />
        <StatusBadge status="PARTIALLY_PAID" />
        <StatusBadge status="PAID" />
        <StatusBadge status="OVERDUE" />
        <StatusBadge status="VOID" />
      </div>,
    );

    const classes = new Set([
      screen.getByText('ISSUED').className,
      screen.getByText('PARTIALLY PAID').className,
      screen.getByText('PAID').className,
      screen.getByText('OVERDUE').className,
      screen.getByText('VOID').className,
    ]);

    expect(classes.size).toBe(5);
  });
});
