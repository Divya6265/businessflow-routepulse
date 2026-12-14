'use client';

import * as React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  InviteMemberSchema,
  type InvitationSummary,
  type InviteMemberInput,
  type RoleSummary,
} from '@workspace/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  SelectInput,
  useToast,
} from '@workspace/ui';
import { ApiClientError, apiRequest } from '../../lib/api-client';

export interface InviteMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  roles: readonly RoleSummary[];
  onInvited: () => void;
}

export function InviteMemberDialog({
  open,
  onOpenChange,
  companyId,
  roles,
  onInvited,
}: InviteMemberDialogProps) {
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const defaultRoleId =
    roles.find((r) => r.slug === 'manager')?.id ?? roles[0]?.id ?? '';

  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<InviteMemberInput>({
    resolver: zodResolver(InviteMemberSchema),
    defaultValues: {
      email: '',
      roleId: defaultRoleId,
    },
  });

  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setServerError(null);
      reset({
        email: '',
        roleId: defaultRoleId,
      });
    }
    wasOpenRef.current = open;
  }, [open, defaultRoleId, reset]);

  React.useEffect(() => {
    if (open && defaultRoleId && !getValues('roleId')) {
      setValue('roleId', defaultRoleId);
    }
  }, [open, defaultRoleId, getValues, setValue]);

  const roleOptions = roles.map((role) => ({
    value: role.id,
    label: role.name,
  }));

  const onSubmit = async (values: InviteMemberInput) => {
    setServerError(null);
    try {
      await apiRequest<InvitationSummary>(`/companies/${companyId}/memberships/invitations`, {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast({
        variant: 'success',
        title: 'Invitation sent',
        description: `Invitation queued for ${values.email}.`,
      });
      onOpenChange(false);
      onInvited();
    } catch (error) {
      setServerError(
        error instanceof ApiClientError ? error.message : 'Unable to send invitation.',
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite team member</DialogTitle>
          <DialogDescription>
            Send an email invitation with an assigned role for this company.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4" noValidate>
          {serverError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {serverError}
            </div>
          ) : null}

          <FormField id="invite-email" label="Email address" required error={errors.email?.message}>
            <Input
              type="email"
              placeholder="teammate@company.com"
              hasError={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField id="invite-role" label="Role" required error={errors.roleId?.message}>
            <Controller
              name="roleId"
              control={control}
              render={({ field }) => (
                <SelectInput
                  id="invite-role"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={roleOptions}
                  placeholder="Select a role"
                  hasError={Boolean(errors.roleId)}
                />
              )}
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Send invitation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
