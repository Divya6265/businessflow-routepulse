'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  InvitationSummary,
  MembershipDetail,
  RoleSummary,
} from '@workspace/shared';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  FilterPanel,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@workspace/ui';
import { ApiClientError, apiRequest, apiRequestPaginated } from '@/lib/api-client';
import { EditMembershipDialog } from '@/modules/core/edit-membership-dialog';
import { InviteMemberDialog } from '@/modules/core/invite-member-dialog';
import { useAuth } from '@/providers/auth-provider';

export default function TeamPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { activeCompanyId, permissions } = useAuth();

  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [editingMember, setEditingMember] = React.useState<MembershipDetail | null>(null);
  const [revokingMember, setRevokingMember] = React.useState<MembershipDetail | null>(null);
  const [revokingInvite, setRevokingInvite] = React.useState<InvitationSummary | null>(null);
  const [revokingLoading, setRevokingLoading] = React.useState(false);

  const canManage = permissions.includes('users.membership.manage');
  const canViewRoles = permissions.includes('roles.role.view');

  const membersQuery = useQuery({
    queryKey: ['team-memberships', activeCompanyId, page, search],
    enabled: Boolean(activeCompanyId),
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (search.trim()) {
        params.set('search', search.trim());
      }
      return apiRequestPaginated<MembershipDetail>(
        `/companies/${activeCompanyId}/memberships?${params.toString()}`,
      );
    },
  });

  const invitationsQuery = useQuery({
    queryKey: ['team-invitations', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      apiRequest<InvitationSummary[]>(`/companies/${activeCompanyId}/memberships/invitations`),
  });

  const rolesQuery = useQuery({
    queryKey: ['company-roles', activeCompanyId],
    enabled: Boolean(activeCompanyId && canViewRoles),
    queryFn: () => apiRequest<RoleSummary[]>(`/companies/${activeCompanyId}/roles`),
  });

  const refreshTeam = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['team-memberships', activeCompanyId] });
    void queryClient.invalidateQueries({ queryKey: ['team-invitations', activeCompanyId] });
  }, [activeCompanyId, queryClient]);

  const handleConfirmRevokeMember = async () => {
    if (!activeCompanyId || !revokingMember) {
      return;
    }
    setRevokingLoading(true);
    try {
      await apiRequest(`/companies/${activeCompanyId}/memberships/${revokingMember.id}`, {
        method: 'DELETE',
      });
      toast({
        variant: 'success',
        title: 'Membership revoked',
        description: `${revokingMember.userName} was removed from this company.`,
      });
      setRevokingMember(null);
      refreshTeam();
    } catch (error) {
      toast({
        variant: 'danger',
        title: 'Unable to revoke membership',
        description:
          error instanceof ApiClientError ? error.message : 'Revocation failed.',
      });
      setRevokingMember(null);
    } finally {
      setRevokingLoading(false);
    }
  };

  const handleConfirmRevokeInvite = async () => {
    if (!activeCompanyId || !revokingInvite) {
      return;
    }
    setRevokingLoading(true);
    try {
      await apiRequest(
        `/companies/${activeCompanyId}/memberships/invitations/${revokingInvite.id}`,
        { method: 'DELETE' },
      );
      toast({
        variant: 'success',
        title: 'Invitation revoked',
      });
      setRevokingInvite(null);
      refreshTeam();
    } catch (error) {
      toast({
        variant: 'danger',
        title: 'Unable to revoke invitation',
        description:
          error instanceof ApiClientError ? error.message : 'Revocation failed.',
      });
      setRevokingInvite(null);
    } finally {
      setRevokingLoading(false);
    }
  };

  const memberColumns: DataTableColumn<MembershipDetail>[] = [
    {
      key: 'member',
      header: 'Member',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.userName}</p>
          <p className="text-xs text-text-secondary">{row.userEmail}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (row) => row.roles.map((r) => r.name).join(', ') || '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        canManage ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingMember(row)}
            >
              Edit role
            </Button>
            {row.status !== 'REVOKED' ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => setRevokingMember(row)}
              >
                Revoke
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-text-secondary">Read only</span>
        ),
    },
  ];

  const invitationColumns: DataTableColumn<InvitationSummary>[] = [
    { key: 'email', header: 'Email', render: (row) => row.email },
    { key: 'roleName', header: 'Role', render: (row) => row.roleName },
    { key: 'status', header: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    {
      key: 'expiresAt',
      header: 'Expires',
      render: (row) => new Date(row.expiresAt).toLocaleDateString(),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        canManage && row.status === 'PENDING' ? (
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={() => setRevokingInvite(row)}
          >
            Revoke invite
          </Button>
        ) : null,
    },
  ];

  const availableRoles = rolesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team & Roles"
        description="Manage company members, assign RBAC roles, and track pending invitations."
        actions={
          <PermissionGuard userPermissions={permissions} required="users.membership.manage">
            <Button type="button" onClick={() => setInviteOpen(true)}>
              Invite member
            </Button>
          </PermissionGuard>
        }
      />

      <FilterPanel
        hasActiveFilters={search.length > 0}
        onReset={() => {
          setSearch('');
          setPage(1);
        }}
      >
        <SearchInput
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          placeholder="Search members by name or email..."
          className="w-full max-w-sm"
        />
      </FilterPanel>

      <DataTable
        columns={memberColumns}
        data={membersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={membersQuery.isLoading || !activeCompanyId}
        error={
          membersQuery.isError
            ? membersQuery.error instanceof Error
              ? membersQuery.error.message
              : 'Failed to load memberships.'
            : null
        }
        onRetry={() => void membersQuery.refetch()}
        emptyState={
          <EmptyState
            title="No team members match your filter"
            description="Adjust your search query or invite a new teammate."
          />
        }
      />

      {membersQuery.data ? (
        <Pagination
          page={membersQuery.data.meta.page}
          limit={membersQuery.data.meta.limit}
          total={membersQuery.data.meta.total}
          totalPages={membersQuery.data.meta.totalPages}
          onPageChange={setPage}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Invitations</CardTitle>
          <CardDescription>Pending and historical invitations for this company.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={invitationColumns}
            data={invitationsQuery.data ?? []}
            rowKey={(row) => row.id}
            isLoading={invitationsQuery.isLoading || !activeCompanyId}
            error={
              invitationsQuery.isError
                ? invitationsQuery.error instanceof Error
                  ? invitationsQuery.error.message
                  : 'Failed to load invitations.'
                : null
            }
            onRetry={() => void invitationsQuery.refetch()}
            emptyState={
              <EmptyState
                title="No invitations sent"
                description="Use Invite member to add teammates to your workspace."
              />
            }
          />
        </CardContent>
      </Card>

      {activeCompanyId ? (
        <>
          <InviteMemberDialog
            open={inviteOpen}
            onOpenChange={setInviteOpen}
            companyId={activeCompanyId}
            roles={availableRoles}
            onInvited={refreshTeam}
          />
          <EditMembershipDialog
            open={Boolean(editingMember)}
            onOpenChange={(nextOpen: boolean) => {
              if (!nextOpen) {
                setEditingMember(null);
              }
            }}
            companyId={activeCompanyId}
            membership={editingMember}
            roles={availableRoles}
            onUpdated={refreshTeam}
          />
        </>
      ) : null}

      <ConfirmationDialog
        open={Boolean(revokingMember)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setRevokingMember(null);
          }
        }}
        title="Revoke company membership"
        description={
          revokingMember
            ? `Remove ${revokingMember.userName} (${revokingMember.userEmail}) from this company?`
            : ''
        }
        confirmLabel="Revoke membership"
        variant="danger"
        isLoading={revokingLoading}
        onConfirm={handleConfirmRevokeMember}
      />

      <ConfirmationDialog
        open={Boolean(revokingInvite)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setRevokingInvite(null);
          }
        }}
        title="Revoke pending invitation"
        description={
          revokingInvite ? `Cancel the invitation sent to ${revokingInvite.email}?` : ''
        }
        confirmLabel="Revoke invitation"
        variant="danger"
        isLoading={revokingLoading}
        onConfirm={handleConfirmRevokeInvite}
      />
    </div>
  );
}
