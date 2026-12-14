'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  UpdateCompanySchema,
  type CompanySummary,
  type UpdateCompanyInput,
} from '@workspace/shared';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  PermissionGuard,
  StatusBadge,
  useToast,
} from '@workspace/ui';
import { ApiClientError, apiRequest } from '../../../../lib/api-client';
import { useAuth } from '../../../../providers/auth-provider';

export default function CompanyProfilePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { activeCompanyId, permissions, refreshSession } = useAuth();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const companyQuery = useQuery({
    queryKey: ['company-profile', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    queryFn: () => apiRequest<CompanySummary>(`/companies/${activeCompanyId}`),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<UpdateCompanyInput>({
    resolver: zodResolver(UpdateCompanySchema),
  });

  React.useEffect(() => {
    if (companyQuery.data) {
      reset({
        name: companyQuery.data.name,
        email: companyQuery.data.email ?? '',
        phone: companyQuery.data.phone ?? '',
        address: companyQuery.data.address ?? '',
      });
    }
  }, [companyQuery.data, reset]);

  const onSubmit = async (values: UpdateCompanyInput) => {
    if (!activeCompanyId) {
      return;
    }
    setServerError(null);
    try {
      const payload: UpdateCompanyInput = {
        name: values.name,
        email: values.email === '' ? null : values.email,
        phone: values.phone === '' ? null : values.phone,
        address: values.address === '' ? null : values.address,
      };
      await apiRequest<CompanySummary>(`/companies/${activeCompanyId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await queryClient.invalidateQueries({ queryKey: ['company-profile', activeCompanyId] });
      await refreshSession();
      toast({
        variant: 'success',
        title: 'Company profile updated',
      });
    } catch (error) {
      setServerError(
        error instanceof ApiClientError ? error.message : 'Unable to update company profile.',
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Company Profile"
        description="View and manage your active company details."
        actions={companyQuery.data ? <StatusBadge status={companyQuery.data.status} /> : null}
      />

      {companyQuery.isLoading ? (
        <LoadingState rows={4} label="Loading company profile..." />
      ) : companyQuery.isError ? (
        <ErrorState
          message={
            companyQuery.error instanceof Error
              ? companyQuery.error.message
              : 'Failed to load company profile.'
          }
          onRetry={() => void companyQuery.refetch()}
        />
      ) : companyQuery.data ? (
        <Card>
          <CardHeader>
            <CardTitle>{companyQuery.data.name}</CardTitle>
            <CardDescription>Slug: {companyQuery.data.slug}</CardDescription>
          </CardHeader>
          <CardContent>
            <PermissionGuard
              userPermissions={permissions}
              required="settings.company.update"
              fallback={
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-text-secondary">Company email</dt>
                    <dd className="font-medium text-text-primary">
                      {companyQuery.data.email || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">Phone</dt>
                    <dd className="font-medium text-text-primary">
                      {companyQuery.data.phone || '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-text-secondary">Address</dt>
                    <dd className="font-medium text-text-primary">
                      {companyQuery.data.address || '—'}
                    </dd>
                  </div>
                </dl>
              }
            >
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                {serverError ? (
                  <div
                    role="alert"
                    className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
                  >
                    {serverError}
                  </div>
                ) : null}

                <FormField id="profile-name" label="Company name" required error={errors.name?.message}>
                  <Input hasError={Boolean(errors.name)} {...register('name')} />
                </FormField>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    id="profile-email"
                    label="Company email"
                    error={errors.email?.message}
                  >
                    <Input
                      type="email"
                      hasError={Boolean(errors.email)}
                      {...register('email', {
                        setValueAs: (v: string) => (v.trim() === '' ? null : v.trim()),
                      })}
                    />
                  </FormField>

                  <FormField id="profile-phone" label="Phone" error={errors.phone?.message}>
                    <Input
                      hasError={Boolean(errors.phone)}
                      {...register('phone', {
                        setValueAs: (v: string) => (v.trim() === '' ? null : v.trim()),
                      })}
                    />
                  </FormField>
                </div>

                <FormField id="profile-address" label="Address" error={errors.address?.message}>
                  <Input
                    hasError={Boolean(errors.address)}
                    {...register('address', {
                      setValueAs: (v: string) => (v.trim() === '' ? null : v.trim()),
                    })}
                  />
                </FormField>

                <div className="flex justify-end">
                  <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
                    Save changes
                  </Button>
                </div>
              </form>
            </PermissionGuard>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
