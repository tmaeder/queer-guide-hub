import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { fetchDirectoryMember } from '@/lib/adminUsers';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useUserRoles } from '@/hooks/useUserRoles';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { ExportExcelButton } from '@/components/admin/ExportExcelButton';
import { exportAdminUsers } from '@/lib/adminUsersExport';
import { AdminEntityTable } from '@/components/admin/data-table/AdminEntityTable';
import type { AdminTableConfig, AdminColumnMeta } from '@/components/admin/data-table/types';
import { createColumnHelper } from '@tanstack/react-table';
import type { AdminTableFeatures } from '@/components/admin/data-table/features';
import { Eye, ExternalLink, MapPin, Shield, UserPlus } from '@/components/icons';
import { UserStatsCards } from '@/components/admin/users/UserStatsCards';
import { UserDetailSheet } from '@/components/admin/users/UserDetailSheet';
import { CreateUserDialog } from '@/components/admin/users/CreateUserDialog';

interface UserRow {
  id: string;
  user_id: string;
  email: string | null;
  display_name: string | null;
  first_name: string | null;
  last_name: string | null;
  avatar_url: string | null;
  location: string | null;
  user_mode: string | null;
  is_online: boolean | null;
  moderation_status: string;
  profile_completion_percentage: number | null;
  pronouns: string | null;
  created_at: string;
  last_seen_at: string | null;
  /** Confirmation handle for the danger zone on the detail sheet. */
  username?: string | null;
}

const profileFields =
  'id,user_id,email,username,display_name,first_name,last_name,avatar_url,location,user_mode,is_online,moderation_status,profile_completion_percentage,pronouns,created_at,last_seen_at';

export function DirectoryMember({ id, onClose }: { id: string; onClose: () => void }) {
  const client = useQueryClient();
  const profile = useQuery({
    queryKey: ['admin-directory-member', id],
    queryFn: () => fetchDirectoryMember<UserRow>(id),
    gcTime: 0,
  });
  if (profile.isPending) return <p role="status">Loading account…</p>;
  if (!profile.data)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2">
        Could not load account.
        <Button variant="outline" size="sm" onClick={() => void profile.refetch()}>
          Retry
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Dismiss
        </Button>
      </div>
    );
  return (
    <UserDetailSheet
      user={profile.data}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onUserUpdated={() => {
        void profile.refetch();
        void client.invalidateQueries({ queryKey: ['admin-crm'] });
        void client.invalidateQueries({ queryKey: ['admin-table', 'profiles'] });
        void client.invalidateQueries({ queryKey: ['admin-user-stats'] });
      }}
    />
  );
}

const ROLE_COLORS: Record<string, string> = {
  admin: 'hsl(var(--destructive))',
  moderator: 'hsl(var(--foreground))',
  editor: 'hsl(var(--muted-foreground))',
  contributor: 'hsl(var(--foreground))',
};

const columnHelper = createColumnHelper<AdminTableFeatures, UserRow>();

