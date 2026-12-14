'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoginSchema, type LoginInput } from '@workspace/shared';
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
import { useAuth } from '../../../providers/auth-provider';

function getSafeRedirect(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  return raw.startsWith('/') && !raw.startsWith('//') ? raw : null;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const { toast } = useToast();

  const [serverError, setServerError] = React.useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(LoginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginInput) => {
    setServerError(null);
    setUnverifiedEmail(null);
    try {
      const me = await login(values);
      const redirectTo = getSafeRedirect(searchParams.get('redirect'));
      if (redirectTo) {
        router.replace(redirectTo);
      } else if (me.memberships.length === 0) {
        router.replace('/onboarding/company');
      } else {
        router.replace('/dashboard');
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
        if (error.code === 'EMAIL_NOT_VERIFIED') {
          setUnverifiedEmail(getValues('email').trim().toLowerCase());
        }
      } else {
        setServerError('Unable to sign in right now. Please try again.');
      }
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedEmail || resending) {
      return;
    }
    setResending(true);
    try {
      await apiRequest<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: unverifiedEmail }),
        skipAuth: true,
        skipRefresh: true,
        skipTenantHeader: true,
      });
      toast({
        variant: 'success',
        title: 'Verification email sent',
        description: `Check ${unverifiedEmail} for your verification link.`,
      });
    } catch (error) {
      toast({
        variant: 'danger',
        title: 'Could not resend verification email',
        description: error instanceof Error ? error.message : 'Please try again shortly.',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in to your account</CardTitle>
        <CardDescription>
          Enter your credentials to access your companies and operations.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {serverError ? (
            <div
              role="alert"
              className="space-y-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              <p>{serverError}</p>
              {unverifiedEmail ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={resending}
                  onClick={handleResendVerification}
                >
                  Resend verification email
                </Button>
              ) : null}
            </div>
          ) : null}

          <FormField id="login-email" label="Email address" required error={errors.email?.message}>
            <Input
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              hasError={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField
            id="login-password"
            label="Password"
            required
            error={errors.password?.message}
          >
            <Input
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              hasError={Boolean(errors.password)}
              {...register('password')}
            />
          </FormField>

          <div className="flex justify-end">
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-primary hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          <Button type="submit" className="w-full" loading={isSubmitting}>
            Sign in
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4 text-sm text-text-secondary">
        <span>
          New to BusinessFlow?{' '}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </span>
      </CardFooter>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={<Card><CardContent className="p-6 text-sm text-text-secondary">Loading sign-in...</CardContent></Card>}>
      <LoginFormContent />
    </React.Suspense>
  );
}
