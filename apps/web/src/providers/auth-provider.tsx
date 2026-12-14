'use client';

import * as React from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import type {
  AuthMeResponse,
  AuthMembershipContext,
  AuthTokenResponse,
  AuthUser,
  CompanySummary,
  LoginInput,
} from '@workspace/shared';
import { ThemeProvider, ToastProvider } from '@workspace/ui';
import {
  apiRequest,
  broadcastAuthEvent,
  clearClientSession,
  refreshAccessToken,
  setAccessToken,
  setActiveCompanyId,
  subscribeAuthInvalidated,
} from '../lib/api-client';

interface AuthContextValue {
  user: AuthUser | null;
  activeCompanyId: string | null;
  activeCompany: AuthMembershipContext | null;
  memberships: AuthMembershipContext[];
  permissions: string[];
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (input: LoginInput) => Promise<AuthMeResponse>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<AuthMeResponse | null>;
  switchCompany: (companyId: string) => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [activeCompanyId, setActiveCompanyState] = React.useState<string | null>(null);
  const [memberships, setMemberships] = React.useState<AuthMembershipContext[]>([]);
  const [permissions, setPermissions] = React.useState<string[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);

  const applyMe = React.useCallback((me: AuthMeResponse) => {
    setUser(me.user);
    setActiveCompanyId(me.activeCompanyId);
    setActiveCompanyState(me.activeCompanyId);
    setMemberships(me.memberships);
    setPermissions(me.permissions);
  }, []);

  const resetAuthState = React.useCallback(() => {
    clearClientSession();
    setUser(null);
    setActiveCompanyState(null);
    setMemberships([]);
    setPermissions([]);
    queryClient.clear();
  }, [queryClient]);

  const refreshSession = React.useCallback(async (): Promise<AuthMeResponse | null> => {
    try {
      const me = await apiRequest<AuthMeResponse>('/auth/me', { skipTenantHeader: true });
      applyMe(me);
      return me;
    } catch {
      resetAuthState();
      return null;
    }
  }, [applyMe, resetAuthState]);

  React.useEffect(() => {
    let active = true;

    async function bootstrap() {
      const token = await refreshAccessToken();
      if (!active) {
        return;
      }
      if (token) {
        await refreshSession();
      } else {
        clearClientSession();
      }
      if (active) {
        setIsLoading(false);
      }
    }

    void bootstrap();

    const unsubscribe = subscribeAuthInvalidated(() => {
      resetAuthState();
    });

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('bf-auth');
        channel.onmessage = (event: MessageEvent<{ type?: string; companyId?: string }>) => {
          if (event.data?.type === 'logout') {
            resetAuthState();
          } else if (event.data?.type === 'company_switched' && event.data.companyId) {
            setActiveCompanyId(event.data.companyId);
            setActiveCompanyState(event.data.companyId);
            queryClient.clear();
            void refreshSession();
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      active = false;
      unsubscribe();
      channel?.close();
    };
  }, [queryClient, refreshSession, resetAuthState]);

  const login = React.useCallback(
    async (input: LoginInput): Promise<AuthMeResponse> => {
      const tokenRes = await apiRequest<AuthTokenResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
        skipRefresh: true,
        skipTenantHeader: true,
      });

      setAccessToken(tokenRes.accessToken);
      queryClient.clear();
      const me = await apiRequest<AuthMeResponse>('/auth/me', { skipTenantHeader: true });
      applyMe(me);
      return me;
    },
    [applyMe, queryClient],
  );

  const logout = React.useCallback(async (): Promise<void> => {
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        skipRefresh: true,
        skipTenantHeader: true,
      });
    } catch {
      // Clear local session even if backend session was already invalidated.
    } finally {
      resetAuthState();
      broadcastAuthEvent('logout');
    }
  }, [resetAuthState]);

  const switchCompany = React.useCallback(
    async (companyId: string): Promise<void> => {
      await apiRequest<{ activeCompany: CompanySummary; permissions: string[] }>(
        '/companies/current',
        {
          method: 'PATCH',
          body: JSON.stringify({ companyId }),
          skipTenantHeader: true,
        },
      );

      setActiveCompanyId(companyId);
      setActiveCompanyState(companyId);
      queryClient.clear();
      await refreshSession();
      broadcastAuthEvent('company_switched', companyId);
    },
    [queryClient, refreshSession],
  );

  const activeCompany = React.useMemo(
    () => memberships.find((m) => m.companyId === activeCompanyId) ?? null,
    [memberships, activeCompanyId],
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      activeCompanyId,
      activeCompany,
      memberships,
      permissions,
      isLoading,
      isAuthenticated: Boolean(user),
      login,
      logout,
      refreshSession,
      switchCompany,
    }),
    [
      user,
      activeCompanyId,
      activeCompany,
      memberships,
      permissions,
      isLoading,
      login,
      logout,
      refreshSession,
      switchCompany,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export interface AppProvidersProps {
  children: React.ReactNode;
  queryClient?: QueryClient;
}

export function AppProviders({ children, queryClient: providedQueryClient }: AppProvidersProps) {
  const [defaultClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: false,
          },
        },
      }),
  );

  const client = providedQueryClient ?? defaultClient;

  return (
    <ThemeProvider defaultTheme="system">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
