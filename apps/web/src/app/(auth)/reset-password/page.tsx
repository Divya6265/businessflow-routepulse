'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ResetPasswordSchema, type ResetPasswordInput } from '@workspace/shared';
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
  useToast,
} from '@workspace/ui';
import { ApiClientError, apiRequest } from '../../../lib/api-client';

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(ResetPasswordSchema),
    defaultValues: {
      token: searchParams.get('token') ?? '',
      newPassword: '',
    },
  });

  const onSubmit = async (values: ResetPasswordInput) => {
    setServerError(null);
    try {
      await apiRequest<{ reset: boolean }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(values),
        skipAuth: true,
        skipRefresh: true,
        skipTenantHeader: true,
      });
      toast({
        variant: 'success',
        title: 'Password updated',
        description: 'All active sessions were revoked. Sign in with your new password.',
      });
      router.replace('/login');
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to reset password. Check your token and try again.',
      );
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reset password</CardTitle>
        <CardDescription>Choose a new password for your account.</CardDescription>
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

          <FormField id="reset-token" label="Reset token" required error={errors.token?.message}>
            <Input
              placeholder="Paste reset token"
              hasError={Boolean(errors.token)}
              {...register('token')}
            />
          </FormField>

          <FormField
            id="reset-password"
            label="New password"
            required
            hint="At least 8 characters with uppercase, lowercase, and a number."
            error={errors.newPassword?.message}
          >
            <Input
              type="password"
              autoComplete="new-password"
              placeholder="Enter new password"
              hasError={Boolean(errors.newPassword)}
              {...register('newPassword')}
            />
          </FormField>

          <Button type="submit" className="w-full" loading={isSubmitting}>
            Reset password
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4">
        <Link href="/login" className="text-sm font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <React.Suspense fallback={<Card><CardContent className="p-6 text-sm text-text-secondary">Loading...</CardContent></Card>}>
      <ResetPasswordContent />
    </React.Suspense>
  );
}
