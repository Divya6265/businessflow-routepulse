'use client';

import * as React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  UpdateMembershipSchema,
  type MembershipDetail,
  type RoleSummary,
  type UpdateMembershipInput,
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
  SelectInput,
  useToast,
} from '@workspace/ui';
import { ApiClientError, apiRequest } from '../../lib/api-client';

export interface EditMembershipDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  membership: MembershipDetail | null;
  roles: readonly RoleSummary[];
  onUpdated: () => void;
}

const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'ACTIVE' },
  { value: 'SUSPENDED', label: 'SUSPENDED' },
];

export function EditMembershipDialog({
  open,
  onOpenChange,
  companyId,
  membership,
  roles,
  onUpdated,
}: EditMembershipDialogProps) {
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const currentRoleId = membership?.roles[0]?.id ?? roles[0]?.id ?? '';

  const {
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<UpdateMembershipInput>({
    resolver: zodResolver(UpdateMembershipSchema),
    defaultValues: {
      status: membership?.status ?? 'ACTIVE',
      roleId: currentRoleId,
    },
  });

  const lastOpenedMembershipIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (open && membership && lastOpenedMembershipIdRef.current !== membership.id) {
      lastOpenedMembershipIdRef.current = membership.id;
      setServerError(null);
      reset({
        status: membership.status === 'REVOKED' ? 'ACTIVE' : membership.status,
        roleId: membership.roles[0]?.id ?? roles[0]?.id,
      });
    } else if (!open) {
      lastOpenedMembershipIdRef.current = null;
    }
  }, [open, membership, roles, reset]);

  React.useEffect(() => {
    if (open && membership && !getValues('roleId')) {
      const fallbackRoleId = membership.roles[0]?.id ?? roles[0]?.id;
      if (fallbackRoleId) {
        setValue('roleId', fallbackRoleId);
      }
    }
  }, [open, membership, roles, getValues, setValue]);

  const roleOptions = roles.map((role) => ({
    value: role.id,
    label: role.name,
  }));

  const onSubmit = async (values: UpdateMembershipInput) => {
    if (!membership) {
      return;
    }
    setServerError(null);
    try {
      await apiRequest<MembershipDetail>(
        `/companies/${companyId}/memberships/${membership.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(values),
        },
      );
      toast({
        variant: 'success',
        title: 'Membership updated',
        description: `Updated ${membership.userName}.`,
      });
      onOpenChange(false);
      onUpdated();
    } catch (error) {
      setServerError(
        error instanceof ApiClientError ? error.message : 'Unable to update membership.',
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit member access</DialogTitle>
          <DialogDescription>
            {membership ? `${membership.userName} (${membership.userEmail})` : 'Update role or status'}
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

          <FormField id="edit-member-role" label="Assigned role" error={errors.roleId?.message}>
            <Controller
              name="roleId"
              control={control}
              render={({ field }) => (
                <SelectInput
                  id="edit-member-role"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={roleOptions}
                  placeholder="Select role"
                  hasError={Boolean(errors.roleId)}
                />
              )}
            />
          </FormField>

          <FormField id="edit-member-status" label="Status" error={errors.status?.message}>
            <Controller
              name="status"
              control={control}
              render={({ field }) => (
                <SelectInput
                  id="edit-member-status"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={STATUS_OPTIONS}
                  placeholder="Select status"
                  hasError={Boolean(errors.status)}
                />
              )}
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
