import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { lazyRetry } from '@/utils/lazyRetry';
import ContactCenter from '@/components/admin/contact-center/ContactCenter';
import RelationshipWorkspace, {
  CrmDirectory,
} from '@/components/admin/contact-center/RelationshipWorkspace';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Handshake,
  Inbox,
  KeyRound,
  Mail,
  Megaphone,
  Plus,
  Send,
  Trash2,
  UsersRound,
} from '@/components/icons';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import {
  StaffReplyDialog,
  StaffReplyHistory,
  type StaffReply,
  type StaffReplyTarget,
} from '@/components/admin/StaffReplyDialog';
import {
  selectStaffInboxRows,
  staffInboxPriority,
  staffInboxSortOptions,
  type StaffInboxSort,
  type StaffInboxStatus,
} from '@/lib/staffInbox';
import { useAuth } from '@/hooks/useAuth';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';

const CrmMembers = lazyRetry(() => import('./AdminUsers'));
const DirectoryMember = lazyRetry(() =>
  import('./AdminUsers').then((module) => ({ default: module.DirectoryMember })),
);
const CrmAssociation = lazyRetry(() => import('./AdminVerein'));
const CrmMarketing = lazyRetry(() => import('./EmailPlatform'));
const CrmAffiliate = lazyRetry(() => import('./AdminAffiliate'));
const CrmClaims = lazyRetry(() =>
  import('@/components/hub/modules/ListingsModule').then((m) => ({ default: m.ListingsModule })),
);

const crmNavigation = [
  {
    label: 'Records',
    items: [
      {
        id: 'relationships',
        label: 'Relationships',
        icon: Handshake,
        to: '/admin/postfach?view=crm',
      },
      {
        id: 'members',
        label: 'Members',
        icon: UsersRound,
        to: '/admin/postfach?view=crm&section=members',
      },
      {
        id: 'businesses',
        label: 'Businesses',
        icon: Building2,
        to: '/admin/postfach?view=crm&section=businesses',
      },
    ],
  },
  {
    label: 'Support',
    items: [
      { id: 'tickets', label: 'Inbox', icon: Inbox, to: '/admin/postfach' },
      {
        id: 'claims',
        label: 'Ownership claims',
        icon: KeyRound,
        to: '/admin/postfach?view=crm&section=claims',
      },
    ],
  },
  {
    label: 'Growth',
    items: [
      {
        id: 'marketing',
        label: 'Email campaigns',
        icon: Megaphone,
        to: '/admin/postfach?view=crm&section=marketing',
      },
      {
        id: 'affiliate',
        label: 'Affiliate',
        icon: Handshake,
        to: '/admin/postfach?view=crm&section=affiliate',
      },
    ],
  },
] as const;

function CrmNavigation({ section }: { section: string }) {
  const active = section === 'staff' ? 'tickets' : section;
  const navigate = useNavigate();
  const [records, support, growth] = crmNavigation;
  const primary = [support.items[0], ...records.items];
  const secondary = [support.items[1], ...growth.items];
  const other = secondary.find((item) => item.id === active);
  return (
    <nav
      aria-label="CRM workspace"
      className="mb-2 flex min-w-0 items-center gap-1 border-b border-border-hairline"
    >
      {primary.map(({ id, label, to, icon: Icon }) => (
        <Link
          key={id}
          to={to}
          aria-current={active === id ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center gap-2 border-b-2 px-2 text-13 font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            (id === 'members' || id === 'businesses') && 'hidden md:inline-flex',
            active === id
              ? 'border-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="hidden size-4 sm:block" aria-hidden />
          {label}
        </Link>
      ))}
      <select
        aria-label="More CRM sections"
        value={other?.to ?? primary.slice(2).find((item) => item.id === active)?.to ?? ''}
        className="ml-auto h-10 min-w-0 max-w-44 bg-background text-13 font-medium"
        onChange={(event) => navigate(event.target.value)}
      >
        <option value="" disabled>
          More
        </option>
        {[...primary.slice(2), ...secondary].map((item) => (
          <option
            key={item.id}
            value={item.to}
            className={item.id === 'members' || item.id === 'businesses' ? 'md:hidden' : undefined}
          >
            {item.label}
          </option>
        ))}
      </select>
    </nav>
  );
}

/**
 * Staff inbox for public contact emails and internal admin-to-admin messages.
 * Separate from the user-facing /messages DM system. Inbox / Sent / Drafts,
 * compose to another staff member, mark read, delete.
 */

interface AdminMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  subject: string | null;
  body: string;
  thread_id: string | null;
  is_read: boolean;
  is_draft: boolean;
  created_at: string;
}

