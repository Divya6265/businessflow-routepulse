'use client';

import * as React from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { RegisterSchema, type RegisterInput } from '@workspace/shared';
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

export default function RegisterPage() {
  const [registeredEmail, setRegisteredEmail] = React.useState<string | null>(null);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(RegisterSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: RegisterInput) => {
    setServerError(null);
    try {
      const res = await apiRequest<{ user: { email: string }; verificationRequired: boolean }>(
        '/auth/register',
        {
          method: 'POST',
          body: JSON.stringify(values),
          skipAuth: true,
          skipRefresh: true,
          skipTenantHeader: true,
        },
      );
      setRegisteredEmail(res.user.email);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Registration failed. Please try again.');
      }
    }
  };

  if (registeredEmail) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Verify your email</CardTitle>
          <CardDescription>
            We sent a verification link to <strong>{registeredEmail}</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-text-secondary">
          <p>
            You must verify your email address before signing in. Open the link in your inbox (or
            Mailpit locally) to activate your account.
          </p>
        </CardContent>
        <CardFooter className="justify-between border-t border-border pt-4">
          <Link href="/verify-email" className="text-sm font-medium text-primary hover:underline">
            Have a token? Verify manually
          </Link>
          <Link href="/login" className="text-sm font-medium text-primary hover:underline">
            Back to sign in
          </Link>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your account</CardTitle>
        <CardDescription>
          Register a personal account, then create or join a company workspace.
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

          <FormField id="reg-name" label="Full name" required error={errors.name?.message}>
            <Input
              placeholder="Alice Owner"
              autoComplete="name"
              hasError={Boolean(errors.name)}
              {...register('name')}
            />
          </FormField>

          <FormField id="reg-email" label="Work email" required error={errors.email?.message}>
            <Input
              type="email"
              placeholder="alice@company.com"
              autoComplete="email"
              hasError={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField
            id="reg-password"
            label="Password"
            required
            hint="At least 8 characters with uppercase, lowercase, and a number."
            error={errors.password?.message}
          >
            <Input
              type="password"
              placeholder="Create a strong password"
              autoComplete="new-password"
              hasError={Boolean(errors.password)}
              {...register('password')}
            />
          </FormField>

          <Button type="submit" className="w-full" loading={isSubmitting}>
            Create account
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4 text-sm text-text-secondary">
        <span>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </span>
      </CardFooter>
    </Card>
  );
}
