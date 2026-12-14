'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  CreateCompanySchema,
  type CompanySummary,
  type CreateCompanyInput,
} from '@workspace/shared';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  LoadingState,
  useToast,
} from '@workspace/ui';
import { ApiClientError, apiRequest, setActiveCompanyId } from '../../../lib/api-client';
import { useAuth } from '../../../providers/auth-provider';

export default function CompanyOnboardingPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { isLoading, isAuthenticated, memberships, refreshSession } = useAuth();
  const [serverError, setServerError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login?redirect=/onboarding/company');
    }
  }, [isLoading, isAuthenticated, router]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(CreateCompanySchema),
    defaultValues: {
      name: '',
      slug: undefined,
      email: '',
      phone: '',
      address: '',
    },
  });

  const onSubmit = async (values: CreateCompanyInput) => {
    setServerError(null);
    try {
      const payload = {
        name: values.name,
        ...(values.slug ? { slug: values.slug } : {}),
        ...(values.email ? { email: values.email } : {}),
        ...(values.phone ? { phone: values.phone } : {}),
        ...(values.address ? { address: values.address } : {}),
      };

      const created = await apiRequest<CompanySummary>('/companies', {
        method: 'POST',
        body: JSON.stringify(payload),
        skipTenantHeader: true,
      });

      setActiveCompanyId(created.id);
      queryClient.clear();
      await refreshSession();

      toast({
        variant: 'success',
        title: 'Company created',
        description: `${created.name} is ready. You are assigned as Owner.`,
      });
      router.replace('/dashboard');
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to create company. Please try again.',
      );
    }
  };

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md">
          <LoadingState rows={3} label="Loading onboarding..." />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-lg">
        <Card>
          <CardHeader>
            <CardTitle>Create your company workspace</CardTitle>
            <CardDescription>
              Set up an isolated tenant workspace. You will start as the company Owner.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {serverError ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
                >
                  {serverError}
                </div>
              ) : null}

              <FormField
                id="company-name"
                label="Company name"
                required
                error={errors.name?.message}
              >
                <Input
                  placeholder="Acme Logistics Ltd"
                  hasError={Boolean(errors.name)}
                  {...register('name')}
                />
              </FormField>

              <FormField
                id="company-slug"
                label="Workspace slug (optional)"
                hint="Lowercase letters, numbers, and hyphens. Auto-generated if left blank."
                error={errors.slug?.message}
              >
                <Input
                  placeholder="acme-logistics"
                  hasError={Boolean(errors.slug)}
                  {...register('slug', {
                    setValueAs: (val: string) => (val.trim() === '' ? undefined : val.trim()),
                  })}
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="company-email" label="Company email" error={errors.email?.message}>
                  <Input
                    type="email"
                    placeholder="ops@acme.com"
                    hasError={Boolean(errors.email)}
                    {...register('email')}
                  />
                </FormField>

                <FormField id="company-phone" label="Phone" error={errors.phone?.message}>
                  <Input
                    placeholder="+1 555 0100"
                    hasError={Boolean(errors.phone)}
                    {...register('phone')}
                  />
                </FormField>
              </div>

              <FormField id="company-address" label="Address" error={errors.address?.message}>
                <Input
                  placeholder="100 Commerce Way"
                  hasError={Boolean(errors.address)}
                  {...register('address')}
                />
              </FormField>

              <Button type="submit" className="w-full" loading={isSubmitting}>
                Create company workspace
              </Button>
            </form>
          </CardContent>
          {memberships.length > 0 ? (
            <CardFooter className="justify-center border-t border-border pt-4">
              <Link href="/dashboard" className="text-sm font-medium text-primary hover:underline">
                Back to dashboard
              </Link>
            </CardFooter>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
