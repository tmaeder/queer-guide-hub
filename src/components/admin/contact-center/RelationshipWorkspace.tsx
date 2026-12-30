import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useDebounce } from '@/hooks/useDebounce';
import { useContactCenterStaff } from '@/hooks/useContactCenter';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { AdminCardSkeleton } from '@/components/admin/primitives/AdminLoading';
import type { ContactTicket } from '@/lib/contactCenter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

const stages = {
  new: 'New',
  in_progress: 'In progress',
  active: 'Active',
  closed: 'Closed',
};
type Stage = keyof typeof stages;

type Organization = { id: string; name: string; slug: string; relationship_id: string | null };
type Member = { id: string; name: string; relationship_id: string | null };
type Relationship = {
  member_id: string | null;
  id: string;
  name: string;
  stage: Stage;
  owner_id: string | null;
  organization_id: string | null;
  organization_name: string | null;
  claim_status: string | null;
  follow_up_on: string | null;
  next_step: string | null;
  version: number;
};
type Contact = {
  id: string;
  name: string;
  email: string | null;
  role: string | null;
  version: number;
  subscriber_id: string | null;
  subscription_status: string | null;
};
type Affiliate = { id: string; name: string; enabled: boolean };
const activityLabels = {
  inbound: 'Incoming message',
  follow_up: 'Follow-up',
  ticket_note: 'Private ticket note',
  automatic: 'Automated email',
  campaign: 'Campaign email',
  mail: 'Mailbox email',
  reply: 'Staff reply',
  notification: 'In-app notification',
  ticket_event: 'Inbox',
  created: 'Relationship created',
  updated: 'Relationship updated',
  note: 'Private note',
  contact_added: 'Contact added',
  contact_updated: 'Contact updated',
  contact_removed: 'Contact removed',
  ticket_linked: 'Ticket linked',
  ticket_unlinked: 'Ticket unlinked',
};
type Detail = Relationship & {
  contacts: Contact[];
  tickets: Array<{ id: string; number: number; queue: string; status: string }>;
  ticket_count: number;
  activity_count: number;
  affiliate_partners: Affiliate[];
  affiliate_merchants: Affiliate[];
  activity: Array<{
    id: string;
    actor_id: string | null;
    kind: keyof typeof activityLabels;
    body: string | null;
    created_at: string;
  }>;
};

const selectClass = 'h-10 w-full rounded-element border border-input bg-background px-2 text-13';
const panelClass = 'space-y-4 rounded-element border border-border-hairline p-4';
const ticketPath = (id: string) => `/admin/postfach?ticket=${encodeURIComponent(id)}`;
const relationshipPath = (id: string) =>
  `/admin/postfach?view=crm&relationship=${encodeURIComponent(id)}`;

async function crmRpc<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await untypedRpc<T>(name, args);
  if (error) throw new Error(error.message);
  return data;
}

function useCrmKey() {
  const { user } = useAuth();
  return ['admin-crm', user?.id] as const;
}

type EnsureRecord = () => Promise<{ id: string; created?: () => void }>;

function useCrmWrite<T>(name: string, onSaved?: (data: T | null) => void, ensure?: EnsureRecord) {
  const cache = useQueryClient();
  const key = useCrmKey();
  return useMutation({
    mutationFn: async (args: Record<string, unknown>) => {
      if (ensure) {
        const { id, created } = await ensure();
        try {
          return await crmRpc<T>(name, {
            ...args,
            [name === 'crm_contact_save' ? 'p_relationship' : 'p_id']: id,
          });
        } finally {
          created?.();
        }
      }
      return crmRpc<T>(name, args);
    },
    onSuccess: (data, args) => {
      onSaved?.(data);
      if (name === 'crm_note') toast.success('Note saved');
      if (name === 'crm_contact_save')
        toast.success(args.p_remove ? 'Contact removed' : 'Contact saved');
      // Ticket-link RPCs can be idempotent and have no link revision token.
      // An inverse "Undo" could erase another staff member's later decision.
      if (name === 'crm_ticket_link' || args.p_ticket)
        toast.success(args.p_remove ? 'Ticket unlinked' : 'Ticket linked');
      // A committed write must not wait for directory or Inbox reads.
      const record = args.p_relationship ?? args.p_id;
      void cache.invalidateQueries({
        queryKey: key,
        predicate: ({ queryKey }) => {
          const section = queryKey[2];
          if (section === 'search-tickets' || section === 'preview') return false;
          if (section === 'history') return true;
          if (section === 'detail') return !record || queryKey[3] === record;
          if (section === 'target') return name === 'crm_save' || !record;
          if (section === 'ticket') return queryKey[3] === args.p_ticket;
          return section === 'list' || name === 'crm_save' || !record;
        },
      });
    },
    onError: (error) => {
      toast.error(error.message);
      if (ensure || name === 'crm_save') void cache.invalidateQueries({ queryKey: key });
    },
  });
}

function useTicketRelationship(ticket: string | null) {
  const key = useCrmKey();
  return useQuery({
    queryKey: [...key, 'ticket', ticket],
    enabled: !!key[1] && !!ticket,
    queryFn: () =>
      crmRpc<Pick<Relationship, 'id' | 'name'>>('crm_ticket_relationship', { p_ticket: ticket }),
  });
}

