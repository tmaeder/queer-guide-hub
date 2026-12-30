import { useEffect, useState } from 'react';
import { useDebounce } from '@/hooks/useDebounce';
import { useSearchParams } from 'react-router';
import {
  Inbox,
  SlidersHorizontal,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  Mail,
  Clock,
  Check,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';

import { AdminInlineSpinner, AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import ContactContextPanel from './ContactContextPanel';
import RelationshipWorkspace, {
  TicketRelationship,
  ContactTimeline,
} from './RelationshipWorkspace';
import { StaffReplyDialog, StaffReplyHistory } from '@/components/admin/StaffReplyDialog';
import { useContactCenter, useContactConversation } from '@/hooks/useContactCenter';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useMutation } from '@tanstack/react-query';
import {
  ticketViews,
  sourceLabels,
  statusLabels,
  responseTarget,
  type ContactTicket,
  type ContactRule,
} from '@/lib/contactCenter';
import { cn } from '@/lib/utils';

const selectClass =
  'h-10 w-full min-w-0 rounded-element border border-input bg-background px-2 text-13 disabled:opacity-50';
const dateLabel = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function ContactCenter({ tools }: { tools?: React.ReactNode }) {
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState({ text: '', revision: 0 });
  const search = input.text;
  const deferred = useDebounce(input, 300);
  const deferredSearch = deferred.text.trim();
  const ticketView = params.get('view') === 'crm' ? null : params.get('view');
  const view = ticketView ?? (deferredSearch ? 'all' : 'active');
  const setSearch = (text: string) => {
    setInput((prev) => ({ text, revision: prev.revision + 1 }));
    setParams(
      (prev) => {
        const next = new URLSearchParams();
        if (ticketView) next.set('view', ticketView);
        if (prev.has('source')) next.set('source', prev.get('source')!);
        if (prev.has('queue') && prev.get('queue') !== '1') next.set('queue', prev.get('queue')!);
        return next;
      },
      { replace: true },
    );
  };
  const clearContact = (next: URLSearchParams) => {
    for (const key of [
      'person',
      'relationship',
      'org',
      'member',
      'new',
      'section',
      'ticketPage',
      'activityPage',
    ])
      next.delete(key);
  };
  const contactSelected = ['person', 'relationship', 'org', 'member', 'new'].some((k) =>
    params.has(k),
  );
  const queue = params.get('queue') === '1' ? 'all' : (params.get('queue') ?? 'all');
  const source = params.get('source') ?? 'all';
  const page = Math.max(
    0,
    Math.floor(
      Number(params.get('inboxPage') ?? (params.get('view') === 'crm' ? 0 : params.get('page'))) ||
        0,
    ),
  );
  const selectedId = params.get('ticket');
  const [showRules, setShowRules] = useState(false);
  const mobileDetail = !!selectedId || contactSelected;
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { user, list, selectedTicket, rules, staff, update, refresh } = useContactCenter(
    {
      search: deferredSearch,
      revision: deferred.revision,
      view,
      queue,
      source,
      page,
    },
    selectedId,
  );
  const tickets = list.data?.tickets ?? [];
  const selected = contactSelected
    ? undefined
    : selectedId
      ? (tickets.find((t) => t.id === selectedId) ?? selectedTicket?.data)
      : tickets[0];
  const setFilter = (key: string, value: string) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete('page');
      next.delete('inboxPage');
      next.delete('ticket');
      clearContact(next);
      return next;
    });
  };
  const noteKey = user?.id + '/' + selected?.id;
  const index = tickets.findIndex((item) => item.id === selected?.id);
  const nextTicket = index >= 0 ? tickets[index + 1] : undefined;
  const selectTicket = (id?: string) => {
    const next = new URLSearchParams(params);
    clearContact(next);
    if (id) next.set('ticket', id);
    else next.delete('ticket');
    setParams(next);
  };
  const filtered =
    !!search || queue !== 'all' || source !== 'all' || page > 0 || params.has('view');
  useEffect(() => {
    document.title = 'Inbox · Admin · Queer Guide';
  }, []);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <AdminArchetypeHeader
        title="Inbox"
        routeLine={null}
        className="gap-2 py-0"
        actions={
          <>
            {tools}
            <Button variant="outline" size="sm" onClick={() => setShowRules(true)}>
              <SlidersHorizontal className="mr-2 size-4" />
              Automation
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh tickets"
              disabled={list.isFetching}
              onClick={() => void refresh()}
            >
              {list.isFetching ? (
                <AdminInlineSpinner />
              ) : (
                <RefreshCw className="size-4" aria-hidden />
              )}
            </Button>
          </>
        }
      />
      <div className={cn('space-y-2', mobileDetail && 'hidden lg:block')}>
        <div className="flex flex-wrap gap-2" aria-label="Ticket filters">
          <div className="relative min-w-0 flex-1">
            <Input
              aria-label="Search tickets, members and businesses"
              aria-describedby="ticket-search-help"
              maxLength={200}
              className="pr-16"
              onKeyDown={(event) => {
                if (event.key === 'Escape') setSearch('');
              }}
              placeholder="Search tickets, members, businesses, notes or email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-1 top-1 h-8"
                aria-label="Clear search"
                onClick={() => setSearch('')}
              >
                Clear
              </Button>
            )}
          </div>
          <details className="w-full text-13">
            <summary className="cursor-pointer py-1 text-muted-foreground">
              Ticket filters · {ticketViews.find(([id]) => id === view)?.[1] ?? view}
            </summary>
            <nav aria-label="Ticket views" className="flex flex-wrap items-center gap-1">
              {ticketViews.slice(0, 4).map(([id, label]) => (
                <Button
                  key={id}
                  variant={view === id ? 'default' : 'ghost'}
                  size="sm"
                  className="hidden shrink-0 sm:inline-flex"
                  aria-current={view === id ? 'page' : undefined}
                  onClick={() => setFilter('view', id)}
                >
                  {label}
                  <span className="ml-2 tabular-nums opacity-70">
                    {list.data?.counts[id] ?? '—'}
                  </span>
                </Button>
              ))}
              <select
                aria-label="Ticket view"
                className="h-11 min-w-0 flex-1 rounded-element bg-muted px-2 text-13 font-medium sm:hidden"
                value={view}
                onChange={(event) => setFilter('view', event.target.value)}
              >
                {ticketViews.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label} ({list.data?.counts[id] ?? '—'})
                  </option>
                ))}
              </select>
              <select
                aria-label="More ticket views"
                className="hidden h-9 min-w-0 max-w-full rounded-element bg-muted px-2 text-13 sm:block"
                value={ticketViews.slice(4).some(([id]) => id === view) ? view : ''}
                onChange={(event) => setFilter('view', event.target.value)}
              >
                <option value="" disabled>
                  More views
                </option>
                {ticketViews.slice(4).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label} ({list.data?.counts[id] ?? '—'})
                  </option>
                ))}
              </select>
              {filtered && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setInput((prev) => ({ text: '', revision: prev.revision + 1 }));
                    setParams({});
                  }}
                >
                  Reset filters
                </Button>
              )}
            </nav>
            <div className="grid grid-cols-2 gap-2 py-2">
              {' '}
              <select
                aria-label="Queue"
                className={selectClass}
                value={queue}
                onChange={(e) => setFilter('queue', e.target.value)}
              >
                <option value="all">All queues</option>
                {rules.data?.map((rule) => (
                  <option key={rule.queue} value={rule.queue}>
                    {rule.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Channel"
                className={selectClass}
                value={source}
                onChange={(e) => setFilter('source', e.target.value)}
              >
                <option value="all">All channels</option>
                {Object.entries(sourceLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </details>
        </div>
        <p
          id="ticket-search-help"
          className={search.trim() ? 'text-xs text-muted-foreground' : 'sr-only'}
        >
          {search.trim()
            ? `Searching ${view === 'all' ? 'all tickets, including resolved' : (ticketViews.find(([id]) => id === view)?.[1] ?? view)}. Best matches first. Also searching members, businesses and private notes.`
            : 'Search by #ticket, name, email or words in any order. Search includes resolved tickets unless a view is selected.'}
        </p>
        {(search.trim() !== deferredSearch || (list.isFetching && !list.isPending)) && (
          <p role="status" className="text-xs text-muted-foreground">
            Updating results…
          </p>
        )}
      </div>
      <RelationshipWorkspace
        inbox={{
          search,
          setSearch,
          revision: deferred.revision,
          query: deferredSearch,
          hasTickets: list.isPending || tickets.length > 0,
          ticketList: (
            <>
              {list.isError ? (
                <div role="alert" className="rounded-element bg-muted p-6">
                  <p>Could not load tickets. Your requests remain saved.</p>
                  <Button variant="outline" className="mt-4" onClick={() => void refresh()}>
                    Try again
                  </Button>
                </div>
              ) : list.isPending ? (
                <AdminTextSkeleton lines={8} />
              ) : (
                <section
                  aria-label="Ticket list"
                  className={cn(
                    'min-w-0 self-start rounded-panel bg-card shadow-soft',
                    mobileDetail && 'hidden lg:block',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 p-4 text-13 text-muted-foreground">
                    <span role="status">{list.data?.total ?? 0} tickets</span>
                    <span>{search.trim() ? 'Best matches first' : 'Priority · oldest first'}</span>
                  </div>
                  {tickets.length ? (
                    <ul
                      key={page}
                      className="max-h-[32dvh] divide-y divide-border-hairline overflow-y-auto"
                    >
                      {tickets.map((ticket) => (
                        <li key={ticket.id}>
                          <button
                            type="button"
                            className={cn(
                              'w-full min-w-0 border-l-2 border-transparent px-4 py-2 text-left transition-colors hover:bg-muted aria-pressed:border-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                              selected?.id === ticket.id && 'bg-muted',
                            )}
                            aria-pressed={selected?.id === ticket.id}
                            onClick={() => selectTicket(ticket.id)}
                          >
                            <span className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span className="truncate">
                                #{ticket.number} · {sourceLabels[ticket.source_type]}
                              </span>
                              <span
                                className={cn(
                                  'shrink-0 font-medium',
                                  ticket.priority === 'urgent' && 'text-destructive',
                                )}
                              >
                                {ticket.priority === 'normal' ? '' : ticket.priority}
                              </span>
                            </span>
                            <span className="block truncate text-13 font-semibold">
                              {ticket.subject}
                            </span>
                            <span className="mt-1 block truncate text-13 text-muted-foreground">
                              {ticket.sender}
                            </span>
                            {ticket.matched_history && (
                              <span className="mt-1 block text-xs text-muted-foreground">
                                Matched notes or replies
                              </span>
                            )}
                            <span className="mt-2 block truncate text-13 text-muted-foreground">
                              {ticket.body}
                            </span>
                            <span className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <Badge variant="secondary">{statusLabels[ticket.status]}</Badge>
                              <span className="text-muted-foreground">
                                {responseTarget(ticket)}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="p-4 text-center">
                      <Inbox className="mx-auto mb-4 size-6 text-muted-foreground" />
                      <p className="font-semibold">No tickets in this view</p>
                      <p className="mt-2 text-13 text-muted-foreground">
                        Incoming email, contact forms and reports appear here automatically.
                      </p>
                      <Button
                        variant="ghost"
                        className="mt-4"
                        onClick={() => {
                          setParams({ view: 'all' });
                        }}
                      >
                        Show all tickets
                      </Button>
                    </div>
                  )}
                  {((list.data?.total ?? 0) > 50 || page > 0) && (
                    <div className="flex items-center justify-between p-4">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={page === 0}
                        aria-label="Previous ticket page"
                        onClick={() =>
                          setParams((previous) => {
                            const next = new URLSearchParams(previous);
                            next.set('inboxPage', String(page - 1));
                            next.delete('ticket');
                            return next;
                          })
                        }
                      >
                        <ArrowLeft className="size-4" />
                      </Button>
                      <span className="text-13">
                        Page {page + 1} / {Math.ceil((list.data?.total ?? 0) / 50)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={(page + 1) * 50 >= (list.data?.total ?? 0)}
                        aria-label="Next ticket page"
                        onClick={() =>
                          setParams((previous) => {
                            const next = new URLSearchParams(previous);
                            next.set('inboxPage', String(page + 1));
                            next.delete('ticket');
                            return next;
                          })
                        }
                      >
                        <ArrowRight className="size-4" />
                      </Button>
                    </div>
                  )}
                </section>
              )}
            </>
          ),
          detail: (
            <>
              {' '}
              {selected ? (
                <div className={cn('min-w-0', !mobileDetail && 'hidden lg:block')}>
                  <div className="mb-2 flex flex-wrap items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="lg:hidden"
                      onClick={() => selectTicket()}
                    >
                      <ArrowLeft className="mr-2 size-4" />
                      Back to tickets
                    </Button>
                    {index >= 0 && (
                      <>
                        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                          {page * 50 + index + 1} of {list.data?.total}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Previous ticket"
                          disabled={!index}
                          onClick={() => selectTicket(tickets[index - 1].id)}
                        >
                          <ArrowLeft className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Next ticket"
                          disabled={!nextTicket}
                          onClick={() => selectTicket(nextTicket?.id)}
                        >
                          <ArrowRight className="size-4" />
                        </Button>
                      </>
                    )}
                  </div>
                  <TicketDetail
                    key={selected.id}
                    ticket={selected}
                    rules={rules.data ?? []}
                    staff={staff.data ?? []}
                    staffError={staff.isError}
                    userId={user?.id ?? ''}
                    noteBody={notes[noteKey] ?? ''}
                    setNoteBody={(body) =>
                      setNotes((previous) => ({ ...previous, [noteKey]: body }))
                    }
                    saving={update.isPending}
                    resolveNext={
                      nextTicket
                        ? () =>
                            update.mutate(
                              { ticket: selected, patch: { status: 'resolved' } },
                              {
                                onSuccess: () => selectTicket(nextTicket.id),
                              },
                            )
                        : undefined
                    }
                    update={(patch) => update.mutate({ ticket: selected, patch })}
                    refresh={refresh}
                  />
                </div>
              ) : selectedId ? (
                <section aria-label="Selected ticket" className="rounded-panel bg-muted p-6">
                  {selectedTicket?.isPending ? (
                    <AdminTextSkeleton lines={5} />
                  ) : (
                    <>
                      <Button variant="ghost" onClick={() => selectTicket()}>
                        Back to tickets
                      </Button>
                      <p role="alert">Selected ticket could not be loaded.</p>
                      <Button variant="outline" className="mt-4" onClick={() => void refresh()}>
                        Try again
                      </Button>
                    </>
                  )}
                </section>
              ) : (
                <div className="hidden min-h-80 items-center justify-center rounded-panel bg-muted p-8 text-center lg:flex">
                  <div>
                    <Check className="mx-auto mb-4 size-8" />
                    <p className="font-semibold">Select a contact or ticket</p>
                    <p className="mt-2 text-13 text-muted-foreground">
                      Search by name, email or ticket number to see the full timeline.
                    </p>
                  </div>
                </div>
              )}
            </>
          ),
        }}
      />
      <Dialog open={showRules} onOpenChange={setShowRules}>
        <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Intake automation</DialogTitle>
            <DialogDescription>
              On every new request: create a ticket, classify by category, mailbox and subject, then
              set queue, priority and first-response target. Changes apply to future tickets.
            </DialogDescription>
          </DialogHeader>
          {rules.isError ? (
            <p role="alert">Could not load rules.</p>
          ) : rules.isPending ? (
            <AdminTextSkeleton lines={4} />
          ) : (
            rules.data?.map((rule) => <RuleEditor key={rule.queue} rule={rule} onSaved={refresh} />)
          )}
          <p className="text-13 text-muted-foreground">
            Safety → legal → technical → partnerships → general. Disabled rules fall back to general
            support. Replies require staff review. Accepted delivery moves open tickets to waiting
            on customer.
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TicketDetail({
  ticket,
  rules,
  staff,
  staffError,
  userId,
  saving,
  noteBody,
  setNoteBody,
  resolveNext,
  update,
  refresh,
}: {
  ticket: ContactTicket;
  rules: ContactRule[];
  staff: { id: string; name: string }[];
  staffError: boolean;
  userId: string;
  saving: boolean;
  noteBody: string;
  setNoteBody: (body: string) => void;
  resolveNext?: () => void;
  update: (patch: Record<string, string | null>) => void;
  refresh: () => Promise<unknown>;
}) {
  const { events, replies, note } = useContactConversation(ticket);
  const [version, setVersion] = useState(0);
  const [replyOpen, setReplyOpen] = useState(false);
  const isSpam = ticket.status === 'spam';
  const [replyInitialText, setReplyInitialText] = useState('');
  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_13rem]">
      <div className="min-w-0 xl:col-span-2">
        <TicketRelationship
          ticket={ticket.id}
          address={ticket.reply_address}
          sender={ticket.sender}
        />
      </div>
      <article
        aria-label={`Ticket #${ticket.number}`}
        className="min-w-0 rounded-panel bg-card p-4 shadow-soft md:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>#{ticket.number}</span>
          <span>·</span>
          <span>{sourceLabels[ticket.source_type]}</span>
          <Badge variant="secondary">{statusLabels[ticket.status]}</Badge>
        </div>
        <h2 className="break-words text-title font-semibold tracking-tight">{ticket.subject}</h2>
        <div className="mt-4 break-words text-13 text-muted-foreground">
          <p className="font-medium text-foreground">{ticket.sender}</p>
          {ticket.reply_address && <p>{ticket.reply_address}</p>}
          {ticket.to_address && <p>To: {ticket.to_address}</p>}
          <p className="mt-1">{dateLabel(ticket.received_at)}</p>
        </div>
        <p className="mt-6 whitespace-pre-wrap break-words text-13 leading-relaxed">
          {ticket.body || 'No message text supplied.'}
        </p>
        {/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/.test(ticket.issue_url) && (
          <a
            className="mt-4 inline-block text-13 underline"
            href={ticket.issue_url}
            target="_blank"
            rel="noreferrer"
          >
            Linked engineering issue ↗
          </a>
        )}
        <section aria-label="Conversation" className="mt-6 border-t border-border-hairline pt-4">
          {replies.isError && (
            <p role="alert">Could not load reply history. Refresh before replying.</p>
          )}
          {isSpam ? (
            <p className="mt-2 text-13 text-muted-foreground">Change the ticket status to reply.</p>
          ) : (
            <>
              <Button
                className="mt-4"
                disabled={!ticket.can_reply || replies.isPending || replies.isError}
                onClick={() => setReplyOpen(true)}
              >
                <Mail className="mr-2 size-4" />
                Reply to customer
              </Button>
              {resolveNext && ticket.status !== 'resolved' && (
                <Button
                  className="ml-2 mt-4"
                  variant="outline"
                  disabled={saving || !!noteBody.trim() || note.isPending}
                  onClick={resolveNext}
                >
                  Resolve & next
                </Button>
              )}
              {!ticket.can_reply && (
                <p className="mt-2 text-13 text-muted-foreground">
                  No reply address supplied. Use internal notes to track follow-up.
                </p>
              )}
            </>
          )}
        </section>
        <section aria-label="Ticket note" className="mt-6 border-t border-border-hairline pt-4">
          <form
            className="mt-6 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              note.mutate(noteBody, {
                onSuccess: () => {
                  setNoteBody('');
                  setVersion((v) => v + 1);
                },
              });
            }}
          >
            <label htmlFor="ticket-note" className="text-13 font-medium">
              Private note · visible to admins only
            </label>
            <Textarea
              id="ticket-note"
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              maxLength={5000}
              rows={2}
              placeholder="Add context, handover or next steps…"
              disabled={note.isPending}
            />
            {note.isError && (
              <p role="alert" className="text-13 text-destructive">
                {note.error.message}
              </p>
            )}
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!noteBody.trim() || note.isPending}
            >
              {note.isPending ? 'Saving…' : 'Add note'}
            </Button>
          </form>
        </section>
        <ContactTimeline
          key={version}
          ticket={ticket.id}
          staff={new Map(staff.map((person) => [person.id, person.name]))}
          fallback={
            <>
              {replies.data?.length ? <StaffReplyHistory replies={replies.data} /> : null}
              {events.isError && (
                <p role="alert" className="mt-2 text-13 text-destructive">
                  Could not load activity.
                </p>
              )}
              {events.isPending ? (
                <AdminTextSkeleton lines={3} />
              ) : (
                <ol className="mt-4 space-y-4">
                  {events.data?.map((event) => (
                    <li
                      key={event.id}
                      className={cn(
                        'text-13',
                        event.kind === 'note'
                          ? 'rounded-element bg-muted p-4'
                          : 'text-muted-foreground',
                      )}
                    >
                      <p className="mb-1 text-xs">
                        {event.kind === 'intake'
                          ? 'Automation'
                          : event.kind === 'note'
                            ? `Private note · ${staff.find((p) => p.id === event.actor_id)?.name ?? 'Staff'}`
                            : (staff.find((p) => p.id === event.actor_id)?.name ?? 'System')}{' '}
                        · {dateLabel(event.created_at)}
                      </p>
                      <p className="whitespace-pre-wrap break-words">{event.body}</p>
                    </li>
                  ))}
                </ol>
              )}
            </>
          }
        />
        {replyOpen && !isSpam && (
          <StaffReplyDialog
            ticketId={ticket.id}
            initialBody={replyInitialText}
            target={{
              source_type: ticket.source_type,
              source_id: ticket.source_id,
              subject: ticket.subject,
              reply_address: ticket.reply_address || 'Verified submitter account email',
            }}
            onClose={() => setReplyOpen(false)}
            onSaved={() => void refresh()}
          />
        )}
      </article>
      <aside aria-label="Ticket properties" className="min-w-0 rounded-panel bg-muted p-4">
        <h3 className="mb-4 text-13 font-semibold">Ticket details</h3>
        <div className="space-y-4">
          <label className="block text-13">
            Status
            <select
              className={cn(selectClass, 'mt-1')}
              value={ticket.status}
              disabled={saving}
              onChange={(e) => update({ status: e.target.value })}
            >
              {Object.entries(statusLabels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-13">
            Priority
            <select
              className={cn(selectClass, 'mt-1')}
              value={ticket.priority === 'normal' ? '' : ticket.priority}
              disabled={saving}
              onChange={(e) => update({ priority: e.target.value })}
            >
              {['urgent', 'high', 'normal', 'low'].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-13">
            Queue
            <select
              className={cn(selectClass, 'mt-1')}
              value={ticket.queue}
              disabled={saving || !rules.length}
              onChange={(e) => update({ queue: e.target.value })}
            >
              {rules.map((rule) => (
                <option key={rule.queue} value={rule.queue}>
                  {rule.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-13">
            Assigned to
            <select
              className={cn(selectClass, 'mt-1')}
              value={ticket.assignee_id ?? ''}
              disabled={saving || staffError}
              onChange={(e) => update({ assignee_id: e.target.value || null })}
            >
              <option value="">Unassigned</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          {staffError && (
            <p role="alert" className="text-13">
              Could not load staff directory.
            </p>
          )}
          {ticket.assignee_id !== userId && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              disabled={saving}
              onClick={() => update({ assignee_id: userId })}
            >
              Assign to me
            </Button>
          )}
          <div className="border-t border-border-hairline pt-4 text-13">
            <p className="flex items-center gap-2 font-medium">
              <Clock className="size-4" />
              First response
            </p>
            <p className="mt-2">{responseTarget(ticket)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Target: {dateLabel(ticket.response_due_at)}
            </p>
          </div>
        </div>
        <ContactContextPanel
          ticket={ticket}
          onInsert={
            isSpam
              ? undefined
              : (text) => {
                  setReplyInitialText(text);
                  setReplyOpen(true);
                }
          }
        />
      </aside>
    </div>
  );
}
function RuleEditor({ rule, onSaved }: { rule: ContactRule; onSaved: () => Promise<unknown> }) {
  const [priority, setPriority] = useState(rule.priority);
  const [hours, setHours] = useState(String(rule.response_hours));
  const [enabled, setEnabled] = useState(rule.enabled);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await untypedRpc('contact_center_rule_update', {
        p_queue: rule.queue,
        p_priority: priority,
        p_hours: Number(hours),
        p_enabled: enabled,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: onSaved,
  });
  return (
    <form
      className="space-y-2 rounded-element bg-muted p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-13 font-semibold">{rule.label}</p>
        <label className="flex items-center gap-2 text-13">
          <input
            type="checkbox"
            checked={enabled}
            disabled={rule.queue === 'general' || save.isPending}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Enabled
        </label>
      </div>
      <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label className="text-13">
          Priority
          <select
            className={selectClass}
            value={priority}
            disabled={save.isPending}
            onChange={(e) => setPriority(e.target.value as ContactRule['priority'])}
          >
            {['urgent', 'high', 'normal', 'low'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="text-13" htmlFor={`rule-hours-${rule.queue}`}>
          Response target (hours)
          <Input
            id={`rule-hours-${rule.queue}`}
            type="number"
            min="1"
            max="720"
            required
            value={hours}
            disabled={save.isPending}
            onChange={(e) => setHours(e.target.value)}
          />
        </label>
        <Button
          variant="outline"
          type="submit"
          disabled={
            save.isPending ||
            (priority === rule.priority &&
              hours === String(rule.response_hours) &&
              enabled === rule.enabled)
          }
        >
          {save.isPending ? 'Saving…' : 'Save rule'}
        </Button>
      </div>
      {save.isError && (
        <p role="alert" className="text-13 text-destructive">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-13">
          Rule saved.
        </p>
      )}
    </form>
  );
}
