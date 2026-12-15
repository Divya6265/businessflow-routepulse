import * as React from 'react';
import { cn } from '../lib/utils';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError = false, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        aria-invalid={props['aria-invalid'] ?? (hasError || undefined)}
        className={cn(
          'flex min-h-[88px] w-full rounded-[var(--radius-input)] border bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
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
Textarea.displayName = 'Textarea';
