'use client';

import * as React from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ForgotPasswordSchema, type ForgotPasswordInput } from '@workspace/shared';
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
} from '@workspace/ui';
import { ApiClientError, apiRequest } from '../../../lib/api-client';

export default function ForgotPasswordPage() {
  const [submittedMessage, setSubmittedMessage] = React.useState<string | null>(null);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(ForgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordInput) => {
    setServerError(null);
    try {
      const res = await apiRequest<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify(values),
        skipAuth: true,
        skipRefresh: true,
        skipTenantHeader: true,
      });
      setSubmittedMessage(res.message);
    } catch (error) {
      setServerError(
        error instanceof ApiClientError ? error.message : 'Request failed. Please try again.',
      );
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Forgot password</CardTitle>
        <CardDescription>
          Enter your email address and we will send reset instructions if an account exists.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {submittedMessage ? (
          <div className="rounded-[var(--radius-input)] border border-info/30 bg-info/10 p-3 text-sm text-info">
            {submittedMessage}
          </div>
        ) : (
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
              id="forgot-email"
              label="Email address"
              required
              error={errors.email?.message}
            >
              <Input
                type="email"
                placeholder="you@company.com"
                hasError={Boolean(errors.email)}
                {...register('email')}
              />
            </FormField>
            <Button type="submit" className="w-full" loading={isSubmitting}>
              Send reset link
            </Button>
          </form>
        )}
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4">
        <Link href="/login" className="text-sm font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </CardFooter>
    </Card>
  );
}
