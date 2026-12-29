import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useDebounce } from '@/hooks/useDebounce';
import { useContactCenterStaff } from '@/hooks/useContactCenter';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { AdminCardSkeleton } from '@/components/admin/primitives/AdminLoading';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChevronRight } from '@/components/icons';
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
      if (name === 'crm_ticket_link' || args.p_ticket)
        toast.success(args.p_remove ? 'Ticket unlinked' : 'Ticket linked');
      // A committed write must not wait for directory or Inbox reads.
      const record = args.p_relationship ?? args.p_id;
      void cache.invalidateQueries({
        queryKey: key,
        predicate: ({ queryKey }) => {
          const section = queryKey[2];
          if (section === 'search-tickets' || section === 'preview') return false;
          if (section === 'detail') return !record || queryKey[3] === record;
          if (section === 'ticket') return queryKey[3] === args.p_ticket;
          return section === 'list' || name === 'crm_save' || !record;
        },
      });
    },
    onError: (error) => {
      toast.error(error.message);
      if (ensure) void cache.invalidateQueries({ queryKey: key });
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

export function TicketRelationship({ ticket }: { ticket: string }) {
  const linked = useTicketRelationship(ticket);
  return (
    <section className={panelClass} aria-label="CRM relationship">
      <h3 className="text-sm font-semibold">Relationship</h3>
      {linked.isPending ? (
        <p role="status" className="text-13">
          Checking CRM…
        </p>
      ) : linked.isError ? (
        <Button variant="outline" size="sm" onClick={() => void linked.refetch()}>
          Retry CRM lookup
        </Button>
      ) : (
        <Button asChild variant="outline" size="sm" className="max-w-full">
          <Link
            to={
              linked.data
                ? relationshipPath(linked.data.id)
                : `/admin/postfach?view=crm&ticket=${encodeURIComponent(ticket)}`
            }
          >
            <span className="truncate">{linked.data?.name ?? 'Link to relationship'}</span>
          </Link>
        </Button>
      )}
    </section>
  );
}

export default function RelationshipWorkspace() {
  const [params, setParams] = useSearchParams();
  const key = useCrmKey();
  const search = params.get('q') ?? '';
  const debounced = useDebounce(search.trim(), 250);
  const org = params.get('org');
  const ticket = params.get('ticket');
  const member = params.get('member');
  const view = params.get('scope') ?? (ticket || org || member || debounced ? 'all' : 'open');
  const stage = params.get('stage') ?? 'all';
  const page = Math.min(10000, Math.max(0, Math.floor(Number(params.get('page')) || 0)));
  const creating = params.get('new') === '1';
  const ticketPage = Math.min(
    10000,
    Math.max(0, Math.floor(Number(params.get('ticketPage')) || 0)),
  );
  const activityPage = Math.min(
    10000,
    Math.max(0, Math.floor(Number(params.get('activityPage')) || 0)),
  );
  const setParam = (name: string, value: string | null, resetPage = false) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(name, value);
        else next.delete(name);
        if (resetPage) next.delete('page');
        if (name === 'stage' && value === 'closed') next.set('scope', 'all');
        if (name === 'scope' && value !== 'all' && stage === 'closed') next.delete('stage');
        return next;
      },
      { replace: name === 'q' },
    );
  };
  const list = useQuery({
    queryKey: [...key, 'list', debounced, view, stage, page, org, member],
    enabled: !!key[1],
    queryFn: () =>
      crmRpc<{ rows: Relationship[]; total: number; counts: Record<string, number> }>('crm_list', {
        p_search: debounced,
        p_view: view,
        p_stage: stage,
        p_page: page,
        p_org: org,
        p_member: member,
      }),
  });
  const linked = useTicketRelationship(ticket);
  const context = useQuery({
    queryKey: [...key, 'organization', org],
    enabled: !!key[1] && !!org,
    queryFn: () => crmRpc<Organization[]>('crm_organizations', { p_id: org }),
  });
  const orgRecord = context.data?.[0];
  const memberContext = useQuery({
    queryKey: [...key, 'member', member],
    enabled: !!key[1] && !!member,
    queryFn: () => crmRpc<Member>('crm_member', { p_id: member }),
  });
  const memberRecord = memberContext.data;
  const canCreate =
    (!org || (!!orgRecord && !orgRecord.relationship_id)) &&
    (!member || (!!memberRecord && !memberRecord.relationship_id)) &&
    (!ticket || (linked.isSuccess && !linked.data));
  const isCreating = creating && canCreate;
  const selectedId =
    params.get('relationship') ??
    linked.data?.id ??
    orgRecord?.relationship_id ??
    memberRecord?.relationship_id;
  const detail = useQuery({
    queryKey: [...key, 'detail', selectedId, ticketPage, activityPage],
    enabled: !!key[1] && !!selectedId && !isCreating,
    placeholderData: (previous) => (previous?.id === selectedId ? previous : undefined),
    queryFn: () =>
      crmRpc<Detail>('crm_detail', {
        p_id: selectedId,
        p_ticket_page: ticketPage,
        p_activity_page: activityPage,
      }),
  });
  const staff = useContactCenterStaff();
  const staffNames = new Map(staff.data?.map((person) => [person.id, person.name]));
  const select = (id: string | null, create = false) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set('relationship', id);
      else next.delete('relationship');
      next.delete('ticketPage');
      next.delete('activityPage');
      if (create) next.set('new', '1');
      else next.delete('new');
      return next;
    });
  const total = list.data?.total ?? 0;
  const focused = !!selectedId || isCreating;
  const today = new Date().toISOString().slice(0, 10);
  const reset = () => {
    const next = new URLSearchParams(params);
    for (const key of ['q', 'stage', 'page', 'scope']) next.delete(key);
    next.set('scope', 'all');
    setParams(next);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <AdminArchetypeHeader
        title="Relationships"
        routeLine={null}
        className="gap-2 py-0"
        actions={
          <>
            {ticket && (
              <Button asChild variant="ghost" size="sm">
                <Link to={ticketPath(ticket)}>Back to ticket</Link>
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => select(null, true)}
              disabled={!canCreate || isCreating}
            >
              New relationship
            </Button>
          </>
        }
      />
      {org && (
        <div className="flex flex-wrap items-center gap-2 text-13">
          <span>
            {orgRecord?.name ??
              (context.isPending ? 'Loading organisation…' : 'Organisation unavailable')}
          </span>
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/postfach?view=crm">All relationships</Link>
          </Button>
        </div>
      )}
      {member && (
        <div className="flex flex-wrap items-center gap-2 text-13">
          <span>
            {memberRecord?.name ??
              (memberContext.isPending ? 'Loading member…' : 'Member unavailable')}
          </span>
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/postfach?view=crm">All relationships</Link>
          </Button>
        </div>
      )}
      {ticket &&
        (linked.isError ? (
          <Button variant="outline" size="sm" onClick={() => void linked.refetch()}>
            Retry ticket lookup
          </Button>
        ) : (
          <p className="text-13 text-muted-foreground">
            {linked.data
              ? `Ticket linked to ${linked.data.name}.`
              : 'Choose a relationship, then link this ticket.'}
          </p>
        ))}
      <div
        className={cn('flex flex-wrap gap-1', focused && 'hidden xl:flex')}
        role="group"
        aria-label="Relationship views"
      >
        {[
          ['open', 'Open'],
          ['mine', 'Assigned to me'],
          ['due', 'Follow-up due'],
          ['all', 'All relationships'],
        ].map(([scope, label]) => (
          <button
            key={scope}
            type="button"
            aria-pressed={view === scope}
            className="inline-flex min-h-9 items-center gap-2 rounded-element px-4 text-13 font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() => setParam('scope', scope, true)}
          >
            <span>{label}</span>
            <strong className="tabular-nums opacity-75">{list.data?.counts[scope] ?? '—'}</strong>
          </button>
        ))}
      </div>
      <div
        className={cn(
          'grid min-w-0 gap-4',
          focused && 'xl:grid-cols-[minmax(17rem,1fr)_minmax(0,2fr)]',
        )}
      >
        <section
          className={cn(
            panelClass,
            'min-w-0 self-start',
            focused && 'hidden xl:block xl:sticky xl:top-4',
          )}
          aria-label="Relationship pipeline"
        >
          <div className={cn('grid gap-2', !focused && 'sm:grid-cols-[1fr_12rem_auto]')}>
            <Input
              aria-label="Search relationships"
              placeholder="Search relationships or contacts…"
              value={search}
              onChange={(event) => setParam('q', event.target.value || null, true)}
            />
            <div>
              <select
                aria-label="Stage filter"
                className={selectClass}
                value={stage}
                onChange={(event) => setParam('stage', event.target.value, true)}
              >
                <option value="all">All stages</option>
                {Object.entries(stages).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            {(search || stage !== 'all' || page > 0) && (
              <Button variant="ghost" size="sm" onClick={reset}>
                Show all relationships
              </Button>
            )}
          </div>
          {list.isPending && <p role="status">Loading relationships…</p>}
          {list.isError && (
            <Button variant="outline" onClick={() => void list.refetch()}>
              Retry loading relationships
            </Button>
          )}
          {list.isSuccess && total === 0 && (
            <AdminEmpty
              noun="relationships"
              filtered={!!debounced || stage !== 'all' || view !== 'all'}
            />
          )}
          {list.isSuccess && total > 0 && (
            <>
              <p className="text-13 text-muted-foreground">
                {total} {total === 1 ? 'relationship' : 'relationships'}
              </p>
              {!focused && (
                <div
                  aria-hidden
                  className="hidden grid-cols-[2fr_1fr_1fr_1fr] gap-2 px-4 text-xs font-medium text-muted-foreground md:grid"
                >
                  <span>Relationship / next step</span>
                  <span>Stage</span>
                  <span>Owner</span>
                  <span>Follow-up</span>
                </div>
              )}
              <ul
                key={page}
                className={cn(
                  'divide-y divide-border-hairline',
                  focused && 'max-h-[55dvh] overflow-y-auto',
                )}
              >
                {list.data?.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      aria-current={!isCreating && selectedId === row.id ? 'true' : undefined}
                      className={cn(
                        'grid w-full grid-cols-1 items-center gap-2 rounded-element border-l-2 border-transparent px-4 py-2 text-left text-13 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=true]:border-foreground aria-[current=true]:bg-muted',
                        !focused && 'md:grid-cols-[2fr_1fr_1fr_1fr] md:gap-2',
                      )}
                      onClick={() => select(row.id)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{row.name}</span>
                        {row.next_step && (
                          <span className="mt-1 block truncate text-muted-foreground">
                            {row.next_step}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          'flex flex-wrap items-center gap-2 text-muted-foreground',
                          !focused && 'md:contents',
                        )}
                      >
                        <Badge variant="secondary" className="justify-self-start">
                          {stages[row.stage]}
                        </Badge>
                        <span className="truncate">
                          {row.owner_id
                            ? (staffNames.get(row.owner_id) ?? 'Assigned')
                            : 'Unassigned'}
                        </span>
                        <span
                          className={cn(
                            'tabular-nums',
                            row.stage !== 'closed' &&
                              row.follow_up_on &&
                              row.follow_up_on <= today &&
                              'font-semibold text-destructive',
                          )}
                        >
                          {row.follow_up_on ? (
                            <>
                              <span className={focused ? '' : 'md:sr-only'}>Follow-up </span>
                              {row.follow_up_on === today ? 'Today' : row.follow_up_on}
                            </>
                          ) : (
                            '—'
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {(total > 25 || page > 0) && (
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setParam('page', String(page - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={(page + 1) * 25 >= total}
                onClick={() => setParam('page', String(page + 1))}
              >
                Next
              </Button>
            </div>
          )}
        </section>
        {focused && (
          <div className="min-w-0 space-y-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (
                  !isCreating &&
                  (linked.data?.id || orgRecord?.relationship_id || memberRecord?.relationship_id)
                ) {
                  setParams({ view: 'crm' });
                  return;
                }
                select(null);
              }}
            >
              Back to pipeline
            </Button>
            {isCreating ? (
              <RelationshipForm
                key="new"
                org={orgRecord}
                member={memberRecord}
                ticket={ticket}
                onCancel={() => select(null)}
                onSaved={(id) => select(id)}
              />
            ) : selectedId ? (
              detail.isPending ? (
                <p role="status">Loading relationship…</p>
              ) : detail.isError ? (
                <Button variant="outline" onClick={() => void detail.refetch()}>
                  Retry loading relationship
                </Button>
              ) : detail.data ? (
                <RelationshipDetail
                  key={selectedId}
                  data={detail.data}
                  ticket={ticket}
                  linkedId={linked.data?.id}
                  canLink={linked.isSuccess && !linked.data}
                  staff={staffNames}
                  ticketPage={ticketPage}
                  activityPage={activityPage}
                  onTicketPage={(value) => setParam('ticketPage', String(value))}
                  onActivityPage={(value) => setParam('activityPage', String(value))}
                />
              ) : (
                <p role="status" className="text-13">
                  Relationship unavailable.
                </p>
              )
            ) : null}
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
  data,
  org,
  member,
  ticket,
  onCancel,
  onSaved,
}: {
  data?: Relationship;
  org?: Organization;
  member?: Member | null;
  ticket?: string | null;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const [name, setName] = useState(data?.name ?? org?.name ?? member?.name ?? '');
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
    if (id) onSaved(id);
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      p_id: data?.id ?? null,
      p_version: version ?? null,
      p_ticket: ticket ?? null,
      p_values: {
        name,
        stage,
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
      <h2 className="font-semibold">{data ? 'Edit relationship' : 'New relationship'}</h2>
      <Field label="Relationship name">
        <Input
          required
          maxLength={160}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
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
        <Field label="Relationship owner">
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
          {ticket ? 'Create and link ticket' : 'Save relationship'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

type DirectoryContext = {
  tab: string;
  ensure: EnsureRecord;
  save: (args: Record<string, unknown>) => void;
  saving: boolean;
};
function RelationshipDetail({
  directory,
  data,
  ticket,
  linkedId,
  canLink,
  staff,
  ticketPage,
  activityPage,
  onTicketPage,
  onActivityPage,
}: {
  directory?: DirectoryContext;
  data: Detail;
  ticket: string | null;
  linkedId?: string;
  canLink: boolean;
  staff: Map<string, string>;
  ticketPage: number;
  activityPage: number;
  onTicketPage: (page: number) => void;
  onActivityPage: (page: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState<Contact | 'new' | null>(null);
  const [note, setNote] = useState('');
  const link = useCrmWrite('crm_ticket_link', () => onTicketPage(0));
  const addNote = useCrmWrite(
    'crm_note',
    () => {
      setNote('');
      onActivityPage(0);
    },
    directory?.ensure,
  );
  const sectionClass = directory ? 'space-y-4' : panelClass;
  const changeTicket = (id: string, remove: boolean) =>
    link.mutate({
      p_id: data.id,
      p_ticket: id,
      p_remove: remove,
    });
  return (
    <>
      {!directory &&
        (editing ? (
          <RelationshipForm
            data={data}
            onCancel={() => setEditing(false)}
            onSaved={() => setEditing(false)}
          />
        ) : (
          <section className={panelClass}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="min-w-0 break-words text-xl font-semibold">{data.name}</h2>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Edit relationship
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-13">
              <Badge variant="secondary">{stages[data.stage]}</Badge>
              <span>{data.owner_id ? (staff.get(data.owner_id) ?? 'Assigned') : 'Unassigned'}</span>
              <span>
                {data.follow_up_on ? `Follow-up ${data.follow_up_on}` : 'No follow-up set'}
              </span>
            </div>
            {data.next_step && (
              <p className="whitespace-pre-wrap break-words text-sm">{data.next_step}</p>
            )}
            {data.member_id && (
              <Link
                className="block text-13 underline"
                to={`/admin/postfach?view=crm&section=members&member=${data.member_id}`}
              >
                Linked member account
              </Link>
            )}
            {data.organization_id && (
              <div className="flex flex-wrap items-center gap-2 text-13">
                <Link
                  className="underline"
                  to={`/admin/content/organizations?edit=${data.organization_id}`}
                >
                  {data.organization_name ?? 'Open guide organisation'}
                </Link>
                <Link
                  className="underline"
                  to={`/admin/postfach?view=crm&section=claims&type=organizations&id=${data.organization_id}`}
                >
                  Ownership claims{data.claim_status && ` · ${data.claim_status}`}
                </Link>
              </div>
            )}
          </section>
        ))}
      {!directory &&
        (data.affiliate_partners.length > 0 || data.affiliate_merchants.length > 0) && (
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
      <section hidden={!!directory && directory.tab !== 'Contacts'} className={sectionClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Contacts</h3>
          <Button variant="outline" size="sm" onClick={() => setContact('new')}>
            Add contact
          </Button>
        </div>
        {contact === 'new' && (
          <ContactForm
            ensure={directory?.ensure}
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
      <section hidden={!!directory && directory.tab !== 'Tickets'} className={sectionClass}>
        <h3 className="font-semibold">Linked tickets</h3>
        {directory && (
          <TicketSearch
            data={data}
            pending={directory.saving || link.isPending}
            onLink={(id) => (data.id ? changeTicket(id, false) : directory.save({ p_ticket: id }))}
          />
        )}
        {ticket && canLink && (
          <Button size="sm" disabled={link.isPending} onClick={() => changeTicket(ticket, false)}>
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
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-13">
              {directory ? (
                <TicketPreview item={item} />
              ) : (
                <Link className="underline" to={ticketPath(item.id)}>
                  Ticket #{item.number} · {item.queue} · {item.status}
                </Link>
              )}
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Unlink ticket ${item.number}`}
                disabled={link.isPending}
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
      <section hidden={!!directory && directory.tab !== 'Notes'} className={sectionClass}>
        {!directory && <h3 className="font-semibold">Activity</h3>}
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
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!note.trim() || addNote.isPending}
          >
            Add note
          </Button>
        </form>
        {directory && <h3 className="font-semibold">Recent activity</h3>}
        <ol className="divide-y divide-border-hairline">
          {data.activity.map((item) => (
            <li key={item.id} className="space-y-1 py-2 text-13">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <strong>{activityLabels[item.kind]}</strong>
                <span className="text-muted-foreground">
                  {item.actor_id ? (staff.get(item.actor_id) ?? 'Staff') : 'Former staff'} ·{' '}
                  {new Date(item.created_at).toLocaleString()}
                </span>
              </div>
              {item.body && <p className="whitespace-pre-wrap break-words">{item.body}</p>}
            </li>
          ))}
        </ol>
        <RecordPages
          total={data.activity_count}
          page={activityPage}
          onPage={onActivityPage}
          noun="activity"
        />
      </section>
    </>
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
      p_version: version ?? null,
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

type DirectoryRow = {
  id: string;
  name: string;
  relationship_id: string | null;
  stage: Stage | null;
  roles?: string[];
  slug?: string;
  claim_status?: string;
  email?: string;
  has_profile?: boolean;
};

export function CrmDirectory({ kind }: { kind: 'businesses' | 'members' }) {
  const business = kind === 'businesses';
  const title = business ? 'Businesses' : 'Members';
  const key = useCrmKey();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const debounced = useDebounce(search.trim(), 250);
  const page = Math.min(10000, Math.max(0, Math.floor(Number(params.get('page')) || 0)));
  const directory = useQuery({
    queryKey: [...key, kind, debounced, page],
    enabled: !!key[1],
    queryFn: () =>
      crmRpc<{ total: number; rows: DirectoryRow[] }>(business ? 'crm_businesses' : 'crm_members', {
        p_query: debounced,
        p_page: page,
      }),
  });
  const [selected, setSelected] = useState<DirectoryRow | null>(null);
  const total = directory.data?.total ?? 0;
  const countLabel = total === 1 ? (business ? 'business' : 'member') : kind;
  const pages = Math.ceil(total / 25);
  const updateSearch = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    next.delete('page');
    setParams(next, { replace: true });
  };
  const selectPage = (value: number) => {
    const next = new URLSearchParams(params);
    if (value) next.set('page', String(value));
    else next.delete('page');
    setParams(next);
  };
  return (
    <div className="min-w-0 space-y-4">
      <AdminArchetypeHeader
        title={title}
        routeLine={null}
        className="gap-2 py-0"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link
              to={
                business
                  ? '/admin/content/organizations'
                  : '/admin/postfach?view=crm&section=members&accounts=1'
              }
            >
              {business ? 'Manage organisations' : 'Account administration'}
            </Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          className="w-full sm:max-w-md"
          aria-label={`Search ${kind}`}
          maxLength={160}
          placeholder={
            business ? 'Search by organisation name or slug…' : 'Search by name, username or email…'
          }
          value={search}
          onChange={(event) => updateSearch(event.target.value)}
        />
        {search && (
          <Button size="sm" variant="ghost" onClick={() => updateSearch('')}>
            Clear search
          </Button>
        )}
        <span role="status" className="text-13 tabular-nums text-muted-foreground sm:ml-auto">
          {directory.isFetching || search.trim() !== debounced
            ? 'Searching…'
            : directory.isSuccess && `${total.toLocaleString()} ${countLabel}`}
        </span>
      </div>
      {directory.isPending && <AdminCardSkeleton />}
      {directory.isError && (
        <div role="alert" className="space-y-2">
          <p>Could not load {kind}.</p>
          <Button variant="outline" onClick={() => void directory.refetch()}>
            Retry loading {kind}
          </Button>
        </div>
      )}
      {directory.isSuccess &&
        !directory.data?.rows.length &&
        (page > 0 ? (
          <Button variant="outline" onClick={() => selectPage(0)}>
            Return to first page
          </Button>
        ) : (
          <AdminEmpty noun={kind} filtered={!!debounced} />
        ))}
      {directory.data?.rows.length ? (
        <>
          <p className="text-13 text-muted-foreground">
            Select a name to manage notes, contacts, follow-ups and tickets.
          </p>
          <ul aria-label={title} className="divide-y divide-border-hairline">
            {directory.data.rows.map((row) => {
              const account = new URLSearchParams(params);
              account.set('member', row.id);
              const name = row.name.trim() || row.email || row.slug || 'Unnamed';
              const record = business
                ? `/admin/content/organizations?edit=${row.id}`
                : `?${account}`;
              const description = business
                ? row.roles?.map((role) => role.replaceAll('_', ' ')).join(' · ') || row.slug
                : row.email;
              return (
                <li
                  key={row.id}
                  className="grid min-w-0 items-center gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <button
                    type="button"
                    className="flex min-w-0 items-center gap-2 rounded-element p-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setSelected({ ...row, name })}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold">{name}</span>
                      <span className="block break-words text-13 text-muted-foreground">
                        {description}
                        {!business && !row.has_profile && ' · No profile'}
                      </span>
                    </span>
                    {row.stage && <Badge variant="secondary">{stages[row.stage]}</Badge>}
                    <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground" />
                  </button>
                  <div className="flex items-center gap-1">
                    {(business || row.has_profile) && (
                      <Button asChild variant="ghost" size="sm">
                        <Link to={record}>{business ? 'Edit business' : 'Manage account'}</Link>
                      </Button>
                    )}
                    {business && (
                      <Button asChild variant="ghost" size="sm">
                        <Link
                          to={`/admin/postfach?view=crm&section=claims&type=organizations&id=${row.id}`}
                        >
                          Claims
                          {row.claim_status &&
                            row.claim_status !== 'unclaimed' &&
                            ` · ${row.claim_status}`}
                        </Link>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {pages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => selectPage(page - 1)}
              >
                Previous
              </Button>
              <form
                className="flex items-center gap-1 text-13"
                key={page}
                onSubmit={(event) => {
                  event.preventDefault();
                  selectPage(Number(new FormData(event.currentTarget).get('page')) - 1);
                }}
              >
                <Input
                  className="w-20"
                  type="number"
                  required
                  min={1}
                  max={pages}
                  defaultValue={page + 1}
                  aria-label="Page number"
                  name="page"
                />
                of {pages}
                <Button variant="ghost" size="sm" type="submit">
                  Go
                </Button>
              </form>
              <Button
                variant="outline"
                size="sm"
                disabled={page + 1 >= pages}
                onClick={() => selectPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      ) : null}
      {selected && (
        <DirectoryPanel
          key={selected.id}
          row={selected}
          business={business}
          close={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function DirectoryPanel({
  row,
  business,
  close,
}: {
  row: DirectoryRow;
  business: boolean;
  close: () => void;
}) {
  const key = useCrmKey();
  const [id, setId] = useState(row.relationship_id ?? null);
  const [tab, setTab] = useState('Notes');
  const [ticketPage, setTicketPage] = useState(0);
  const [activityPage, setActivityPage] = useState(0);
  const staff = useContactCenterStaff();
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
    name: row.name.slice(0, 160),
    member_id: business ? null : row.id,
    organization_id: business ? row.id : null,
    organization_name: business ? row.name : null,
    claim_status: null,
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
  const save = useCrmWrite<string>('crm_save', (saved) => {
    if (saved) setId(saved);
  });
  const values = {
    name: data.name,
    stage: data.stage,
    member_id: data.member_id,
    organization_id: data.organization_id,
    owner_id: data.owner_id,
  };
  const ensure = async () => {
    if (id) return { id };
    const created = await crmRpc<string>('crm_save', { p_values: values });
    if (!created) throw new Error('Could not create relationship.');
    return { id: created, created: () => setId(created) };
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent className="flex flex-col gap-4 overflow-hidden bg-background p-4 sm:w-[540px] sm:p-6">
        <div className="space-y-1 pr-10">
          <SheetTitle className="break-words">{row.name}</SheetTitle>
          <SheetDescription className="break-words">
            {business ? row.slug : row.email}
          </SheetDescription>
          {data.id && (
            <div className="flex flex-wrap items-center gap-2 text-13">
              <Badge variant="secondary">{stages[data.stage]}</Badge>
              {data.follow_up_on && (
                <button type="button" className="underline" onClick={() => setTab('Follow-up')}>
                  Follow-up {data.follow_up_on}
                </button>
              )}
              <Link className="text-muted-foreground underline" to={relationshipPath(data.id)}>
                Full relationship
              </Link>
            </div>
          )}
        </div>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label="Record tools" className="grid w-full grid-cols-4 gap-1">
            {['Notes', 'Contacts', 'Follow-up', 'Tickets'].map((label) => (
              <TabsTrigger key={label} value={label} className="px-1 text-xs sm:text-sm">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="min-h-0 flex-1 overflow-y-auto" role="region" aria-label={tab}>
          {id &&
            !detail.data &&
            (detail.isPending ? (
              <AdminCardSkeleton />
            ) : (
              <div role="alert">
                Could not load relationship.{' '}
                <Button onClick={() => void detail.refetch()}>Retry</Button>
              </div>
            ))}
          <div hidden={!!id && !detail.data}>
            <div hidden={tab !== 'Follow-up'}>
              <FollowUp
                key={data.version}
                data={data}
                pending={save.isPending}
                onSave={(due, step) =>
                  save.mutate(
                    {
                      p_id: id || null,
                      p_version: data.version || null,
                      p_values: { ...values, follow_up_on: due || null, next_step: step },
                    },
                    { onSuccess: () => toast.success('Follow-up saved') },
                  )
                }
              />
            </div>
            <RelationshipDetail
              data={data}
              directory={{
                tab,
                ensure,
                saving: save.isPending,
                save: (args) => save.mutate({ p_values: values, ...args }),
              }}
              ticket={null}
              canLink={false}
              staff={new Map(staff.data?.map((person) => [person.id, person.name]))}
              ticketPage={ticketPage}
              activityPage={activityPage}
              onTicketPage={setTicketPage}
              onActivityPage={setActivityPage}
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function FollowUp({
  data,
  pending,
  onSave,
}: {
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
      <Field label="Next step">
        <Textarea rows={3} maxLength={500} value={step} onChange={(e) => setStep(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || (!due && !step.trim() && !data.follow_up_on && !data.next_step)}
        >
          Save follow-up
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
        p_search: term,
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
