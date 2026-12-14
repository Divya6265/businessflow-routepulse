import type { ReactNode } from 'react';

export interface PermissionGuardProps {
  userPermissions: readonly string[];
  required: string | readonly string[];
  mode?: 'all' | 'any';
  fallback?: ReactNode;
  children: ReactNode;
}

export function hasRequiredPermissions(
  userPermissions: readonly string[],
  required: string | readonly string[],
  mode: 'all' | 'any' = 'all',
): boolean {
  const requiredList = typeof required === 'string' ? [required] : required;
  if (requiredList.length === 0) {
    return true;
  }

  const owned = new Set(userPermissions);
  return mode === 'any'
    ? requiredList.some((perm) => owned.has(perm))
    : requiredList.every((perm) => owned.has(perm));
}

export function PermissionGuard({
  userPermissions,
  required,
  mode = 'all',
  fallback = null,
  children,
}: PermissionGuardProps) {
  if (!hasRequiredPermissions(userPermissions, required, mode)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
