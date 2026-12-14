'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  useToast,
} from '@workspace/ui';
import { ApiClientError, apiRequest, setActiveCompanyId } from '../../../lib/api-client';
import { useAuth } from '../../../providers/auth-provider';

function AcceptInvitationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { isLoading, isAuthenticated, refreshSession } = useAuth();

  const token = searchParams.get('token') ?? '';
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const handleAccept = async () => {
    if (!token || submitting) {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiRequest<{ companyId: string; membershipId: string }>(
        '/invitations/accept',
        {
          method: 'POST',
          body: JSON.stringify({ token }),
          skipTenantHeader: true,
        },
      );
      setActiveCompanyId(res.companyId);
      queryClient.clear();
      await refreshSession();
      toast({
        variant: 'success',
        title: 'Invitation accepted',
        description: 'You now have access to this company workspace.',
      });
      router.replace('/dashboard');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to accept invitation. Please verify you are signed in with the invited email.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const redirectTarget = `/invitations/accept?token=${encodeURIComponent(token)}`;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>Company invitation</CardTitle>
            <CardDescription>
              Accept your invitation to join a company workspace on BusinessFlow + RoutePulse.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!token ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                No invitation token was found in the URL.
              </div>
            ) : isLoading ? (
              <p className="text-sm text-text-secondary">Checking your session...</p>
            ) : !isAuthenticated ? (
              <div className="space-y-3 text-sm text-text-secondary">
                <p>
                  Sign in with the email address that received this invitation to accept access.
                </p>
                <div className="flex flex-col gap-2">
                  <Button asChild className="w-full">
                    <Link href={`/login?redirect=${encodeURIComponent(redirectTarget)}`}>
                      Sign in to accept
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="w-full">
                    <Link href="/register">Create a new account</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {errorMessage ? (
                  <div
                    role="alert"
                    className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
                  >
                    {errorMessage}
                  </div>
                ) : null}
                <Button type="button" className="w-full" loading={submitting} onClick={handleAccept}>
                  Accept company invitation
                </Button>
              </div>
            )}
          </CardContent>
          <CardFooter className="justify-center border-t border-border pt-4">
            <Link href="/dashboard" className="text-sm font-medium text-primary hover:underline">
              Go to dashboard
            </Link>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}

export default function AcceptInvitationPage() {
  return (
    <React.Suspense fallback={<div className="p-8 text-center text-sm text-text-secondary">Loading invitation...</div>}>
      <AcceptInvitationContent />
    </React.Suspense>
  );
}
