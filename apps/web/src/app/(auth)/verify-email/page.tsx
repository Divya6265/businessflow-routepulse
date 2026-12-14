'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { VerifyEmailSchema, type VerifyEmailInput } from '@workspace/shared';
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

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const queryToken = searchParams.get('token') ?? '';
  const [status, setStatus] = React.useState<'idle' | 'verifying' | 'verified' | 'error'>(
    queryToken ? 'verifying' : 'idle',
  );
  const [message, setMessage] = React.useState<string | null>(null);
  const attemptedRef = React.useRef(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VerifyEmailInput>({
    resolver: zodResolver(VerifyEmailSchema),
    defaultValues: { token: queryToken },
  });

  const submitToken = React.useCallback(async (token: string) => {
    setStatus('verifying');
    setMessage(null);
    try {
      await apiRequest<{ verified: boolean }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token }),
        skipAuth: true,
        skipRefresh: true,
        skipTenantHeader: true,
      });
      setStatus('verified');
      setMessage('Your email address is verified. You can now sign in.');
    } catch (error) {
      setStatus('error');
      setMessage(
        error instanceof ApiClientError
          ? error.message
          : 'Verification failed. The token may be invalid or expired.',
      );
    }
  }, []);

  React.useEffect(() => {
    if (queryToken && !attemptedRef.current) {
      attemptedRef.current = true;
      void submitToken(queryToken);
    }
  }, [queryToken, submitToken]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email verification</CardTitle>
        <CardDescription>Confirm your email address to enable account sign-in.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status === 'verifying' ? (
          <p className="text-sm text-text-secondary">Verifying your email token...</p>
        ) : null}

        {status === 'verified' ? (
          <div className="rounded-[var(--radius-input)] border border-success/30 bg-success/10 p-3 text-sm text-success">
            {message}
          </div>
        ) : null}

        {status === 'error' && message ? (
          <div
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
          >
            {message}
          </div>
        ) : null}

        {status !== 'verified' ? (
          <form
            onSubmit={handleSubmit((values) => submitToken(values.token))}
            className="space-y-4"
            noValidate
          >
            <FormField
              id="verify-token"
              label="Verification token"
              required
              error={errors.token?.message}
            >
              <Input
                placeholder="Paste your verification token"
                hasError={Boolean(errors.token)}
                {...register('token')}
              />
            </FormField>
            <Button type="submit" className="w-full" loading={isSubmitting || status === 'verifying'}>
              Verify email
            </Button>
          </form>
        ) : null}
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4">
        <Link href="/login" className="text-sm font-medium text-primary hover:underline">
          Proceed to sign in
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense fallback={<Card><CardContent className="p-6 text-sm text-text-secondary">Loading verification...</CardContent></Card>}>
      <VerifyEmailContent />
    </React.Suspense>
  );
}