interface PublicEmail {
  id: string;
  from_address: string;
  to_address: string;
  subject: string | null;
  body_text: string | null;
  received_at: string;
  channel?: string;
  source_type?: 'email' | 'contact' | 'report';
  source_id?: string;
  reply_address?: string;
  can_reply?: boolean;
  category?: string;
  completed?: boolean;
  ai_extraction?: { reply_to?: string };
}

interface StaffUser {
  user_id: string;
  name: string;
}

const validReplyAddress = (value: string) =>
  /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value) && value.length <= 254;

type Tab = 'inbox' | 'sent' | 'drafts' | 'archive';

function TabButton({
  id,
  label,
  badge,
  activeTab,
  onSelect,
}: {
  id: Tab;
  label: string;
  badge?: number;
  activeTab: Tab;
  onSelect: (id: Tab) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className={
        'flex items-center gap-2 border-b px-2 py-2 text-13 ' +
        (activeTab === id
          ? 'border border-border-hairline font-semibold'
          : 'border-transparent text-muted-foreground')
      }
    >
      {label}
      {badge ? (
        <Badge variant="secondary" className="h-5 px-1.5 text-2xs">
          {badge}
        </Badge>
      ) : null}
    </button>
  );
}

export default function AdminMailbox() {
  const { isAdmin } = useAdminRoles();
  const [params, setParams] = useSearchParams();
  if (!isAdmin) return <StaffMailbox />;
  const view = params.get('view');
  const section =
    view === 'crm'
      ? (params.get('section') ?? 'relationships')
      : view === 'staff'
        ? 'staff'
        : 'tickets';
  return (
    <>
      <CrmNavigation section={section} />
      {section === 'staff' ? (
        <StaffMailbox internalOnly />
      ) : section === 'members' ? (
        <>
          <nav aria-label="Membership" className="flex flex-wrap gap-2">
            <Button
              asChild
              size="sm"
              variant={params.get('association') === '1' ? 'ghost' : 'secondary'}
            >
              <Link
                to="/admin/postfach?view=crm&section=members"
                aria-current={params.get('association') === '1' ? undefined : 'page'}
              >
                Guide accounts
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant={params.get('association') === '1' ? 'secondary' : 'ghost'}
            >
              <Link
                to="/admin/postfach?view=crm&section=members&association=1"
                aria-current={params.get('association') === '1' ? 'page' : undefined}
              >
                Verein register
              </Link>
            </Button>
          </nav>
          {params.get('association') === '1' ? (
            <CrmAssociation />
          ) : params.has('accounts') ? (
            <CrmMembers embedded />
          ) : (
            <>
              {params.get('member') && (
                <DirectoryMember
                  id={params.get('member')!}
                  onClose={() => {
                    const next = new URLSearchParams(params);
                    next.delete('member');
                    setParams(next, { replace: true });
                  }}
                />
              )}
              <CrmDirectory key="members" kind="members" />
            </>
          )}
        </>
      ) : section === 'businesses' ? (
        <CrmDirectory kind="businesses" />
      ) : section === 'claims' ? (
        <CrmClaims key={params.get('id') ?? 'all'} review crm />
      ) : section === 'marketing' ? (
        <CrmMarketing />
      ) : section === 'affiliate' ? (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/content/organizations?tab=partners">Affiliate partners</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/content/organizations?tab=merchants">Merchants</Link>
            </Button>
          </div>
          <CrmAffiliate />
        </>
      ) : section === 'tickets' ? (
        <ContactCenter onStaff={() => setParams({ view: 'staff' })} />
      ) : (
        <RelationshipWorkspace />
      )}
    </>
  );
}

