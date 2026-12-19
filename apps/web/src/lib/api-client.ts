import type { ErrorCode, ErrorDetail, PaginationMeta } from '@workspace/shared';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? 'http://localhost:4000/api/v1';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | string,
    message: string,
    public readonly details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

let accessToken: string | null = null;
let activeCompanyId: string | null = null;
let inFlightRefresh: Promise<string | null> | null = null;
const authListeners = new Set<() => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getActiveCompanyId(): string | null {
  return activeCompanyId;
}

export function setActiveCompanyId(companyId: string | null): void {
  activeCompanyId = companyId;
}

export function clearClientSession(): void {
  accessToken = null;
  activeCompanyId = null;
}

export function subscribeAuthInvalidated(listener: () => void): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

function notifyAuthInvalidated(): void {
  for (const listener of authListeners) {
    listener();
  }
}

export function broadcastAuthEvent(type: 'logout' | 'company_switched', companyId?: string): void {
  if (typeof BroadcastChannel === 'undefined') {
    return;
  }
  try {
    const channel = new BroadcastChannel('bf-auth');
    channel.postMessage({ type, companyId });
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts.
  }
}

async function executeRefreshFetch(): Promise<string | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      accessToken = null;
      return null;
    }

    const payload = (await response.json()) as {
      success?: boolean;
      data?: { accessToken?: string };
    };
    const nextToken = payload?.data?.accessToken ?? null;
    accessToken = nextToken;
    return nextToken;
  } catch {
    accessToken = null;
    return null;
  }
}

export async function refreshAccessToken(): Promise<string | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks && typeof locks.request === 'function') {
      return locks.request('bf-auth-refresh', () => executeRefreshFetch());
    }
    return executeRefreshFetch();
  })();

  try {
    return await inFlightRefresh;
  } finally {
    inFlightRefresh = null;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: Record<string, string>;
  idempotencyKey?: string;
  skipAuth?: boolean;
  skipRefresh?: boolean;
  skipTenantHeader?: boolean;
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const body = (await response.json()) as {
      error?: {
        code?: string;
        message?: string;
        details?: ErrorDetail[];
      };
    };
    return new ApiClientError(
      response.status,
      body?.error?.code ?? 'INTERNAL_ERROR',
      body?.error?.message ?? response.statusText ?? 'Request failed',
      body?.error?.details ?? [],
    );
  } catch {
    return new ApiClientError(
      response.status,
      'INTERNAL_ERROR',
      response.statusText || 'Request failed',
      [],
    );
  }
}

async function rawFetch(path: string, options: ApiRequestOptions = {}): Promise<Response> {
  const {
    headers: optionHeaders,
    idempotencyKey,
    skipAuth,
    skipRefresh: _skipRefresh,
    skipTenantHeader,
    ...fetchOptions
  } = options;
  void _skipRefresh;

  const headers: Record<string, string> = {
    ...(fetchOptions.body && !(fetchOptions.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...optionHeaders,
  };

  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  if (!skipAuth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  if (!skipTenantHeader && activeCompanyId && !headers['X-Company-Id']) {
    headers['X-Company-Id'] = activeCompanyId;
  }

  return fetch(`${API_BASE_URL}${path}`, {
    ...fetchOptions,
    headers,
    credentials: 'include',
  });
}

async function performWithSingleRetry(path: string, options: ApiRequestOptions = {}): Promise<Response> {
  let response = await rawFetch(path, options);

  const isAuthBypassPath = path === '/auth/login' || path === '/auth/refresh';
  if (response.status === 401 && !options.skipRefresh && !options.skipAuth && !isAuthBypassPath) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      response = await rawFetch(path, options);
    } else {
      clearClientSession();
      notifyAuthInvalidated();
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const response = await performWithSingleRetry(path, options);
  if (response.status === 204) {
    return undefined as T;
  }
  const json = (await response.json()) as { success: boolean; data: T };
  return json.data;
}

export async function apiRequestPaginated<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ data: T[]; meta: PaginationMeta }> {
  const response = await performWithSingleRetry(path, options);
  const json = (await response.json()) as {
    success: boolean;
    data: T[];
    meta: PaginationMeta;
  };
  return {
    data: json.data,
    meta: json.meta,
  };
}
