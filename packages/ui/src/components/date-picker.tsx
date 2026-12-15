import * as React from 'react';
import { cn } from '../lib/utils';

export interface DatePickerProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  hasError?: boolean;
}

export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(
  ({ className, hasError = false, ...props }, ref) => {
    return (
      <input
        ref={ref}
        type="date"
        aria-invalid={props['aria-invalid'] ?? (hasError || undefined)}
        className={cn(
          'flex h-10 w-full rounded-[var(--radius-input)] border bg-surface px-3 py-2 text-sm text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
          hasError || props['aria-invalid']
            ? 'border-danger focus-visible:ring-danger'
            : 'border-border',
          className,
        )}
        {...props}
      />
    );
  },
);
DatePicker.displayName = 'DatePicker';
