import * as React from 'react';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiRequest,
  clearClientSession,
  getAccessToken,
  getActiveCompanyId,
  setAccessToken,
  setActiveCompanyId,
} from '../lib/api-client';
import { AppProviders, useAuth } from '../providers/auth-provider';
import LoginPage from '../app/(auth)/login/page';
import RegisterPage from '../app/(auth)/register/page';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/login',
}));

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('apps/web single-flight API client, tenant cache reset, and auth forms', () => {
  beforeEach(() => {
    clearClientSession();
    mockReplace.mockReset();
    vi.restoreAllMocks();
  });

  it('coalesces 5 concurrent 401 responses into exactly 1 POST /auth/refresh and retries all 5 calls', async () => {
    setAccessToken('expired-token');
    let refreshCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return makeJsonResponse(200, {
          success: true,
          data: { accessToken: 'fresh-token-123', expiresIn: 900 },
        });
      }

      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (headers.Authorization !== 'Bearer fresh-token-123') {
        return makeJsonResponse(401, {
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'Expired', details: [] },
        });
      }
      return makeJsonResponse(200, { success: true, data: { ok: url } });
    });

    vi.stubGlobal('fetch', fetchMock);

    const results = await Promise.all([
      apiRequest<{ ok: string }>('/users/me'),
      apiRequest<{ ok: string }>('/companies'),
      apiRequest<{ ok: string }>('/permissions'),
      apiRequest<{ ok: string }>('/users/me/sessions'),
      apiRequest<{ ok: string }>('/companies/current'),
    ]);

    expect(refreshCount).toBe(1);
    expect(getAccessToken()).toBe('fresh-token-123');
    expect(results).toHaveLength(5);
  });

  it('clears in-memory accessToken when refresh fails without infinite retry loops', async () => {
    setAccessToken('stale-token');
    let refreshCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          refreshCount += 1;
          return makeJsonResponse(401, {
            success: false,
            error: { code: 'UNAUTHENTICATED', message: 'Revoked', details: [] },
          });
        }
        return makeJsonResponse(401, {
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'Unauthorized', details: [] },
        });
      }),
    );

    await expect(apiRequest('/users/me')).rejects.toThrow(/Unauthorized/i);
    expect(refreshCount).toBe(1);
    expect(getAccessToken()).toBeNull();
  });

  it('updates X-Company-Id header and calls queryClient.clear() on switchCompany', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['stale-tenant-query'], { from: 'comp-a' });
    const clearSpy = vi.spyOn(queryClient, 'clear');

    const observedHeaders: Array<string | undefined> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = (init?.headers ?? {}) as Record<string, string>;
        observedHeaders.push(headers['X-Company-Id']);

        if (url.endsWith('/auth/refresh')) {
          return makeJsonResponse(200, {
            success: true,
            data: { accessToken: 'tok-1', expiresIn: 900 },
          });
        }
        if (url.endsWith('/auth/me')) {
          return makeJsonResponse(200, {
            success: true,
            data: {
              user: {
                id: 'u1',
                name: 'Alice',
                email: 'alice@example.com',
                status: 'ACTIVE',
                emailVerifiedAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              activeCompanyId: getActiveCompanyId() ?? 'comp-a',
              memberships: [
                {
                  membershipId: 'm1',
                  companyId: 'comp-a',
                  companyName: 'Alpha',
                  companySlug: 'alpha',
                  companyStatus: 'ACTIVE',
                  membershipStatus: 'ACTIVE',
                  roles: [],
                },
                {
                  membershipId: 'm2',
                  companyId: 'comp-b',
                  companyName: 'Beta',
                  companySlug: 'beta',
                  companyStatus: 'ACTIVE',
                  membershipStatus: 'ACTIVE',
                  roles: [],
                },
              ],
              permissions: ['settings.company.view'],
            },
          });
        }
        if (url.endsWith('/companies/current')) {
          return makeJsonResponse(200, {
            success: true,
            data: { activeCompany: { id: 'comp-b' }, permissions: [] },
          });
        }
        return makeJsonResponse(200, { success: true, data: {} });
      }),
    );

    function SwitchHarness() {
      const { activeCompanyId, isLoading, switchCompany } = useAuth();
      if (isLoading) {
        return <span>loading</span>;
      }
      return (
        <div>
          <span data-testid="active-company">{activeCompanyId}</span>
          <button type="button" onClick={() => void switchCompany('comp-b')}>
            Switch B
          </button>
        </div>
      );
    }

    render(
      <AppProviders queryClient={queryClient}>
        <SwitchHarness />
      </AppProviders>,
    );

    await waitFor(() => expect(screen.getByTestId('active-company')).toHaveTextContent('comp-a'));

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Switch B' }));

    await waitFor(() => expect(screen.getByTestId('active-company')).toHaveTextContent('comp-b'));
    expect(clearSpy).toHaveBeenCalled();
    expect(queryClient.getQueryData(['stale-tenant-query'])).toBeUndefined();

    setActiveCompanyId('comp-b');
    await apiRequest('/companies/comp-b/audit-logs');
    expect(observedHeaders[observedHeaders.length - 1]).toBe('comp-b');
  });

  it('shows Resend verification email CTA on LoginPage when backend returns EMAIL_NOT_VERIFIED', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return makeJsonResponse(401, {
            success: false,
            error: { code: 'UNAUTHENTICATED', message: 'No cookie', details: [] },
          });
        }
        if (url.endsWith('/auth/login')) {
          return makeJsonResponse(403, {
            success: false,
            error: {
              code: 'EMAIL_NOT_VERIFIED',
              message: 'Please verify your email address before signing in.',
              details: [],
            },
          });
        }
        if (url.endsWith('/auth/resend-verification')) {
          return makeJsonResponse(200, {
            success: true,
            data: { message: 'Verification sent' },
          });
        }
        return makeJsonResponse(200, { success: true, data: {} });
      }),
    );

    render(
      <AppProviders>
        <LoginPage />
      </AppProviders>,
    );

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Email address/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/Password/i), 'Password123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByText(/Please verify your email address before signing in/i),
    ).toBeInTheDocument();
    const resendBtn = screen.getByRole('button', { name: /Resend verification email/i });
    expect(resendBtn).toBeInTheDocument();
    await user.click(resendBtn);
  });

  it('enforces RegisterSchema password complexity rules client-side', async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/refresh')) {
        return makeJsonResponse(401, {
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'No cookie', details: [] },
        });
      }
      return makeJsonResponse(201, { success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchSpy);

    render(
      <AppProviders>
        <RegisterPage />
      </AppProviders>,
    );

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Full name/i), 'Alice Owner');
    await user.type(screen.getByLabelText(/Work email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/Password/i), 'weakpass');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText(/uppercase letter/i),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('/auth/register'),
      expect.anything(),
    );
  });
});