export function TicketRelationship({
  ticket,
  address = '',
  sender = '',
}: {
  ticket: string;
  address?: string;
  sender?: string;
}) {
  const linked = useTicketRelationship(ticket);
  const [open, setOpen] = useState(false);
  // The sender address and later search text are confidential; never use
  // either as a query-cache key or encode them in the navigation URL.
  const searchSession = useId();
  const [localSearch, setLocalSearch] = useState({ text: address, revision: 0 });
  const search = localSearch.text;
  const setSearch = (text: string) =>
    setLocalSearch((previous) =>
      previous.text === text ? previous : { text, revision: previous.revision + 1 },
    );
  const [creating, setCreating] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [ticketPage, setTicketPage] = useState(0);
  const [activityPage, setActivityPage] = useState(0);
  const staff = useContactCenterStaff();
  const key = useCrmKey();
  const debounced = useDebounce(localSearch, 250);
  const query = debounced.text.trim();
  const matches = useQuery({
    queryKey: [...key, 'list', searchSession, debounced.revision, 'all', 'all', 0],
    enabled: !!key[1] && linked.isSuccess && !linked.data && open && query.length >= 2,
    gcTime: 0,
    queryFn: () =>
      crmRpc<Queue>('crm_queue', { p_query: query, p_view: 'all', p_stage: 'all', p_page: 0 }),
  });
  const link = useCrmWrite('crm_ticket_link');
  const create = useCrmWrite('crm_save');
  const current = linked.data;
  const pending = link.isPending || create.isPending || linked.isFetching;
  if (linked.isPending) return <p role="status">Checking contact…</p>;
  if (linked.isError)
    return (
      <Button variant="outline" size="sm" onClick={() => void linked.refetch()}>
        Retry contact lookup
      </Button>
    );
  return (
    <section aria-label="Conversation contact" className="min-w-0 rounded-element bg-muted/50 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          className="min-h-10 min-w-0 flex-1 break-words text-left text-13 font-medium"
          onClick={() => setOpen(!open)}
        >
          {current ? current.name + ' · Notes, follow-ups & activity' : 'Find or add contact'}{' '}
          {open ? '▴' : '▾'}
        </button>
        {current && (
          <Link className="text-13 underline" to={relationshipPath(current.id)}>
            Full record
          </Link>
        )}
      </div>
      {open &&
        (current ? (
          <div className="min-w-0 space-y-4 bg-background p-4">
            <RecordPanel
              key={current.id}
              id={current.id}
              ticket={ticket}
              linkedId={current.id}
              canLink={false}
              hideTimeline
              staff={new Map(staff.data?.map((person) => [person.id, person.name]))}
              note={notes[current.id] ?? ''}
              setNote={(value) => setNotes((prev) => ({ ...prev, [current.id]: value }))}
              ticketPage={ticketPage}
              activityPage={activityPage}
              onTicketPage={setTicketPage}
              onActivityPage={setActivityPage}
            />
          </div>
        ) : creating ? (
          <RelationshipForm
            ticket={ticket}
            initialName={sender}
            initialEmail={address}
            onCancel={() => setCreating(false)}
            onSaved={() => setCreating(false)}
          />
        ) : (
          <div className="space-y-2">
            <Input
              type="search"
              aria-label="Find conversation contact"
              placeholder="Name or email"
              value={search}
              maxLength={160}
              onChange={(e) => setSearch(e.target.value)}
            />
            {matches.isError && (
              <Button onClick={() => void matches.refetch()}>Retry search</Button>
            )}
            {query.length >= 2 &&
              query === search.trim() &&
              (matches.isLoading ? (
                <p role="status">Searching…</p>
              ) : matches.data?.rows.length === 0 ? (
                <AdminEmpty variant="inline" filtered noun="contacts" />
              ) : (
                matches.data?.rows.slice(0, 5).map((row) => (
                  <div
                    key={rowKey(row)}
                    className="flex items-center justify-between gap-2 text-13"
                  >
                    <p className="min-w-0 break-words">
                      {row.name} · {subtitle(row)}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        row.relationship_id
                          ? link.mutate({
                              p_id: row.relationship_id,
                              p_ticket: ticket,
                              p_remove: false,
                            })
                          : create.mutate({
                              p_values: {
                                name: row.name.slice(0, 160),
                                member_id: row.member_id,
                                organization_id: row.organization_id,
                                stage: 'new',
                              },
                              p_ticket: ticket,
                            })
                      }
                    >
                      Link contact
                    </Button>
                  </div>
                ))
              ))}
            <Button size="sm" disabled={pending} onClick={() => setCreating(true)}>
              New contact record
            </Button>
          </div>
        ))}
    </section>
  );
}

type QueueRow = Pick<
  Relationship,
  | 'name'
  | 'member_id'
  | 'organization_id'
  | 'organization_name'
  | 'claim_status'
  | 'owner_id'
  | 'next_step'
  | 'follow_up_on'
> & {
  relationship_id: string | null;
  stage: Stage | null;
  email?: string;
  slug?: string;
  roles?: string[];
  has_profile?: boolean;
};
type Queue = { rows: QueueRow[]; total: number; due: number };
const filters = [
  ['all', 'All'],
  ['due', 'Due'],
  ['members', 'Members'],
  ['businesses', 'Businesses'],
  ['mine', 'Mine'],
] as const;
const pageNumber = (value: string | null) =>
  Math.min(10000, Math.max(0, Math.floor(Number(value) || 0)));
function rowKey(row: QueueRow) {
  return row.relationship_id ?? row.member_id ?? row.organization_id;
}
function subtitle(row: QueueRow) {
  return [
    row.member_id ? 'Member' : row.organization_id ? 'Business' : 'Independent',
    row.email || row.roles?.map((role) => role.replaceAll('_', ' ')).join(', ') || row.slug,
  ]
    .filter(Boolean)
    .join(' · ');
}

