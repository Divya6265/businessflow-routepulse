import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-text-primary">
      <div className="mb-8 text-center">
        <div className="inline-flex items-center gap-2 rounded-[var(--radius-input)] bg-primary-tint px-3 py-1 text-xs font-semibold text-primary">
          BusinessFlow + RoutePulse
        </div>
        <p className="mt-2 text-xs text-text-secondary">
          Multi-tenant business &amp; delivery operations platform
        </p>
      </div>
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