export default function AdminUsers({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const member = embedded ? params.get('member') : null;
  const { isAdmin } = useAdminRoles();
  const queryClient = useQueryClient();
  const { data: roleMap } = useUserRoles();
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const columns = useMemo(
    () => [
      columnHelper.accessor('display_name', {
        header: 'User',
        cell: (info) => {
          const row = info.row.original;
          const name =
            info.getValue() || row.first_name || row.last_name || row.email || 'Anonymous';
          return (
            <div className="flex items-center gap-4">
              <Avatar style={{ width: 32, height: 32 }} className="shrink-0">
                <AvatarImage src={row.avatar_url ?? undefined} alt={name} />
                <AvatarFallback className="text-xs">{name.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{ textOverflow: 'ellipsis' }}
                  className="font-medium whitespace-nowrap overflow-hidden"
                >
                  {name}
                </div>
                {row.email && (
                  <span
                    className="block text-xs text-muted-foreground whitespace-nowrap overflow-hidden"
                    style={{ textOverflow: 'ellipsis' }}
                  >
                    {row.email}
                  </span>
                )}
                {row.pronouns && (
                  <span className="text-xs text-muted-foreground">{row.pronouns}</span>
                )}
              </div>
            </div>
          );
        },
        meta: { serverSortable: true, hideable: false } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('email', {
        header: 'Email',
        cell: (info) => info.getValue() || '-',
        meta: {
          serverSortable: true,
          hideable: true,
          defaultVisible: false,
        } satisfies AdminColumnMeta,
      }),
      columnHelper.display({
        id: 'role',
        header: 'Role',
        cell: (info) => {
          const roles = roleMap?.get(info.row.original.user_id);
          if (!roles || roles.length === 0)
            return <span className="text-xs text-muted-foreground">user</span>;
          const primary = roles.includes('admin') ? 'admin' : roles[0];
          return (
            <Badge
              className="text-xs2"
              variant="outline"
              style={{
                borderColor: ROLE_COLORS[primary] ?? 'hsl(var(--muted-foreground))',
                color: ROLE_COLORS[primary] ?? 'hsl(var(--muted-foreground))',
              }}
            >
              <Shield size={10} style={{ marginRight: 3 }} />
              {primary}
            </Badge>
          );
        },
        meta: { hideable: true } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('is_online', {
        header: 'Online',
        cell: (info) => (
          <div
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: info.getValue() ? 'hsl(var(--foreground))' : 'hsl(var(--muted))',
            }}
            title={info.getValue() ? 'Online' : 'Offline'}
          />
        ),
        meta: { serverSortable: true, hideable: true } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('moderation_status' as const, {
        id: 'moderation_status',
        header: 'Status',
        cell: (info) => {
          const val = (info.getValue() as string) ?? 'approved';
          if (val === 'approved') return null;
          return (
            <Badge className="text-xs2" variant={val === 'banned' ? 'destructive' : 'secondary'}>
              {val}
            </Badge>
          );
        },
        meta: { serverSortable: true, hideable: true } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('location', {
        header: 'Location',
        cell: (info) => {
          const val = info.getValue();
          return val ? (
            <div className="flex items-center gap-1">
              <MapPin size={12} className="shrink-0" />
              <span
                style={{ textOverflow: 'ellipsis', maxWidth: 150 }}
                className="whitespace-nowrap overflow-hidden"
              >
                {val}
              </span>
            </div>
          ) : (
            '-'
          );
        },
        meta: { serverSortable: true, hideable: true } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('user_mode', {
        header: 'Mode',
        cell: (info) =>
          info.getValue() ? <Badge variant="outline">{info.getValue()}</Badge> : '-',
        meta: {
          serverSortable: true,
          groupable: true,
          hideable: true,
          defaultVisible: false,
        } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('profile_completion_percentage', {
        header: 'Profile %',
        cell: (info) => {
          const val = info.getValue();
          return val != null ? `${val}%` : '-';
        },
        meta: { serverSortable: true, hideable: true } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('created_at', {
        header: 'Joined',
        cell: (info) => new Date(info.getValue()).toLocaleDateString(),
        meta: { serverSortable: true, hideable: true } satisfies AdminColumnMeta,
      }),
      columnHelper.accessor('last_seen_at', {
        header: 'Last Seen',
        cell: (info) => {
          const val = info.getValue();
          if (!val) return 'Never';
          const d = new Date(val);
          // eslint-disable-next-line react-hooks/purity -- relative-time label inside a TanStack Table cell renderer; impurity is acceptable here.
          const diff = Date.now() - d.getTime();
          const hours = Math.floor(diff / 3600000);
          if (hours < 1) return 'Just now';
          if (hours < 24) return `${hours}h ago`;
          return `${Math.floor(hours / 24)}d ago`;
        },
        meta: {
          serverSortable: true,
          defaultVisible: false,
          hideable: true,
        } satisfies AdminColumnMeta,
      }),
    ],
    [roleMap],
  );

  const tableConfig: AdminTableConfig<UserRow> = useMemo(
    () => ({
      tableName: 'profiles',
      select: profileFields,
      columns,
      defaultSort: { column: 'created_at', direction: 'desc' as const },
      defaultPageSize: 25,
      enableSelection: true,
      // Account deletion is never a bulk operation, and the bulk bar's raw
      // `DELETE FROM profiles WHERE id IN (...)` was the wrong door regardless
      // of how many rows: it walks into the NO-ACTION FK blockers that
      // delete_my_account clears first, leaves the user's storage objects
      // behind, and never touches auth.users. Deletion now lives on the single
      // user's detail sheet, behind admin_delete_user + the edge function that
      // finishes the job. Selection stays on for bulk EDIT and CSV export.
      allowBulkDelete: false,
      enableSearch: true,
      searchColumns: ['display_name', 'first_name', 'last_name', 'email'],
      entityFilters: [
        { key: 'is_online', label: 'Online', type: 'boolean', column: 'is_online' },
        {
          key: 'moderation_status',
          label: 'Status',
          type: 'select',
          column: 'moderation_status',
          options: [
            { value: 'approved', label: 'Approved' },
            { value: 'suspended', label: 'Suspended' },
            { value: 'banned', label: 'Banned' },
          ],
        },
        {
          key: 'user_mode',
          label: 'Mode',
          type: 'select',
          column: 'user_mode',
          options: 'dynamic',
          dynamicSource: { table: 'profiles', column: 'user_mode' },
        },
      ],
      bulkEditFields: [
        {
          key: 'moderation_status',
          label: 'Moderation Status',
          type: 'select',
          column: 'moderation_status',
          options: [
            { value: 'approved', label: 'Approved' },
            { value: 'suspended', label: 'Suspended' },
            { value: 'banned', label: 'Banned' },
          ],
        },
      ],
      ...(member ? { baseFilters: { user_id: member } } : {}),
      rowActions: [
        {
          key: 'details',
          label: 'View Details',
          icon: Eye,
          onClick: (row) => setSelectedUser(row),
        },
        ...(isAdmin
          ? [
              {
                key: 'crm',
                label: 'CRM relationship',
                icon: ExternalLink,
                onClick: (row: UserRow) =>
                  navigate(`/admin/postfach?view=crm&member=${encodeURIComponent(row.user_id)}`),
              },
            ]
          : []),
        {
          key: 'profile',
          label: 'View Public Profile',
          icon: ExternalLink,
          onClick: (row) => navigate(`/profile/${row.user_id}`),
        },
      ],
      toolbarActions: (
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <UserPlus size={14} />
              Create User
            </Button>
          )}
          {/* Spreadsheet export is a desktop task; on phones it took two rows. */}
          <span className="hidden gap-2 sm:contents">
            <ExportExcelButton onExport={() => exportAdminUsers('Excel')} />
            <ExportExcelButton format="CSV" onExport={() => exportAdminUsers('CSV')} />
          </span>
        </div>
      ),
    }),
    [columns, isAdmin, member, navigate],
  );

  return (
    <AdminEntityTable
      title={embedded ? 'Members' : 'Users'}
      subtitle="Manage user accounts and permissions"
      backHref={embedded ? null : '/admin'}
      backLabel="Back to Admin"
      config={tableConfig}
      beforeTable={<UserStatsCards />}
      afterTable={
        <>
          <UserDetailSheet
            user={selectedUser}
            open={!!selectedUser}
            onOpenChange={(open) => {
              if (!open) setSelectedUser(null);
            }}
            onUserUpdated={() => {
              queryClient.invalidateQueries({ queryKey: ['admin-table', 'profiles'] });
              queryClient.invalidateQueries({ queryKey: ['admin-user-stats'] });
            }}
          />
          <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} />
        </>
      }
    />
  );
}