type InboxLayout = {
  search: string;
  setSearch: (text: string) => void;
  revision: number;
  query: string;
  ticketList: ReactNode;
  detail: ReactNode;
  hasTickets: boolean;
};
export default function RelationshipWorkspace({ inbox }: { inbox?: InboxLayout } = {}) {
  const [params, setParams] = useSearchParams();
  const key = useCrmKey();
  const staff = useContactCenterStaff();
  const names = new Map(staff.data?.map((person) => [person.id, person.name]));
  // Search includes private notes and email. Do not persist it in URLs, query
  // keys, history or navigation; the only remote consumer is the admin RPC.
  const searchSession = useId();
  const [localSearch, setLocalSearch] = useState({ text: '', revision: 0 });
  const search = inbox?.search ?? localSearch.text;
  const setSearch = (text: string) =>
    setLocalSearch((previous) =>
      previous.text === text ? previous : { text, revision: previous.revision + 1 },
    );
  const debounced = useDebounce(localSearch, 250);
  const query = inbox?.query ?? debounced.text.trim();
  // Legacy deep links may already contain sensitive search text. Discard it
  // without querying or restoring it; replace, never add a history entry.
  useEffect(() => {
    if (!params.has('q') && !params.has('search')) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('q');
        next.delete('search');
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);
  const section = params.get('section');
  const view =
    params.get('scope') ?? (section === 'members' || section === 'businesses' ? section : 'all');
  const stage = params.get('stage') ?? 'all';
  const page = pageNumber(
    params.get(inbox ? 'contactPage' : 'page') ??
      (params.get('view') === 'crm' ? params.get('page') : null),
  );
  const ticket = params.get('ticket');
  const linked = useTicketRelationship(
    inbox &&
      !params.has('relationship') &&
      !params.has('org') &&
      !params.has('member') &&
      !params.has('person')
      ? null
      : ticket,
  );
  const org = params.get('org');
  const member = params.get('person') ?? (section === 'members' ? null : params.get('member'));
  const list = useQuery({
    queryKey: [
      ...key,
      'list',
      searchSession,
      inbox?.revision ?? debounced.revision,
      view,
      stage,
      page,
    ],
    enabled: !!key[1] && !params.has('q'),
    gcTime: 0,
    queryFn: () =>
      crmRpc<Queue>('crm_queue', { p_query: query, p_view: view, p_stage: stage, p_page: page }),
  });
  const target = useQuery({
    queryKey: [...key, 'target', org, member],
    enabled: !!key[1] && !!(org || member),
    queryFn: async () =>
      (await crmRpc<Queue>('crm_queue', { p_org: org, p_member: member }))?.rows[0] ?? null,
  });
  const row = params.has('relationship') ? undefined : target.data;
  const first = list.data?.rows[0];
  // Pin the first desktop result by ID so background sorting cannot change the active record.
  useEffect(() => {
    if (
      (inbox && (inbox.hasTickets || (!query && !params.has('scope') && !section))) ||
      !first ||
      params.has('q') ||
      !window.matchMedia?.('(min-width: 1024px)').matches ||
      query !== search.trim() ||
      ['relationship', 'org', 'member', 'person', 'ticket', 'new', 'queue'].some((name) =>
        params.has(name),
      )
    )
      return;
    const next = new URLSearchParams(params);
    if (first.relationship_id) next.set('relationship', first.relationship_id);
    else if (first.organization_id) next.set('org', first.organization_id);
    else if (first.member_id) next.set('person', first.member_id);
    else return;
    setParams(next, { replace: true });
  }, [first, params, setParams, query, search, inbox, section]);
  const id =
    params.get('relationship') ??
    row?.relationship_id ??
    (!inbox && !org && !member ? linked.data?.id : null);
  const creating =
    params.get('new') === '1' &&
    !member &&
    !org &&
    !id &&
    (!ticket || (linked.isSuccess && !linked.data));
  const focused = !!(id || member || org || creating);
  const onTicket = !!inbox && !focused;
  const total = list.data?.total ?? 0;
  const pages = Math.ceil(total / 25);
  const today = new Date().toISOString().slice(0, 10);
  const selected = id ? list.data?.rows.find((item) => item.relationship_id === id) : undefined;
  const change = (values: Record<string, string | null>, replace = false) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('q');
        next.delete('search');
        for (const [name, v] of Object.entries(values)) {
          if (inbox && name === 'queue') continue;
          const k = inbox && name === 'page' ? 'contactPage' : name;
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace },
    );
  };
  const clear = {
    ...(inbox ? { ticket: null } : {}),
    relationship: null,
    person: null,
    queue: null,
    org: null,
    member: null,
    new: null,
    ticketPage: null,
    activityPage: null,
  };
  const choose = (item: QueueRow) =>
    change({
      ...clear,
      relationship: item.relationship_id,
      org: item.relationship_id ? null : item.organization_id,
      person: item.relationship_id ? null : item.member_id,
      section: null,
      scope: view,
    });
  const filter = (scope: string) =>
    change({
      ...clear,
      scope,
      section: null,
      page: null,
      stage: ['due', 'mine', 'open'].includes(scope) && stage === 'closed' ? null : stage,
    });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = params.get('relationship') ?? org ?? member ?? id ?? '';
  return (
    <div className="min-w-0">
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(18rem,30%)_minmax(0,1fr)]">
        <section
          aria-label="Work queue"
          className={cn(
            'min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto lg:border-r lg:border-border-hairline lg:pr-4',
            (focused || !!(inbox && ticket)) && 'hidden lg:block',
          )}
        >
          {inbox && !search.trim() && inbox.ticketList}
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">{inbox ? 'Contacts' : 'Work queue'}</h2>
            <Button
              size="sm"
              variant="outline"
              disabled={!inbox && !!ticket && (!linked.isSuccess || !!linked.data)}
              onClick={() => change({ ...clear, new: '1' })}
            >
              New record
            </Button>
          </div>
          {!inbox && ticket && (
            <div className="space-y-1 text-13">
              <Link className="underline" to={ticketPath(ticket)}>
                Back to ticket
              </Link>
              {linked.isError ? (
                <Button onClick={() => void linked.refetch()}>Retry ticket lookup</Button>
              ) : (
                <p>
                  {linked.data
                    ? 'Linked to ' + linked.data.name
                    : 'Select a record to link this ticket.'}
                </p>
              )}
            </div>
          )}
          {!inbox && (
            <Input
              type="search"
              maxLength={160}
              aria-label="Search all records"
              placeholder="Name, email, note or #ticket…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                change(
                  {
                    ...clear,
                    section: null,
                    scope: e.target.value ? 'all' : view,
                    stage: null,
                    page: null,
                  },
                  true,
                );
              }}
            />
          )}
          <div role="group" aria-label="Queue filters" className="flex flex-wrap gap-1">
            {filters.map(([scope, label]) => (
              <button
                type="button"
                key={scope}
                aria-pressed={view === scope}
                className="min-h-9 rounded-element px-2 text-13 font-medium hover:bg-muted aria-pressed:bg-foreground aria-pressed:text-background"
                onClick={() => filter(scope)}
              >
                {label}
                {scope === 'due' && list.data ? ' ' + list.data.due : ''}
              </button>
            ))}
          </div>
          <details>
            <summary className="cursor-pointer text-13 text-muted-foreground">
              Contact filters{stage !== 'all' ? ' · ' + stage : ''}
            </summary>
            <div className="flex items-center justify-between gap-2 text-13">
              <select
                aria-label="More filters"
                className="min-w-0 bg-background py-1"
                value={['open', 'tracked'].includes(view) ? view : ''}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="" disabled>
                  More filters
                </option>
                <option value="open">Open records</option>
                <option value="tracked">With CRM history</option>
              </select>
              <select
                aria-label="Stage filter"
                className="min-w-0 bg-background py-1"
                value={stage}
                onChange={(e) =>
                  change({
                    ...clear,
                    stage: e.target.value,
                    page: null,
                    scope:
                      e.target.value === 'closed' && ['open', 'due', 'mine'].includes(view)
                        ? 'all'
                        : view,
                  })
                }
              >
                <option value="all">All stages</option>
                {Object.entries(stages).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </details>
          {view === 'members' && (
            <div className="flex flex-wrap gap-4 text-13 underline">
              <Link to="/admin/postfach?view=crm&section=members&accounts=1">
                Account administration
              </Link>
              <Link to="/admin/postfach?view=crm&section=members&association=1">
                Verein register
              </Link>
            </div>
          )}
          {view === 'businesses' && (
            <Link className="block text-13 underline" to="/admin/content/organizations">
              Manage organisations
            </Link>
          )}
          {list.isError ? (
            <Button onClick={() => void list.refetch()}>Retry loading records</Button>
          ) : list.isPending || query !== search.trim() ? (
            <p role="status">Searching…</p>
          ) : (
            <>
              <p role="status" className="text-13 text-muted-foreground">
                {total.toLocaleString()}{' '}
                {view === 'members'
                  ? total === 1
                    ? 'member'
                    : 'members'
                  : view === 'businesses'
                    ? total === 1
                      ? 'business'
                      : 'businesses'
                    : total === 1
                      ? 'record'
                      : 'records'}
              </p>
              {!list.data?.rows.length && (
                <div className="space-y-2">
                  <p>{view === 'due' ? 'No follow-ups due.' : 'No matching records.'}</p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (inbox) {
                        inbox.setSearch('');
                        return;
                      }
                      setSearch('');
                      change({
                        ...clear,
                        scope: 'all',
                        stage: null,
                        section: null,
                        page: null,
                      });
                    }}
                  >
                    Show all records
                  </Button>
                </div>
              )}
              <ul
                className={cn(
                  'divide-y divide-border-hairline',
                  inbox && 'max-h-[32dvh] overflow-y-auto',
                )}
              >
                {list.data?.rows.map((item) => {
                  const due = item.follow_up_on;
                  return (
                    <li key={rowKey(item)}>
                      <button
                        type="button"
                        className="w-full space-y-1 rounded-element border-l-2 border-transparent px-4 py-4 text-left text-13 hover:bg-muted aria-[current=true]:border-foreground aria-[current=true]:bg-muted"
                        aria-current={
                          !!(
                            (id && item.relationship_id === id) ||
                            (org && item.organization_id === org) ||
                            (member && item.member_id === member)
                          )
                        }
                        onClick={() => choose(item)}
                      >
                        <span className="block break-words text-sm font-semibold">{item.name}</span>
                        <span className="block truncate text-muted-foreground">
                          {subtitle(item)}
                        </span>
                        {item.next_step && (
                          <span className="line-clamp-2 break-words">{item.next_step}</span>
                        )}
                        {item.stage && (
                          <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                            <span>{stages[item.stage]}</span>
                            <span>
                              {item.owner_id
                                ? (names.get(item.owner_id) ?? 'Assigned')
                                : 'Unassigned'}
                            </span>
                            {due && (
                              <strong
                                className={cn(
                                  due < today && item.stage !== 'closed' && 'text-destructive',
                                )}
                              >
                                {due === today
                                  ? 'Today'
                                  : (due < today && item.stage !== 'closed' ? 'Overdue · ' : '') +
                                    due}
                              </strong>
                            )}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {(pages > 1 || page > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => change({ ...clear, page: String(page - 1) })}
              >
                Previous
              </Button>
              <form
                key={page}
                className="flex min-w-0 items-center gap-1 text-13"
                onSubmit={(e) => {
                  e.preventDefault();
                  change({
                    ...clear,
                    page: String(Number(new FormData(e.currentTarget).get('page')) - 1),
                  });
                }}
              >
                <Input
                  className="w-16"
                  type="number"
                  name="page"
                  aria-label="Page number"
                  min={1}
                  max={pages}
                  required
                  defaultValue={page + 1}
                />{' '}
                / {pages}
                <Button size="sm" variant="ghost">
                  Go
                </Button>
              </form>
              <Button
                size="sm"
                variant="outline"
                disabled={page + 1 >= pages}
                onClick={() => change({ ...clear, page: String(page + 1) })}
              >
                Next
              </Button>
            </div>
          )}
          {inbox && search.trim() && inbox.ticketList}
        </section>
        {onTicket ? (
          inbox.detail
        ) : focused ? (
          <section aria-label="Record" className="min-w-0 space-y-4">
            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  change({ ...clear, queue: '1', ticket: inbox || linked.data ? null : ticket })
                }
              >
                {inbox ? '← Inbox' : '← Work queue'}
              </Button>
              {ticket && (
                <Link className="text-13 underline" to={ticketPath(ticket)}>
                  Open in Inbox
                </Link>
              )}
            </div>
            {creating ? (
              <RelationshipForm
                ticket={ticket}
                onCancel={() => change({ ...clear, queue: '1' })}
                onSaved={(saved) => change({ ...clear, relationship: saved })}
              />
            ) : !id && !row ? (
              target.isPending ? (
                <AdminCardSkeleton />
              ) : (
                <Button onClick={() => void target.refetch()}>Record unavailable · Retry</Button>
              )
            ) : (
              <RecordPanel
                key={draftKey}
                row={row ?? selected}
                id={id ?? null}
                ticket={ticket}
                linkedId={linked.data?.id}
                canLink={linked.isSuccess && !linked.data}
                staff={names}
                note={drafts[draftKey] ?? ''}
                setNote={(value) => setDrafts((prev) => ({ ...prev, [draftKey]: value }))}
                ticketPage={pageNumber(params.get('ticketPage'))}
                activityPage={pageNumber(params.get('activityPage'))}
                onTicketPage={(n) => change({ ticketPage: String(n) }, true)}
                onActivityPage={(n) => change({ activityPage: String(n) }, true)}
              />
            )}
          </section>
        ) : (
          <div className="hidden min-h-72 flex-col items-center justify-center gap-2 self-start rounded-container bg-muted/40 p-8 text-center lg:flex">
            <h2 className="text-lg font-semibold">Select a record</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              See notes, contacts, follow-ups and tickets together. Search across members and
              businesses to start.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1 text-13 font-medium">
      {label}
      {children}
    </label>
  );
}

function OrganizationPicker({
  value,
  onChange,
}: {
  value: Organization | null;
  onChange: (value: Organization | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [params] = useSearchParams();
  const ticket = params.get('ticket');
  const query = useDebounce(search.trim(), 250);
  const key = useCrmKey();
  const matches = useQuery({
    queryKey: [...key, 'organizations', query],
    enabled: !!key[1] && !value && query.length >= 2,
    queryFn: () => crmRpc<Organization[]>('crm_organizations', { p_query: query }),
  });
  if (value)
    return (
      <div className="flex flex-wrap items-center gap-2 text-13">
        <span>Organisation · {value.name}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            onChange(null);
            setSearch('');
          }}
        >
          Remove organisation
        </Button>
      </div>
    );
  return (
    <div className="space-y-2">
      <Field label="Link a guide organisation">
        <Input
          placeholder="Search by name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Field>
      {query.length >= 2 &&
        (matches.isPending ? (
          <p role="status">Searching organisations…</p>
        ) : matches.isError ? (
          <Button type="button" variant="outline" onClick={() => void matches.refetch()}>
            Retry organisation search
          </Button>
        ) : matches.data?.length ? (
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {matches.data.map((match) => (
              <li key={match.id} className="flex flex-wrap items-center gap-2 text-13">
                <span>
                  {match.name} <span className="text-muted-foreground">/{match.slug}</span>
                </span>
                {match.relationship_id ? (
                  <Link
                    className="underline"
                    to={
                      relationshipPath(match.relationship_id) +
                      (ticket ? `&ticket=${encodeURIComponent(ticket)}` : '')
                    }
                  >
                    Open existing relationship
                  </Link>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => onChange(match)}>
                    Select
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-13 text-muted-foreground">No matching organisations.</p>
        ))}
    </div>
  );
}

function RelationshipForm({
  initialEmail,
  initialName,
  data,
  org,
  member,
  ticket,
  onCancel,
  onSaved,
}: {
  initialEmail?: string;
  initialName?: string;
  data?: Relationship;
  org?: Organization;
  member?: Member | null;
  ticket?: string | null;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const [name, setName] = useState(
    data?.name ?? org?.name ?? member?.name ?? initialName?.slice(0, 160) ?? '',
  );
  const [contactEmail, setContactEmail] = useState(initialEmail ?? '');
  const [stage, setStage] = useState(data?.stage ?? 'new');
  const [owner, setOwner] = useState(data?.owner_id ?? '');
  const [due, setDue] = useState(data?.follow_up_on ?? '');
  const [step, setStep] = useState(data?.next_step ?? '');
  const [organization, setOrganization] = useState<Organization | null>(
    org ??
      (data?.organization_id
        ? {
            id: data.organization_id,
            name: data.organization_name ?? '',
            slug: '',
            relationship_id: data.id,
          }
        : null),
  );
  const version = useState(data?.version)[0];
  const staff = useContactCenterStaff();
  const save = useCrmWrite<string>('crm_save', (id) => {
    if (id) {
      toast.success('Record saved');
      onSaved(id);
    }
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      p_id: data?.id || null,
      p_version: version || null,
      p_ticket: ticket ?? null,
      p_values: {
        name,
        stage,
        ...(contactEmail.trim() ? { contact_email: contactEmail.trim() } : {}),
        member_id: data?.member_id ?? member?.id ?? null,
        owner_id: owner || null,
        organization_id: organization?.id ?? null,
        follow_up_on: due || null,
        next_step: step,
      },
    });
  };
  return (
    <form className={panelClass} onSubmit={submit}>
      <h2 className="font-semibold">{data ? 'Edit record' : 'New record'}</h2>
      <Field label="Record name">
        <Input
          required
          maxLength={160}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      {initialEmail !== undefined && (
        <Field label="Contact email">
          <Input
            type="email"
            maxLength={254}
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
          />
        </Field>
      )}
      <OrganizationPicker
        value={organization}
        onChange={(value) => {
          setOrganization(value);
          if (value && !name.trim()) setName(value.name);
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stage">
          <select
            className={selectClass}
            value={stage}
            onChange={(event) => setStage(event.target.value as Stage)}
          >
            {Object.entries(stages).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Record owner">
          <select
            className={selectClass}
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
          >
            <option value="">Unassigned</option>
            {owner && !staff.data?.some((person) => person.id === owner) && (
              <option value={owner}>Current owner</option>
            )}
            {staff.data?.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {staff.isError && (
        <Button type="button" variant="outline" size="sm" onClick={() => void staff.refetch()}>
          Retry staff directory
        </Button>
      )}
      <Field label="Follow-up date">
        <Input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
      </Field>
      <Field label="Next step">
        <Textarea
          rows={2}
          maxLength={500}
          value={step}
          onChange={(event) => setStep(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || !name.trim()}>
          {ticket ? 'Create and link ticket' : 'Save record'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

type PanelProps = {
  row?: QueueRow;
  id: string | null;
  ticket: string | null;
  linkedId?: string;
  canLink: boolean;
  hideTimeline?: boolean;
  staff: Map<string, string>;
  note: string;
  setNote: (note: string) => void;
  ticketPage: number;
  activityPage: number;
  onTicketPage: (n: number) => void;
  onActivityPage: (n: number) => void;
};
function RecordPanel({
  row,
  id: existing,
  ticket,
  linkedId,
  canLink,
  hideTimeline,
  staff,
  note,
  setNote,
  ticketPage,
  activityPage,
  onTicketPage,
  onActivityPage,
}: PanelProps) {
  const key = useCrmKey();
  const [created, setCreated] = useState<string | null>(null);
  const id = existing ?? created;
  const detail = useQuery({
    queryKey: [...key, 'detail', id, ticketPage, activityPage],
    enabled: !!key[1] && !!id,
    placeholderData: (previous) => (previous?.id === id ? previous : undefined),
    queryFn: () =>
      crmRpc<Detail>('crm_detail', {
        p_id: id,
        p_ticket_page: ticketPage,
        p_activity_page: activityPage,
      }),
  });
  const data: Detail = detail.data ?? {
    id: '',
    name: row?.name.slice(0, 160) ?? '',
    member_id: row?.member_id ?? null,
    organization_id: row?.organization_id ?? null,
    organization_name: row?.organization_name ?? null,
    claim_status: row?.claim_status ?? null,
    owner_id: null,
    stage: 'new',
    version: 0,
    follow_up_on: null,
    next_step: null,
    contacts: [],
    tickets: [],
    ticket_count: 0,
    activity: [],
    activity_count: 0,
    affiliate_partners: [],
    affiliate_merchants: [],
  };
  const values = {
    name: data.name,
    stage: data.stage,
    member_id: data.member_id,
    organization_id: data.organization_id,
    owner_id: data.owner_id,
    follow_up_on: data.follow_up_on,
    next_step: data.next_step,
  };
  const [editing, setEditing] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [finding, setFinding] = useState(false);
  const [contact, setContact] = useState<Contact | 'new' | null>(null);
  const save = useCrmWrite<string>('crm_save', (saved) => {
    if (saved) setCreated(saved);
  });
  const ensure = async () => {
    if (id) return { id };
    const saved = await crmRpc<string>('crm_save', { p_values: values });
    if (!saved) throw new Error('Could not start this record.');
    return { id: saved, created: () => setCreated(saved) };
  };
  const link = useCrmWrite('crm_ticket_link', () => {
    setFinding(false);
    if (ticketPage) onTicketPage(0);
  });
  const [timelineVersion, setTimelineVersion] = useState(0);
  const addNote = useCrmWrite(
    'crm_note',
    () => {
      setNote('');
      setTimelineVersion((v) => v + 1);
      if (activityPage) onActivityPage(0);
    },
    ensure,
  );
  const pending = save.isPending || addNote.isPending || link.isPending;
  const changeTicket = (ticketId: string, remove: boolean) => {
    if (!id) {
      save.mutate({ p_values: values, p_ticket: ticketId }, { onSuccess: () => setFinding(false) });
      return;
    }
    link.mutate({ p_id: id, p_ticket: ticketId, p_remove: remove });
  };
  const schedule = (due: string, step: string) => {
    const clearing = !due && !step.trim();
    save.mutate(
      {
        p_id: id,
        p_version: data.version || null,
        p_values: { ...values, follow_up_on: due || null, next_step: step },
      },
      {
        onSuccess: () => {
          setScheduling(false);
          toast.success(
            clearing ? 'Follow-up completed' : 'Follow-up saved',
            id && (data.follow_up_on !== (due || null) || data.next_step !== (step.trim() || null))
              ? {
                  action: {
                    label: 'Undo',
                    onClick: () =>
                      save.mutate(
                        { p_id: id, p_version: data.version + 1, p_values: values },
                        { onSuccess: () => toast.success('Follow-up restored') },
                      ),
                  },
                }
              : undefined,
          );
        },
      },
    );
  };
  if (id && !detail.data)
    return detail.isPending ? (
      <AdminCardSkeleton />
    ) : (
      <div role="alert">
        Record unavailable. <Button onClick={() => void detail.refetch()}>Retry</Button>
      </div>
    );
  const sectionClass = 'min-w-0 space-y-4';
  return (
    <>
      {editing ? (
        <RelationshipForm
          data={data}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            setCreated(saved);
            setEditing(false);
          }}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <h2 className="break-words text-2xl font-semibold tracking-tight">{data.name}</h2>
              <p className="break-words text-13 text-muted-foreground">
                {row
                  ? subtitle(row)
                  : data.member_id
                    ? 'Member'
                    : data.organization_id
                      ? 'Business'
                      : 'Independent'}
                {id && ' · ' + stages[data.stage]} ·{' '}
                <select
                  aria-label="Assign owner"
                  className="max-w-full bg-background font-medium text-foreground"
                  disabled={pending || detail.isFetching}
                  value={data.owner_id ?? ''}
                  onChange={(e) =>
                    save.mutate(
                      {
                        p_id: id,
                        p_version: data.version || null,
                        p_values: { ...values, owner_id: e.target.value || null },
                      },
                      { onSuccess: () => toast.success('Owner saved') },
                    )
                  }
                >
                  <option value="">Unassigned</option>
                  {data.owner_id && !staff.has(data.owner_id) && (
                    <option value={data.owner_id}>Assigned</option>
                  )}
                  {Array.from(staff, ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Edit record
            </Button>
          </div>
          <div className="flex flex-wrap gap-4 text-13 underline">
            {data.member_id && (
              <Link to={'/admin/postfach?view=crm&section=members&member=' + data.member_id}>
                Manage account
              </Link>
            )}
            {data.organization_id && (
              <>
                <Link to={'/admin/content/organizations?edit=' + data.organization_id}>
                  Edit business
                </Link>
                <Link
                  to={
                    '/admin/postfach?view=crm&section=claims&type=organizations&id=' +
                    data.organization_id
                  }
                >
                  Claims
                  {data.claim_status && data.claim_status !== 'unclaimed'
                    ? ' · ' + data.claim_status
                    : ''}
                </Link>
              </>
            )}
          </div>
          {scheduling ? (
            <div className={panelClass}>
              <FollowUp
                key={data.version}
                data={data}
                pending={pending}
                onSave={schedule}
                onCancel={() => setScheduling(false)}
              />
            </div>
          ) : data.next_step || data.follow_up_on ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-container bg-muted p-4">
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-13 font-medium">
                  {data.follow_up_on ? 'Follow-up · ' + data.follow_up_on : 'Next step'}
                </p>
                <p className="whitespace-pre-wrap break-words text-lg font-semibold">
                  {data.next_step}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={pending} onClick={() => schedule('', '')}>
                  Done
                </Button>
                <Button size="sm" variant="outline" onClick={() => setScheduling(true)}>
                  Edit follow-up
                </Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setScheduling(true)}>
              Add follow-up
            </Button>
          )}
        </div>
      )}
      {(data.affiliate_partners.length > 0 || data.affiliate_merchants.length > 0) && (
        <section className={panelClass}>
          <h3 className="font-semibold">Affiliate accounts</h3>
          {[
            { tab: 'partners', records: data.affiliate_partners },
            { tab: 'merchants', records: data.affiliate_merchants },
          ].map(
            ({ tab, records }) =>
              records.length > 0 && (
                <ul key={tab} className="space-y-2 text-13">
                  {records.map((record) => (
                    <li key={record.id}>
                      {record.name} · {record.enabled ? 'Enabled' : 'Disabled'}
                    </li>
                  ))}
                  <li>
                    <Link className="underline" to={`/admin/content/organizations?tab=${tab}`}>
                      Manage {tab}
                    </Link>
                  </li>
                </ul>
              ),
          )}
          <Link className="text-13 underline" to="/admin/postfach?view=crm&section=affiliate">
            Affiliate performance
          </Link>
        </section>
      )}
      <div className="grid min-w-0 gap-6 border-t border-border-hairline pt-4 xl:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1.4fr)_minmax(16rem,1fr)]">
        <section aria-label="Notes" className={sectionClass}>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              addNote.mutate({ p_id: data.id, p_body: note });
            }}
          >
            <Field label="Private note">
              <Textarea
                rows={2}
                maxLength={4000}
                value={note}
                disabled={addNote.isPending}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <Button type="submit" size="sm" variant="outline" disabled={!note.trim() || pending}>
              Add note
            </Button>
          </form>
        </section>
        <div className="min-w-0 space-y-6 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:border-l xl:border-border-hairline xl:pl-4">
          <section aria-label="Contacts" className={sectionClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Contacts</h3>
              <Button
                disabled={pending || !!contact}
                variant="outline"
                size="sm"
                onClick={() => setContact('new')}
              >
                Add contact
              </Button>
            </div>
            {contact === 'new' && (
              <ContactForm
                ensure={ensure}
                relationship={data.id}
                onClose={() => setContact(null)}
              />
            )}
            {!data.contacts.length && !contact && <AdminEmpty noun="contacts" variant="inline" />}
            <ul className="space-y-2">
              {data.contacts.map((person) => (
                <li key={person.id}>
                  {contact !== 'new' && contact?.id === person.id ? (
                    <ContactForm
                      relationship={data.id}
                      contact={person}
                      onClose={() => setContact(null)}
                    />
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-13">
                      <div className="min-w-0 break-words">
                        <p className="font-medium">
                          {person.name}
                          {person.role && ` · ${person.role}`}
                        </p>
                        {person.email && <p className="text-muted-foreground">{person.email}</p>}
                        {person.email && (
                          <p className="text-muted-foreground">
                            {person.subscriber_id ? (
                              <Link
                                className="underline"
                                to={`/admin/postfach?view=crm&section=marketing&tab=subscribers&subscriber=${person.subscriber_id}`}
                              >
                                Marketing · {person.subscription_status}
                              </Link>
                            ) : person.subscription_status === 'suppressed' ? (
                              'Marketing · suppressed'
                            ) : (
                              'No marketing subscription'
                            )}
                          </p>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!!contact || pending}
                        onClick={() => setContact(person)}
                        aria-label={`Edit ${person.name}`}
                      >
                        Edit
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Tickets" className={sectionClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Tickets</h3>
              <Button
                variant="outline"
                size="sm"
                aria-expanded={finding}
                onClick={() => setFinding(!finding)}
              >
                {finding ? 'Cancel search' : 'Link ticket'}
              </Button>
            </div>
            {finding && (
              <TicketSearch
                data={data}
                pending={pending}
                onLink={(id) => changeTicket(id, false)}
              />
            )}
            {ticket && canLink && (
              <Button size="sm" disabled={pending} onClick={() => changeTicket(ticket, false)}>
                Link this ticket
              </Button>
            )}
            {ticket && linkedId && linkedId !== data.id && (
              <Link className="text-13 underline" to={relationshipPath(linkedId)}>
                Open ticket’s current relationship
              </Link>
            )}
            {!data.tickets.length && (
              <p className="text-13 text-muted-foreground">No linked tickets.</p>
            )}
            <ul className="space-y-2">
              {data.tickets.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-13"
                >
                  <TicketPreview item={item} />{' '}
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Unlink ticket ${item.number}`}
                    disabled={pending}
                    onClick={() => changeTicket(item.id, true)}
                  >
                    Unlink
                  </Button>
                </li>
              ))}
            </ul>
            <RecordPages
              total={data.ticket_count}
              page={ticketPage}
              onPage={onTicketPage}
              noun="tickets"
            />
          </section>
        </div>
        {!hideTimeline && (
          <ContactTimeline
            key={timelineVersion}
            id={id}
            member={data.member_id}
            org={data.organization_id}
            staff={staff}
            page={activityPage}
            onPage={onActivityPage}
          />
        )}
      </div>
    </>
  );
}

export function ContactTimeline({
  id,
  member,
  org,
  ticket,
  staff,
  page,
  onPage,
  fallback,
}: {
  id?: string | null;
  member?: string | null;
  org?: string | null;
  ticket?: string;
  staff: Map<string, string>;
  page?: number;
  onPage?: (p: number) => void;
  fallback?: ReactNode;
}) {
  const key = useCrmKey();
  const [localPage, setLocalPage] = useState(0);
  const activityPage = page ?? localPage;
  const onActivityPage = onPage ?? setLocalPage;
  const [filter, setFilter] = useState('all');
  const history = useQuery({
    queryKey: [...key, 'history', id, member, org, ticket, filter, activityPage],
    gcTime: 0,
    refetchInterval: 30000,
    enabled: !!key[1] && !!(id || member || org || ticket),
    queryFn: () =>
      crmRpc<{
        rows: HistoryItem[];
        total: number;
        reminder?: { date: string | null; step: string | null } | null;
      }>('inbox_contact_timeline', {
        p_ticket: ticket ?? null,
        p_id: id ?? null,
        p_member: id ? null : member,
        p_org: id ? null : org,
        p_filter: filter,
        p_page: activityPage,
      }),
  });
  const reminder = ticket || filter === 'follow-ups' ? history.data?.reminder : null;
  return (
    <section
      aria-label="Contact timeline"
      className="min-w-0 space-y-4 xl:col-start-1 xl:row-start-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          Timeline {history.data?.total ? '· ' + history.data.total : ''}
        </h3>
        <Button
          variant="ghost"
          size="sm"
          disabled={history.isFetching}
          onClick={() => void history.refetch()}
        >
          Refresh timeline
        </Button>
      </div>
      {reminder && (
        <div className="break-words rounded-element bg-muted p-2 text-13">
          <strong>Follow-up {reminder.date}</strong>
          <p>{reminder.step}</p>
        </div>
      )}
      <div role="group" aria-label="Filter timeline" className="flex flex-wrap gap-1">
        {['all', 'messages', 'notes', 'follow-ups', 'tickets', 'changes'].map((value) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? 'default' : 'ghost'}
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
              if (activityPage) onActivityPage(0);
            }}
          >
            {value === 'messages' ? 'Messages & email' : value[0].toUpperCase() + value.slice(1)}
          </Button>
        ))}
      </div>
      {history.isError && fallback}
      {history.isError && <p role="alert">Could not load activity. Refresh to retry.</p>}
      {history.isLoading && <p role="status">Loading activity…</p>}
      {history.data?.rows?.length === 0 && !(filter === 'follow-ups' && reminder) && (
        <AdminEmpty
          variant="inline"
          noun={
            filter === 'messages' ? 'recorded emails or system notifications' : 'activity entries'
          }
          filtered={filter !== 'all'}
        />
      )}
      <ol className="divide-y divide-border-hairline">
        {history.data?.rows?.map((item) => (
          <ActivityEntry key={item.kind + item.id} item={item} staff={staff} />
        ))}
      </ol>
      <RecordPages
        total={history.data?.total ?? 0}
        page={activityPage}
        onPage={onActivityPage}
        noun="activity"
      />
    </section>
  );
}
type HistoryItem = Detail['activity'][number] & {
  category: string;
  subject: string | null;
  recipient: string | null;
  status: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  ticket_id: string | null;
};

function ActivityEntry({ item, staff }: { item: HistoryItem; staff: Map<string, string> }) {
  const message = item.category === 'messages';
  const actor =
    item.kind === 'inbound'
      ? item.recipient || 'Sender'
      : item.actor_id
        ? (staff.get(item.actor_id) ?? 'Staff')
        : message || item.kind === 'ticket_event'
          ? 'System'
          : 'Former staff';
  return (
    <li className="space-y-1 py-4 text-13 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{activityLabels[item.kind]}</strong>
        {item.status && (
          <Badge variant="outline" className="capitalize">
            {item.status}
          </Badge>
        )}
      </div>
      <p className="text-muted-foreground">
        {actor} ·{' '}
        <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
      </p>
      {item.subject && <p className="font-medium">{item.subject}</p>}
      {item.kind !== 'inbound' && item.recipient && <p>To {item.recipient}</p>}
      {item.accepted_at && <p>Accepted · {new Date(item.accepted_at).toLocaleString()}</p>}
      {item.delivered_at && <p>Delivered · {new Date(item.delivered_at).toLocaleString()}</p>}
      {item.body ? (
        (message && item.kind !== 'inbound' && item.kind !== 'reply') || item.body.length > 300 ? (
          <details>
            <summary className="cursor-pointer py-1 underline">
              {message ? 'View message' : 'View details'}
            </summary>
            <p className="whitespace-pre-wrap">{item.body}</p>
          </details>
        ) : (
          <p className="whitespace-pre-wrap">{item.body}</p>
        )
      ) : (
        message && <p className="text-muted-foreground">Preview unavailable</p>
      )}
      {item.ticket_id && (
        <Link className="underline" to={ticketPath(item.ticket_id)}>
          View ticket in Inbox
        </Link>
      )}
    </li>
  );
}

function RecordPages({
  total,
  page,
  onPage,
  noun,
}: {
  total: number;
  page: number;
  onPage: (page: number) => void;
  noun: string;
}) {
  if (total <= 25 && page === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Previous {noun}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={(page + 1) * 25 >= total}
        onClick={() => onPage(page + 1)}
      >
        Next {noun}
      </Button>
    </div>
  );
}

function ContactForm({
  ensure,
  relationship,
  contact,
  onClose,
}: {
  ensure?: EnsureRecord;
  relationship: string;
  contact?: Contact;
  onClose: () => void;
}) {
  const [name, setName] = useState(contact?.name ?? '');
  const [email, setEmail] = useState(contact?.email ?? '');
  const [role, setRole] = useState(contact?.role ?? '');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [version] = useState(contact?.version);
  const save = useCrmWrite('crm_contact_save', onClose, ensure);
  const submit = (remove: boolean) =>
    save.mutate({
      p_relationship: relationship,
      p_values: { name, email, role },
      p_contact: contact?.id ?? null,
      p_version: version || null,
      p_remove: remove,
    });
  return (
    <form
      className={panelClass}
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <Field label="Contact name">
        <Input
          required
          maxLength={160}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Email">
        <Input
          type="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <Field label="Role">
        <Input maxLength={120} value={role} onChange={(event) => setRole(event.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={!name.trim() || save.isPending}>
          Save contact
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onClose}>
          Cancel
        </Button>
        {contact && (
          <Button
            size="sm"
            variant={confirmRemove ? 'destructive' : 'ghost'}
            type="button"
            disabled={save.isPending}
            onClick={() => (confirmRemove ? submit(true) : setConfirmRemove(true))}
          >
            {confirmRemove ? 'Confirm removal' : 'Remove contact'}
          </Button>
        )}
      </div>
    </form>
  );
}

function FollowUp({
  data,
  pending,
  onSave,
  onCancel,
}: {
  onCancel: () => void;
  data: Detail;
  pending: boolean;
  onSave: (due: string, step: string) => void;
}) {
  const [due, setDue] = useState(data.follow_up_on ?? '');
  const [step, setStep] = useState(data.next_step ?? '');
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(due, step);
      }}
    >
      <Field label="Follow-up date">
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        {[1, 7].map((days) => (
          <Button
            type="button"
            key={days}
            size="sm"
            variant="outline"
            onClick={() => {
              const date = new Date();
              date.setDate(date.getDate() + days);
              setDue(
                [
                  date.getFullYear(),
                  String(date.getMonth() + 1).padStart(2, '0'),
                  String(date.getDate()).padStart(2, '0'),
                ].join('-'),
              );
            }}
          >
            {days === 1 ? 'Tomorrow' : 'In one week'}
          </Button>
        ))}
      </div>
      <Field label="Next step">
        <Textarea rows={3} maxLength={500} value={step} onChange={(e) => setStep(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || (!due && !step.trim() && !data.follow_up_on && !data.next_step)}
        >
          Save follow-up
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {(data.follow_up_on || data.next_step) && (
          <Button variant="ghost" type="button" disabled={pending} onClick={() => onSave('', '')}>
            Clear follow-up
          </Button>
        )}
      </div>
    </form>
  );
}

function TicketPreview({ item }: { item: Detail['tickets'][number] }) {
  const key = useCrmKey();
  const [open, setOpen] = useState(false);
  const cache = useQueryClient();
  const update = useMutation({
    mutationFn: (t: ContactTicket) =>
      crmRpc('contact_center_update', {
        p_id: t.id,
        p_version: t.version,
        p_patch: { status: t.status === 'resolved' ? 'open' : 'resolved' },
      }),
    onSuccess: (_, t) =>
      toast.success(t.status === 'resolved' ? 'Ticket reopened' : 'Ticket resolved'),
    onError: (error) => toast.error(error.message),
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: [...key, 'preview', item.id] });
      void cache.invalidateQueries({ queryKey: [...key, 'detail'] });
      void cache.invalidateQueries({ queryKey: [...key, 'history'] });
      void cache.invalidateQueries({ queryKey: [...key, 'search-tickets'] });
      void cache.invalidateQueries({ queryKey: ['contact-center', key[1]] });
    },
  });
  const preview = useQuery({
    queryKey: [...key, 'preview', item.id],
    enabled: open && !!key[1],
    queryFn: async () =>
      (
        await crmRpc<{ tickets: ContactTicket[] }>('contact_center_list', {
          p_ticket: item.id,
          p_view: 'all',
        })
      )?.tickets[0] ?? null,
  });
  return (
    <details className="min-w-0 flex-1" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer py-2">
        Ticket #{item.number} · {item.queue} · {item.status}
      </summary>
      {open && (
        <div className="space-y-2 break-words rounded-element bg-muted p-2">
          {preview.isPending ? (
            <AdminCardSkeleton />
          ) : preview.data ? (
            <>
              <strong>{preview.data.subject}</strong>
              <p>{preview.data.sender}</p>
              <p className="whitespace-pre-wrap">{preview.data.body}</p>
              {preview.data.status !== 'spam' && (
                <Button
                  size="sm"
                  disabled={update.isPending || preview.isFetching}
                  onClick={() => preview.data && update.mutate(preview.data)}
                >
                  {preview.data.status === 'resolved' ? 'Reopen ticket' : 'Resolve ticket'}
                </Button>
              )}
            </>
          ) : (
            <p>Preview unavailable.</p>
          )}
          <Link className="block underline" to={ticketPath(item.id)}>
            Open in Inbox
          </Link>
        </div>
      )}
    </details>
  );
}

function TicketSearch({
  data,
  pending,
  onLink,
}: {
  data: Detail;
  pending: boolean;
  onLink: (id: string) => void;
}) {
  const key = useCrmKey();
  const [search, setSearch] = useState('');
  const term = useDebounce(search.trim(), 300);
  const results = useQuery({
    queryKey: [...key, 'search-tickets', term],
    enabled: !!key[1] && !!term,
    queryFn: () =>
      crmRpc<{ tickets: ContactTicket[]; total: number }>('contact_center_list', {
        p_view: 'all',
        p_search: term.replace(/^#(?=\d)/, ''),
        p_page: 0,
      }),
  });
  return (
    <div className="space-y-2">
      <Input
        type="search"
        aria-label="Find ticket"
        placeholder="Ticket number, subject or sender…"
        maxLength={160}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {search.trim() &&
        (term !== search.trim() || results.isPending ? (
          <p role="status">Searching…</p>
        ) : results.isError ? (
          <Button variant="outline" onClick={() => void results.refetch()}>
            Retry ticket search
          </Button>
        ) : (
          <>
            {!results.data?.tickets.length && <p role="status">No matching tickets.</p>}
            {results.data?.tickets.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 border-b py-2 text-13"
              >
                <div className="min-w-0 break-words">
                  <strong>
                    #{item.number} · {item.subject}
                  </strong>
                  <p className="text-muted-foreground">
                    {item.sender} · {item.status}
                  </p>
                </div>
                {data.tickets.some((t) => t.id === item.id) ? (
                  <Badge variant="secondary">Linked</Badge>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Link ticket ${item.number}`}
                    disabled={pending}
                    onClick={() => onLink(item.id)}
                  >
                    Link
                  </Button>
                )}
              </div>
            ))}
            {(results.data?.total ?? 0) > 8 && (
              <p className="text-13 text-muted-foreground">
                Showing first 8 matches. Refine search for more.
              </p>
            )}
          </>
        ))}
    </div>
  );
}