export function StaffMailbox({ internalOnly = false }: { internalOnly?: boolean }) {
  const { user } = useAuth();
  const { isAdmin: adminRole } = useAdminRoles();
  const isAdmin = adminRole && !internalOnly;
  const uid = user?.id ?? '';
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('inbox');
  const [composeOpen, setComposeOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<StaffReplyTarget | null>(null);
  const [internalReply, setInternalReply] = useState<AdminMessage | null>(null);

  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState<StaffInboxSort>(() => {
    try {
      const saved = localStorage.getItem('staff-inbox-sort');
      return staffInboxSortOptions.includes(saved as StaffInboxSort)
        ? (saved as StaffInboxSort)
        : 'auto';
    } catch {
      return 'auto';
    }
  });
  const filters = { search, source: sourceFilter, status: statusFilter, sort };
  const changeSort = (value: string) => {
    setSort(value as StaffInboxSort);
    try {
      localStorage.setItem('staff-inbox-sort', value);
    } catch {
      /* Storage may be disabled. */
    }
  };
  const key = ['admin-messages', uid];

  const { data: messages, isLoading } = useQuery({
    queryKey: key,
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await untypedFrom('admin_messages')
        .select(
          'id, sender_id, recipient_id, subject, body, thread_id, is_read, is_draft, created_at',
        )
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as AdminMessage[];
    },
  });

  const publicMail = useQuery({
    queryKey: ['admin-public-emails', uid],
    enabled: !!uid && isAdmin,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await untypedFrom('email_ingestions')
        .select('id, from_address, to_address, subject, body_text, received_at, ai_extraction')
        .eq('ai_extraction->>source', 'public_admin_email')
        .order('received_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return ((data ?? []) as PublicEmail[]).map((email) => {
        const address = email.ai_extraction?.reply_to || email.from_address;
        return { ...email, reply_address: address, can_reply: validReplyAddress(address) };
      });
    },
  });

  const contactForms = useQuery({
    queryKey: ['admin-contact-forms', uid],
    enabled: !!uid && isAdmin,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await untypedFrom('contact_submissions')
        .select('id, name, email, category, message, created_at')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (
        (data ?? []) as Array<{
          id: string;
          name: string;
          email: string;
          category: string;
          message: string;
          created_at: string;
        }>
      ).map((form): PublicEmail => ({
        id: `contact-${form.id}`,
        source_type: 'contact',
        source_id: form.id,
        reply_address: form.email,
        can_reply: validReplyAddress(form.email),
        from_address: `${form.name} <${form.email}>`,
        to_address: '',
        subject: `Contact: ${form.category}`,
        body_text: form.message,
        received_at: form.created_at,
        category: form.category,
        channel: `Contact form · ${form.category}`,
      }));
    },
  });

  const reportForms = useQuery({
    queryKey: ['admin-report-forms', uid],
    enabled: !!uid && isAdmin,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await untypedFrom('community_submissions')
        .select('id, content_type, data, submitted_at, submitted_by, feedback_status')
        .in('content_type', ['feedback', 'correction'])
        .order('submitted_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (
        (data ?? []) as Array<{
          id: string;
          content_type: string;
          data: Record<string, unknown>;
          submitted_at: string;
          submitted_by?: string | null;
          feedback_status?: string;
        }>
      ).map((form): PublicEmail => ({
        id: `report-${form.id}`,
        completed: form.feedback_status === 'done',
        category: String(form.data?.category || 'other'),
        source_type: 'report',
        source_id: form.id,
        reply_address: String(
          form.data?.contact_email || (form.submitted_by ? 'Submitter account email' : ''),
        ),
        can_reply: !!(form.data?.contact_email || form.submitted_by),
        from_address: String(
          form.data?.contact_email || (form.submitted_by ? 'Registered member' : 'Anonymous'),
        ),
        to_address: '',
        subject: String(form.data?.title || 'Report'),
        body_text: String(form.data?.description || form.data?.message || ''),
        received_at: form.submitted_at,
        channel: `${form.content_type === 'correction' ? 'Correction' : 'Feedback'} form · ${String(form.data?.category || 'other')}`,
      }));
    },
  });

  const replies = useQuery({
    queryKey: ['staff-message-replies', uid],
    enabled: !!uid && isAdmin,
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<StaffReply[]>('staff_reply_list');
      if (error) throw error;
      return data ?? [];
    },
  });

  const archives = useQuery({
    queryKey: ['staff-message-archives', uid],
    enabled: !!uid && isAdmin,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } =
        await untypedFrom('staff_message_archives').select('source_type, source_id');
      if (error) throw error;
      return (data ?? []) as Array<{ source_type: string; source_id: string }>;
    },
  });
  const archiveKeys = new Set(
    (archives.data ?? []).map((item) => `${item.source_type}:${item.source_id}`),
  );
  const allIncoming = [
    ...(publicMail.data ?? []),
    ...(contactForms.data ?? []),
    ...(reportForms.data ?? []),
  ].map((email) => {
    const source = email.source_type ?? 'email';
    const sourceId = email.source_id ?? email.id;
    const completed = email.completed || archiveKeys.has(`${source}:${sourceId}`);
    const answered = (replies.data ?? []).some(
      (reply) =>
        reply.source_type === source &&
        reply.source_id === sourceId &&
        ['accepted', 'delivered'].includes(reply.delivery_status),
    );
    return {
      ...email,
      source,
      sourceId,
      sender: email.from_address,
      subject: email.subject ?? '',
      body: email.body_text ?? '',
      category: email.category ?? '',
      address: email.to_address,
      date: email.received_at,
      status: (completed ? 'completed' : answered ? 'answered' : 'open') as StaffInboxStatus,
    };
  });
  const incoming = selectStaffInboxRows(
    allIncoming.filter((row) =>
      tab === 'archive' ? row.status === 'completed' : row.status !== 'completed',
    ),
    filters,
  );
  const intakeQueries = [publicMail, contactForms, reportForms, archives];
  const archiveMessage = useMutation({
    mutationFn: async (message: { source: string; sourceId: string; restore: boolean }) => {
      const { error } = await untypedRpc('staff_message_archive', {
        p_source_type: message.source,
        p_source_id: message.sourceId,
        p_restore: message.restore,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff-message-archives', uid] });
      qc.invalidateQueries({ queryKey: ['admin-report-forms', uid] });
    },
    onError: () => toast.error('Could not update archive. Try again.'),
  });

  // Staff directory for the recipient picker (two-step: roles → profiles).
  const { data: staff } = useQuery({
    queryKey: ['admin-staff-directory'],
    queryFn: async () => {
      const { data: roles, error: rErr } = await untypedFrom('user_roles')
        .select('user_id, role')
        .in('role', ['admin', 'moderator', 'editor']);
      if (rErr) throw rErr;
      const ids = [...new Set((roles ?? []).map((r) => String(r.user_id)))];
      if (ids.length === 0) return [] as StaffUser[];
      const { data: profiles, error: pErr } = await untypedFrom('profiles')
        .select('user_id, display_name, username')
        .in('user_id', ids);
      if (pErr) throw pErr;
      return (
        (profiles ?? []) as Array<{
          user_id: string;
          display_name: string | null;
          username: string | null;
        }>
      ).map((p) => ({
        user_id: p.user_id,
        name: p.display_name || p.username || p.user_id.slice(0, 8),
      })) as StaffUser[];
    },
  });

  const nameOf = (id: string) => staff?.find((s) => s.user_id === id)?.name ?? id.slice(0, 8);

  const filtered = useMemo(() => {
    if (tab === 'archive') return [];
    const rows = selectStaffInboxRows(
      (messages ?? []).map((message) => ({
        ...message,
        sender:
          staff?.find((person) => person.user_id === message.sender_id)?.name ?? message.sender_id,
        subject: message.subject ?? '',
        body: message.body,
        source: 'internal',
        category: '',
        address: '',
        date: message.created_at,
        status: (messages ?? []).some(
          (reply) =>
            reply.sender_id === uid &&
            !reply.is_draft &&
            reply.thread_id === (message.thread_id ?? message.id),
        )
          ? ('answered' as const)
          : ('open' as const),
      })),
      { search, source: sourceFilter, status: statusFilter, sort },
    );
    if (tab === 'inbox') return rows.filter((m) => m.recipient_id === uid && !m.is_draft);
    if (tab === 'sent') return rows.filter((m) => m.sender_id === uid && !m.is_draft);
    return rows.filter((m) => m.sender_id === uid && m.is_draft);
  }, [messages, tab, uid, staff, search, sourceFilter, statusFilter, sort]);

  const unread = useMemo(
    () =>
      (messages ?? []).filter((m) => m.recipient_id === uid && !m.is_read && !m.is_draft).length,
    [messages, uid],
  );

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untypedFrom('admin_messages').update({ is_read: true }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untypedFrom('admin_messages').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: () => toast.error('Could not delete message'),
  });

  return (
    <div className="flex flex-col gap-4">
      {/* mb-0: the parent already spaces children with gap-4. */}
      <AdminArchetypeHeader
        className="mb-0"
        title={
          <span className="flex items-center gap-2">
            <Mail size={22} aria-hidden /> Staff messages
          </span>
        }
        actions={
          <ComposeDialog
            open={composeOpen}
            onOpenChange={setComposeOpen}
            staff={(staff ?? []).filter((s) => s.user_id !== uid)}
            senderId={uid}
            onSent={() => qc.invalidateQueries({ queryKey: key })}
          />
        }
      />

      <div className="flex gap-1 border-b border-border">
        <TabButton id="inbox" label="Inbox" badge={unread} activeTab={tab} onSelect={setTab} />
        <TabButton id="sent" label="Sent" activeTab={tab} onSelect={setTab} />
        <TabButton id="drafts" label="Drafts" activeTab={tab} onSelect={setTab} />
        {isAdmin && <TabButton id="archive" label="Archive" activeTab={tab} onSelect={setTab} />}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Message filters">
        <Input
          aria-label="Search messages"
          placeholder="Search messages…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select value={sort} onValueChange={changeSort}>
          <SelectTrigger aria-label="Sort messages">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Automatic priority</SelectItem>
            <SelectItem value="newest">Newest first</SelectItem>
            <SelectItem value="oldest">Oldest first</SelectItem>
            <SelectItem value="sender">Sender A–Z</SelectItem>
            <SelectItem value="subject">Subject A–Z</SelectItem>
            <SelectItem value="source">Source A–Z</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger aria-label="Filter by source">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            <SelectItem value="email">Email</SelectItem>
            <SelectItem value="contact">Contact forms</SelectItem>
            <SelectItem value="report">Feedback / corrections</SelectItem>
            <SelectItem value="internal">Internal messages</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="open">Unanswered</SelectItem>
            <SelectItem value="answered">Answered</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {sort === 'auto' && (
        <p className="text-13 text-muted-foreground">
          Safety and legal first, then bugs. Unanswered before answered; oldest first within each
          priority.
        </p>
      )}
      <p role="status" className="text-13 text-muted-foreground">
        {tab === 'sent'
          ? ''
          : `${(tab === 'inbox' || tab === 'archive' ? incoming.length : 0) + filtered.length} messages match`}
      </p>

      {(tab === 'inbox' || tab === 'archive') && isAdmin && (
        <section aria-label="Public email and contact forms" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-13 font-semibold">Public email and contact forms</h2>
            <Button
              size="sm"
              variant="ghost"
              disabled={intakeQueries.some((query) => query.isFetching)}
              onClick={() => intakeQueries.forEach((query) => query.refetch())}
            >
              Refresh inbox
            </Button>
          </div>
          {intakeQueries.some((query) => query.isError) && (
            <div role="alert" className="text-13">
              <p>Could not load all incoming messages.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => intakeQueries.forEach((query) => query.refetch())}
              >
                Retry inbox
              </Button>
            </div>
          )}
          {intakeQueries.some((query) => query.isLoading) ? (
            <AdminTextSkeleton lines={2} />
          ) : incoming.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {incoming.map((email) => (
                <li key={email.id} className="min-w-0 py-4">
                  <details>
                    <summary className="cursor-pointer break-words text-13 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                      <span className="font-semibold">{email.subject || '(no subject)'}</span>
                      <Badge variant="secondary" className="ml-2">
                        {email.status === 'completed'
                          ? 'Completed'
                          : email.status === 'answered'
                            ? 'Answered'
                            : 'Unanswered'}
                      </Badge>
                      {staffInboxPriority(email) < 2 && (
                        <Badge variant="outline" className="ml-2">
                          {staffInboxPriority(email) === 0 ? 'Safety / legal' : 'Bug'}
                        </Badge>
                      )}
                      <span className="mt-1 block text-muted-foreground">
                        From: {email.from_address} · {email.channel ? 'Via' : 'To'}:{' '}
                        {email.channel ?? email.to_address}
                      </span>
                      <time
                        className="mt-1 block text-muted-foreground"
                        dateTime={email.received_at}
                      >
                        {new Date(email.received_at).toLocaleString()}
                      </time>
                    </summary>
                    <p className="mt-4 whitespace-pre-wrap break-words text-13">
                      {email.body_text || '(empty message)'}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-4 mr-2"
                      disabled={archiveMessage.isPending || archives.isError}
                      onClick={() =>
                        archiveMessage.mutate({
                          source: email.source,
                          sourceId: email.sourceId,
                          restore: tab === 'archive',
                        })
                      }
                    >
                      {tab === 'archive' ? 'Restore to inbox' : 'Archive message'}
                    </Button>
                    <StaffReplyHistory
                      replies={(replies.data ?? []).filter(
                        (reply) =>
                          reply.source_type === (email.source_type ?? 'email') &&
                          reply.source_id === (email.source_id ?? email.id),
                      )}
                    />
                    {email.can_reply !== false ? (
                      <Button
                        size="sm"
                        className="mt-4"
                        onClick={() =>
                          setReplyTarget({
                            source_type: email.source_type ?? 'email',
                            source_id: email.source_id ?? email.id,
                            subject: email.subject,
                            reply_address:
                              email.reply_address ||
                              email.ai_extraction?.reply_to ||
                              email.from_address,
                          })
                        }
                      >
                        Reply
                      </Button>
                    ) : (
                      <p className="mt-4 text-13 text-muted-foreground">
                        No reply address supplied.
                      </p>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <AdminEmpty noun="incoming messages" />
          )}
        </section>
      )}

      {isAdmin && replies.isError && (
        <p role="alert" className="text-13 text-destructive">
          Could not load reply history. Refresh before sending another reply.
        </p>
      )}
      {tab === 'sent' && isAdmin && (
        <section aria-label="Sent email replies">
          <h2 className="text-13 font-semibold">Email replies</h2>
          <StaffReplyHistory
            replies={selectStaffInboxRows(
              (replies.data ?? [])
                .filter((reply) => reply.sender_id === uid)
                .map((reply) => ({
                  ...reply,
                  sender: reply.recipient,
                  source: reply.source_type,
                  category: '',
                  address: reply.from_address,
                  date: reply.created_at,
                  status: (['accepted', 'delivered'].includes(reply.delivery_status)
                    ? 'answered'
                    : 'open') as StaffInboxStatus,
                })),
              filters,
            )}
          />
        </section>
      )}
      {replyTarget && (
        <StaffReplyDialog
          key={`${replyTarget.source_type}-${replyTarget.source_id}`}
          target={replyTarget}
          onClose={() => setReplyTarget(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ['staff-message-replies', uid] })}
        />
      )}
      {internalReply && (
        <ComposeDialog
          key={internalReply.id}
          open
          onOpenChange={(open) => {
            if (!open) setInternalReply(null);
          }}
          staff={staff ?? []}
          senderId={uid}
          onSent={() => qc.invalidateQueries({ queryKey: key })}
          initialRecipient={internalReply.sender_id}
          initialSubject={
            /^re:/i.test(internalReply.subject ?? '')
              ? (internalReply.subject ?? '')
              : `Re: ${internalReply.subject || 'your message'}`
          }
          threadId={internalReply.thread_id ?? internalReply.id}
        />
      )}

      {isLoading ? (
        <AdminTextSkeleton lines={2} />
      ) : filtered.length === 0 && !(isAdmin && (tab === 'inbox' || tab === 'archive')) ? (
        <p className="text-13 text-muted-foreground">No messages.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((m) => {
            const other = tab === 'inbox' ? m.sender_id : m.recipient_id;
            const isUnread = tab === 'inbox' && !m.is_read;
            return (
              // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- role/tabIndex/keydown make the row a button only when unread.
              <li
                key={m.id}
                className={'rounded-element p-2 ' + (isUnread ? 'bg-muted' : 'bg-card shadow-soft')}
                role={isUnread ? 'button' : undefined}
                tabIndex={isUnread ? 0 : undefined}
                onClick={isUnread ? () => markRead.mutate(m.id) : undefined}
                onKeyDown={
                  isUnread
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          markRead.mutate(m.id);
                        }
                      }
                    : undefined
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-13">
                      <span className="text-muted-foreground">
                        {tab === 'inbox' ? 'From' : 'To'}:{' '}
                      </span>
                      <span className="font-medium">{nameOf(other)}</span>
                      {isUnread && (
                        <Badge variant="secondary" className="ml-2 h-4 px-1 text-3xs">
                          new
                        </Badge>
                      )}
                    </p>
                    {m.subject && <p className="mt-0.5 text-13 font-semibold">{m.subject}</p>}
                    <p className="mt-1 whitespace-pre-wrap text-13 text-muted-foreground">
                      {m.body}
                    </p>
                    {tab === 'inbox' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2"
                        onClick={(event) => {
                          event.stopPropagation();
                          setInternalReply(m);
                        }}
                      >
                        Reply
                      </Button>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 shrink-0 p-0 text-destructive"
                    aria-label="Delete message"
                    onClick={(e) => {
                      e.stopPropagation();
                      remove.mutate(m.id);
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ComposeDialog({
  open,
  onOpenChange,
  staff,
  senderId,
  onSent,
  initialRecipient = '',
  initialSubject = '',
  threadId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  staff: StaffUser[];
  senderId: string;
  onSent: () => void;
  initialRecipient?: string;
  initialSubject?: string;
  threadId?: string;
}) {
  const [recipient, setRecipient] = useState(initialRecipient);
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState('');

  const send = useMutation({
    mutationFn: async (asDraft: boolean) => {
      if (!recipient || !body.trim()) throw new Error('Recipient and message are required.');
      const { error } = await untypedFrom('admin_messages').insert({
        sender_id: senderId,
        recipient_id: recipient,
        subject: subject.trim() || null,
        body: body.trim(),
        is_draft: asDraft,
        ...(threadId ? { thread_id: threadId } : {}),
      });
      if (error) throw error;
    },
    onSuccess: (_d, asDraft) => {
      toast.success(asDraft ? 'Draft saved' : 'Message sent');
      setRecipient('');
      setSubject('');
      setBody('');
      onOpenChange(false);
      onSent();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not send'),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {!initialRecipient && (
        <DialogTrigger asChild>
          <Button size="sm">
            <Plus className="mr-1 h-4 w-4" /> New message
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initialRecipient ? 'Reply to staff message' : 'New message'}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Select value={recipient} onValueChange={setRecipient}>
            <SelectTrigger>
              <SelectValue placeholder="Recipient…" />
            </SelectTrigger>
            <SelectContent>
              {staff.map((s) => (
                <SelectItem key={s.user_id} value={s.user_id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (optional)"
          />
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Message…"
            rows={5}
          />
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            disabled={send.isPending || !recipient || !body.trim()}
            onClick={() => send.mutate(true)}
          >
            Save draft
          </Button>
          <Button
            size="sm"
            disabled={send.isPending || !recipient || !body.trim()}
            onClick={() => send.mutate(false)}
          >
            {send.isPending ? (
              <TrackLoader size={16} className="mr-1" />
            ) : (
              <Send className="mr-1 h-4 w-4" />
            )}
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
