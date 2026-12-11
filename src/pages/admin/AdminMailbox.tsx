import { useMemo, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Mail, Send, Trash2, Plus } from '@/components/icons';
import { toast } from 'sonner';
import { untypedFrom } from '@/integrations/supabase/untyped';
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
}

interface StaffUser {
  user_id: string;
  name: string;
}

type Tab = 'inbox' | 'sent' | 'drafts';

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
  const { user } = useAuth();
  const { isAdmin } = useAdminRoles();
  const uid = user?.id ?? '';
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('inbox');
  const [composeOpen, setComposeOpen] = useState(false);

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
        .select('id, from_address, to_address, subject, body_text, received_at')
        .eq('ai_extraction->>source', 'public_admin_email')
        .order('received_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as PublicEmail[];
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
        from_address: `${form.name} <${form.email}>`,
        to_address: '',
        subject: `Contact: ${form.category}`,
        body_text: form.message,
        received_at: form.created_at,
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
        .select('id, content_type, data, submitted_at')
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
        }>
      ).map((form): PublicEmail => ({
        id: `report-${form.id}`,
        from_address: String(form.data.contact_email || 'Anonymous'),
        to_address: '',
        subject: String(form.data.title || 'Report'),
        body_text: String(form.data.description || form.data.message || ''),
        received_at: form.submitted_at,
        channel: `${form.content_type === 'correction' ? 'Correction' : 'Feedback'} form · ${String(form.data.category || 'other')}`,
      }));
    },
  });

  const incoming = [
    ...(publicMail.data ?? []),
    ...(contactForms.data ?? []),
    ...(reportForms.data ?? []),
  ].sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at));
  const intakeQueries = [publicMail, contactForms, reportForms];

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
    const rows = messages ?? [];
    if (tab === 'inbox') return rows.filter((m) => m.recipient_id === uid && !m.is_draft);
    if (tab === 'sent') return rows.filter((m) => m.sender_id === uid && !m.is_draft);
    return rows.filter((m) => m.sender_id === uid && m.is_draft);
  }, [messages, tab, uid]);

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
      </div>

      {tab === 'inbox' && isAdmin && (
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
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <AdminEmpty noun="incoming messages" />
          )}
        </section>
      )}

      {isLoading ? (
        <AdminTextSkeleton lines={2} />
      ) : filtered.length === 0 && !(tab === 'inbox' && isAdmin) ? (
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
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  staff: StaffUser[];
  senderId: string;
  onSent: () => void;
}) {
  const [recipient, setRecipient] = useState('');
  const [subject, setSubject] = useState('');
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
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="mr-1 h-4 w-4" /> New message
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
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
