'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChangePasswordSchema,
  UpdateProfileSchema,
  type AuthUser,
  type ChangePasswordInput,
  type UpdateProfileInput,
  type UserSessionSummary,
} from '@workspace/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  DataTable,
  FormField,
  Input,
  PageHeader,
  useTheme,
  useToast,
  type DataTableColumn,
  type ThemeMode,
} from '@workspace/ui';
import { ApiClientError, apiRequest } from '../../../../lib/api-client';
import { useAuth } from '../../../../providers/auth-provider';

export default function SettingsProfilePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user, refreshSession } = useAuth();
  const { theme, setTheme } = useTheme();
  const [revokingSession, setRevokingSession] = React.useState<UserSessionSummary | null>(null);
  const [revokingLoading, setRevokingLoading] = React.useState(false);

  const profileForm = useForm<UpdateProfileInput>({
    resolver: zodResolver(UpdateProfileSchema),
    defaultValues: {
      name: user?.name ?? '',
    },
  });

  React.useEffect(() => {
    if (user) {
      profileForm.reset({ name: user.name });
    }
  }, [user, profileForm]);

  const passwordForm = useForm<ChangePasswordInput>({
    resolver: zodResolver(ChangePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
    },
  });

  const sessionsQuery = useQuery({
    queryKey: ['user-sessions'],
    queryFn: () => apiRequest<UserSessionSummary[]>('/users/me/sessions', { skipTenantHeader: true }),
  });

  const handleProfileSave = async (values: UpdateProfileInput) => {
    try {
      await apiRequest<AuthUser>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(values),
        skipTenantHeader: true,
      });
      await refreshSession();
      toast({ variant: 'success', title: 'Profile updated' });
    } catch (error) {
      toast({
        variant: 'danger',
        title: 'Unable to update profile',
        description: error instanceof ApiClientError ? error.message : 'Request failed.',
      });
    }
  };

  const handlePasswordChange = async (values: ChangePasswordInput) => {
    try {
      await apiRequest<{ changed: boolean }>('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify(values),
        skipTenantHeader: true,
      });
      passwordForm.reset({ currentPassword: '', newPassword: '' });
      await queryClient.invalidateQueries({ queryKey: ['user-sessions'] });
      toast({
        variant: 'success',
        title: 'Password changed',
        description: 'Other active sessions were revoked.',
      });
    } catch (error) {
      toast({
        variant: 'danger',
        title: 'Unable to change password',
        description: error instanceof ApiClientError ? error.message : 'Request failed.',
      });
    }
  };

  const handleRevokeSession = async () => {
    if (!revokingSession) {
      return;
    }
    setRevokingLoading(true);
    try {
      await apiRequest(`/users/me/sessions/${revokingSession.id}`, {
        method: 'DELETE',
        skipTenantHeader: true,
      });
      toast({ variant: 'success', title: 'Session revoked' });
      setRevokingSession(null);
      await queryClient.invalidateQueries({ queryKey: ['user-sessions'] });
    } catch (error) {
      toast({
        variant: 'danger',
        title: 'Unable to revoke session',
        description: error instanceof ApiClientError ? error.message : 'Request failed.',
      });
      setRevokingSession(null);
    } finally {
      setRevokingLoading(false);
    }
  };

  const sessionColumns: DataTableColumn<UserSessionSummary>[] = [
    {
      key: 'device',
      header: 'Device / Client',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-text-primary">
            {row.deviceName ?? row.userAgent ?? 'Browser session'}
          </span>
          {row.isCurrent ? <Badge variant="primary">Current</Badge> : null}
        </div>
      ),
    },
    {
      key: 'ip',
      header: 'IP Address',
      render: (row) => row.ipAddress ?? '—',
    },
    {
      key: 'lastUsed',
      header: 'Last Active',
      render: (row) =>
        row.lastUsedAt ? new Date(row.lastUsedAt).toLocaleString() : '—',
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        row.isCurrent ? (
          <span className="text-xs text-text-secondary">Active here</span>
        ) : (
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={() => setRevokingSession(row)}
          >
            Revoke
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Settings"
        description="Manage your profile, password, active device sessions, and appearance."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>{user?.email}</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={profileForm.handleSubmit(handleProfileSave)}
              className="space-y-4"
              noValidate
            >
              <FormField
                id="settings-name"
                label="Full name"
                required
                error={profileForm.formState.errors.name?.message}
              >
                <Input
                  hasError={Boolean(profileForm.formState.errors.name)}
                  {...profileForm.register('name')}
                />
              </FormField>
              <Button type="submit" loading={profileForm.formState.isSubmitting}>
                Save profile
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>Choose Light, Dark, or System color theme.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {(['light', 'dark', 'system'] as const satisfies readonly ThemeMode[]).map((mode) => (
              <Button
                key={mode}
                type="button"
                variant={theme === mode ? 'primary' : 'outline'}
                onClick={() => setTheme(mode)}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </Button>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Change Password</CardTitle>
          <CardDescription>
            Changing your password revokes all other active sessions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={passwordForm.handleSubmit(handlePasswordChange)}
            className="grid max-w-xl gap-4 sm:grid-cols-2"
            noValidate
          >
            <FormField
              id="current-password"
              label="Current password"
              required
              error={passwordForm.formState.errors.currentPassword?.message}
            >
              <Input
                type="password"
                autoComplete="current-password"
                hasError={Boolean(passwordForm.formState.errors.currentPassword)}
                {...passwordForm.register('currentPassword')}
              />
            </FormField>

            <FormField
              id="new-password"
              label="New password"
              required
              error={passwordForm.formState.errors.newPassword?.message}
            >
              <Input
                type="password"
                autoComplete="new-password"
                hasError={Boolean(passwordForm.formState.errors.newPassword)}
                {...passwordForm.register('newPassword')}
              />
            </FormField>

            <div className="sm:col-span-2">
              <Button type="submit" loading={passwordForm.formState.isSubmitting}>
                Update password
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Active Sessions</CardTitle>
          <CardDescription>Devices currently signed into your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={sessionColumns}
            data={sessionsQuery.data ?? []}
            rowKey={(row) => row.id}
            isLoading={sessionsQuery.isLoading}
            error={
              sessionsQuery.isError
                ? sessionsQuery.error instanceof Error
                  ? sessionsQuery.error.message
                  : 'Failed to load sessions.'
                : null
            }
            onRetry={() => void sessionsQuery.refetch()}
          />
        </CardContent>
      </Card>

      <ConfirmationDialog
        open={Boolean(revokingSession)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setRevokingSession(null);
          }
        }}
        title="Revoke device session"
        description="This device will be signed out immediately."
        confirmLabel="Revoke session"
        variant="danger"
        isLoading={revokingLoading}
        onConfirm={handleRevokeSession}
      />
    </div>
  );
}
