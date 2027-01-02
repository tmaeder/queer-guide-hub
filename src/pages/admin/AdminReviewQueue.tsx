import { DirectoryReview } from '@/components/admin/review-workspace/DirectoryReview';
import {
  QualityQueue,
  ReviewQualityStatus,
} from '@/components/admin/review-workspace/QualityQueue';
import { WebsiteEnrichmentQueue } from '@/components/admin/review-workspace/WebsiteEnrichmentQueue';
import { KnowledgeReviewQueue } from '@/components/admin/review-workspace/KnowledgeReviewQueue';
import { Activity, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Check,
  SlidersHorizontal,
  MoreHorizontal,
  Play,
  PanelLeftOpen,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Keyboard,
  RefreshCw,
  Search,
} from '@/components/icons';
import { toast } from 'sonner';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AdminTableSkeleton } from '@/components/admin/primitives/AdminLoading';
import { TriageDetailPanel } from '@/components/admin/triage/TriageDetailPanel';
import { ReviewListRow } from '@/components/admin/review-workspace/ReviewListRow';
import {
  resolveDecision,
  type TriageAction,
  type TriageAnswers,
} from '@/components/admin/triage/resolveDecision';
import { ReviewTaskDetail } from '@/components/admin/review-workspace/ReviewTaskDetail';
import { ReviewOutcomeOption } from '@/components/admin/review-workspace/ReviewOutcomeOption';
import { undoReviewOutcome } from '@/hooks/useReviewOutcome';
import { ReviewCaseDetail } from '@/components/admin/review-workspace/ReviewCaseDetail';
import { ProposalGroupDetail } from '@/components/admin/review-workspace/ProposalGroupDetail';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { ReviewDecisionHeader } from '@/components/admin/review-workspace/ReviewDecisionHeader';
import { ReviewAutomationPanel } from '@/components/admin/review-workspace/ReviewAutomationPanel';
import { ExactVenueAudienceAcceptance } from '@/components/admin/review-workspace/ExactVenueAudienceAcceptance';
import { ReviewSyncNotice } from '@/components/admin/review-workspace/ReviewSyncNotice';
import { VenueBundleQueue } from '@/components/admin/review-workspace/VenueBundleQueue';
import { JevReviewStatus } from '@/components/admin/review-workspace/JevReviewStatus';
import {
  MERGE_REVIEW_SOURCES,
  TAG_REVIEW_SOURCES,
  reviewGroupKey,
  cityReviewReason,
  canApplySuggestionToGroup,
  hasSpecialReview,
  isBulkSafe,
  reviewKey,
  isGroupedProposalSource,
} from '@/components/admin/review-workspace/reviewContracts';
import {
  useAdminReview,
  useReviewCohortBulk,
  useReviewDecision,
  useReviewMachineActivity,
  useRemoveClosedReview,
  useSelectedReviewItem,
  DEFAULT_REVIEW_SCOPE,
  type ReviewDecision,
  type ReviewFilters,
  type ReviewItem,
} from '@/hooks/useAdminReview';
import { ReviewClosedError, reviewClosedMessage, useReviewStatus } from '@/hooks/useReviewStatus';
import { useIsMobile } from '@/hooks/use-mobile';
import { useDebounce } from '@/hooks/useDebounce';
import { useNewsReviewList } from '@/hooks/useNewsStagingSummaries';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const scopeOptions = [
  'human',
  'ready',
  'research',
  'blocked',
  'all',
  'decisions',
  'safety',
  'overdue',
  'public',
] as const;
const SCOPE_LABEL: Record<ReviewFilters['scope'], string> = {
  human: 'Needs review',
  ready: 'Cases ready',
  research: 'Cases in research',
  blocked: 'Blocked cases',
  decisions: 'Raw decisions',
  safety: 'High-risk source rows',
  overdue: 'Overdue source rows',
  all: 'All source rows & findings',
  public: 'Public-impact source rows',
};

/**
 * Renders a count that may be absent, WITHOUT substituting a different one.
 *
 * `human_total` arrives only from a backend carrying 99991796066282, so between the Pages deploy
 * and `db push` it is undefined -- and `undefined.toLocaleString()` throws, taking the whole admin
 * page down. Falling back to another total would print a different population under this label.
 * An em dash degrades visibly instead.
 */
const fmtCount = (n: number | undefined | null) =>
  typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString() : '—';
const selectClass =
  'h-10 w-full min-w-0 rounded-element border border-input bg-card px-4 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const EMPTY_ITEMS: ReviewItem[] = [];

// Keep only keys. Each decision must still use the live item and its current fingerprint.
type ReviewRound = {
  remaining: string[];
  upcoming: string[];
  skipped: string[];
  saved: string[];
  closed: number;
};
const newRound = (remaining: string[], upcoming: string[]): ReviewRound => ({
  remaining,
  upcoming,
  skipped: [],
  saved: [],
  closed: 0,
});
export default function AdminReviewQueue() {
  const [params] = useSearchParams();

  if (params.get('queue') === 'website-enrichment') return <WebsiteEnrichmentQueue />;
  return params.get('queue') === 'knowledge-editorial' ? (
    <KnowledgeReviewQueue />
  ) : (
    <StandardReviewQueue />
  );
}

function StandardReviewQueue() {
  const [params, setParams] = useSearchParams();
  const mobile = useIsMobile();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [round, setRound] = useState<ReviewRound | null>(null);
  const [help, setHelp] = useState(false);
  const search = params.get('q') ?? '';
  const debouncedSearch = useDebounce(search, 300);
  const [lastActed, setLastActed] = useState<ReviewItem | null>(null);
  const [lastOutcome, setLastOutcome] = useState<string | null>(null);
  const [undoingOutcome, setUndoingOutcome] = useState(false);
  const [lastViewedKey, setLastViewedKey] = useState<string | null>(null);
  const [inlineEditing, setInlineEditing] = useState(false);
  const [answersByKey, setAnswersByKey] = useState<Record<string, TriageAnswers>>({});
  const headerRef = useRef<HTMLElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const decisionInFlight = useRef(false);
  const activeDecisionKey = useRef<string | null>(null);
  const mutation = useReviewDecision();
  const removeClosed = useRemoveClosedReview();
  // Cases that left the page here, so the watcher does not report them a second time.
  const leftCases = useRef(new Set<string>());
  const cohortBulk = useReviewCohortBulk();
  const [cohortAction, setCohortAction] = useState<'approve' | 'reject' | null>(null);
  const [cohort, setCohort] = useState<ReviewItem[]>([]);
  const cohortNotes = '';
  const legacyQuality = params.get('queue') === 'cms-quality';
  const viewRaw = legacyQuality ? 'quality' : params.get('view');
  const view =
    viewRaw === 'automation' || viewRaw === 'places' || viewRaw === 'quality' ? viewRaw : 'review';
  if (round && view !== 'review') setRound(null);
  const [visitedPlaces, setVisitedPlaces] = useState(view === 'places');
  if (view === 'places' && !visitedPlaces) setVisitedPlaces(true);
  const family = params.get('family');
  const queue = legacyQuality ? null : params.get('queue');
  const grouping = params.get('group');
  const group =
    grouping === 'city' || grouping === 'issue' || grouping === 'source' ? grouping : 'record';
  const scopeRaw = params.get('scope');
  const filters: ReviewFilters = {
    queues: queue
      ? [queue]
      : family === 'tags'
        ? TAG_REVIEW_SOURCES
        : family === 'merge'
          ? MERGE_REVIEW_SOURCES
          : family === 'enrichment'
            ? ['ai-suggestions', 'tag-enrichment']
            : null,
    search: debouncedSearch,
    scope: scopeOptions.includes(scopeRaw as ReviewFilters['scope'])
      ? (scopeRaw as ReviewFilters['scope'])
      : DEFAULT_REVIEW_SCOPE,
    sort: params.get('sort') === 'age' ? 'age' : 'priority',
    page: Number.isFinite(Number(params.get('page')))
      ? Math.min(21474836, Math.max(1, Math.floor(Number(params.get('page')) || 1)))
      : 1,
  };
  const worklist = ['human', 'ready', 'blocked', 'research'].includes(filters.scope);
  if (worklist)
    Object.assign(filters, { group, content: params.get('content'), issue: params.get('issue') });
  const query = useAdminReview(filters, view === 'review');
  const machine = useReviewMachineActivity(view !== 'review');
  const refreshing = query.isFetching || machine.isFetching;
  const summary = query.summary ?? query.data;
  const items = query.data?.items ?? EMPTY_ITEMS;
  const cards = new Map<string, ReviewItem[]>();
  for (const item of items) {
    const key = JSON.stringify([item.bucket, item.record_key ?? reviewKey(item)]);
    const card = cards.get(key);
    if (card) card.push(item);
    else cards.set(key, [item]);
  }
  const sameTask =
    query.pageComplete &&
    items.length > 1 &&
    items.length <= 50 &&
    items.every((item) => reviewGroupKey(item) === reviewGroupKey(items[0]));
  const bulkSafe = sameTask && items.every(isBulkSafe);
  const pageSuggestions = sameTask && canApplySuggestionToGroup(items);
  const { newsOf, reasonTitleFor } = useNewsReviewList(items, undefined);
  const finished = !!round && !round.remaining.length;
  const selectedKey = round ? (round.remaining[0] ?? null) : params.get('selected');
  const onPage = items.find((item) => reviewKey(item) === selectedKey || item.id === selectedKey);
  const selectedRow = onPage ?? (!finished && !selectedKey && !mobile ? items[0] : undefined);
  const needsGroup =
    !!selectedRow &&
    isGroupedProposalSource(selectedRow) &&
    (selectedRow.meta.review_case as { family?: string } | undefined)?.family === 'record';
  const requestedBookmarkKey = needsGroup ? reviewKey(selectedRow) : selectedKey;
  const bookmarked = useSelectedReviewItem(
    requestedBookmarkKey,
    queue,
    view === 'review' && !query.isLoading && (needsGroup || (!!selectedKey && !onPage)),
    needsGroup ? selectedRow : undefined,
  );
  // A hydrated proposal group can replace its selected member, but only if it
  // actually contains that member. Never show the previous case's evidence
  // beneath a newly selected row (including rows with the same display title).
  const matchesBookmark = (item: ReviewItem) =>
    reviewKey(item) === requestedBookmarkKey || item.id === requestedBookmarkKey;
  const bookmarkMatches =
    !!requestedBookmarkKey &&
    !!bookmarked.data &&
    (matchesBookmark(bookmarked.data) ||
      (bookmarked.data.queue_type === 'review-group' &&
        (bookmarked.members ?? []).some(matchesBookmark)));
  const bookmarkMismatch = !!requestedBookmarkKey && !!bookmarked.data && !bookmarkMatches;
  const selected =
    finished || view !== 'review'
      ? undefined
      : needsGroup
        ? bookmarkMatches
          ? bookmarked.data
          : undefined
        : (selectedRow ?? (bookmarkMatches ? bookmarked.data : undefined));
  const decisionKey = selected ? reviewKey(selected) : null;
  useLayoutEffect(() => {
    activeDecisionKey.current = decisionKey;
    return () => {
      activeDecisionKey.current = null;
    };
  }, [decisionKey]);
  const activeRow = selectedRow ?? selected;
  const activeAnswers = selected ? (answersByKey[reviewKey(selected)] ?? {}) : {};
  const busy = mutation.isPending || cohortBulk.isPending || inlineEditing || undoingOutcome;

  const changeParams = useCallback(
    (changes: Record<string, string | null>, reset = true) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (reset) {
            next.delete('selected');
            next.delete('page');
          }
          for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  useEffect(() => {
    document.title = 'Review queue · Admin · Queer Guide';
  }, []);
  const choose = useCallback(
    (item?: ReviewItem) => {
      mutation.reset();
      if (item) {
        setLastViewedKey(reviewKey(item));
      }
      changeParams({ selected: item ? reviewKey(item) : null }, false);
    },
    [changeParams, mutation],
  );
  const startIndex = selectedRow ? items.indexOf(selectedRow) : 0;
  const pageKeys = items.slice(startIndex).map(reviewKey);
  const roundKeys = pageKeys.slice(0, 10);
  // A round follows the original page order even when saves refill the list.
  const nextKeys = round?.upcoming.slice(0, 10) ?? [];
  const startRound = (keys: string[], upcoming: string[]) => {
    if (!keys.length || busy) return;
    mutation.reset();
    setLastActed(null);
    setLastOutcome(null);
    setLastViewedKey(keys[0]);
    setRound(newRound(keys, upcoming));
    changeParams({ selected: keys[0], focus: '1' }, false);
  };
  const showList = () => {
    setRound(null);
    changeParams({ focus: null, selected: mobile || finished ? null : selectedKey }, false);
  };
  const advanceRound = useCallback(
    (result: 'saved' | 'skipped' | 'closed') => {
      if (!round || !round.remaining.length) return;
      const [current, ...rest] = round.remaining;
      const siblings = new Set((bookmarked.members ?? []).map(reviewKey));
      const remaining = rest.filter((key) => !siblings.has(key));
      setRound({
        ...round,
        remaining,
        upcoming: round.upcoming.filter((key) => !siblings.has(key)),
        saved: result === 'saved' ? [...round.saved, current] : round.saved,
        skipped: result === 'skipped' ? [...round.skipped, current] : round.skipped,
        closed: round.closed + Number(result === 'closed'),
      });
      setLastViewedKey(remaining[0] ?? current);
      changeParams({ selected: remaining[0] ?? null }, false);
    },
    [round, bookmarked.members, changeParams],
  );
  const navigateItem = useCallback(
    (delta: number) => {
      if (round) {
        if (!round.remaining.length) return;
        if (delta > 0) advanceRound('skipped');
        else {
          const previous = round.skipped.at(-1);
          if (!previous) return;
          setRound({
            ...round,
            remaining: [previous, ...round.remaining],
            skipped: round.skipped.slice(0, -1),
          });
          changeParams({ selected: previous }, false);
        }
        mutation.reset();
        return;
      }
      const current = selectedRow ?? selected;
      const index = current ? items.indexOf(current) : -1;
      const members = new Set((bookmarked.members ?? []).map(reviewKey));
      let nextIndex = index + delta;
      while (items[nextIndex] && members.has(reviewKey(items[nextIndex]))) nextIndex += delta;
      const next = items[nextIndex];
      if (next) choose(next);
      else if (delta > 0 && query.data && filters.page * 50 < query.data.total)
        changeParams({ page: String(filters.page + 1), selected: null }, false);
      else if (delta > 0 && current) {
        toast.info('End of list. Skipped cases stay open.');
        choose(items.length > 1 ? items[0] : undefined);
      }
    },
    [
      selected,
      selectedRow,
      round,
      advanceRound,
      mutation,
      bookmarked.members,
      items,
      choose,
      query.data,
      filters.page,
      changeParams,
    ],
  );
  const skip = () => navigateItem(1);
  const nextAfter = useCallback(
    (item: ReviewItem) => {
      const index = items.findIndex((row) => reviewKey(row) === reviewKey(item));
      return index < 0 && item.queue_type === 'review-group'
        ? undefined
        : (items[index + 1] ?? items[index - 1]);
    },
    [items],
  );
  // The open case was decided elsewhere: take it off the list and go on with the next one.
  const leaveClosed = useCallback(
    (item: ReviewItem, message: string) => {
      const key = reviewKey(item);
      if (leftCases.current.has(key)) return;
      leftCases.current.add(key);
      const next = nextAfter(item);
      toast.info(`${message} ${item.title}`);
      void removeClosed(item);
      setInlineEditing(false);
      if (round) advanceRound('closed');
      else changeParams({ selected: next ? reviewKey(next) : null }, false);
      void query.refetch();
    },
    [nextAfter, removeClosed, changeParams, query, round, advanceRound],
  );
  const watched = useReviewStatus(
    selected,
    view === 'review' && !mutation.isPending && !cohortBulk.isPending,
  );
  const closedElsewhere =
    !!selected && !mutation.isPending && !cohortBulk.isPending && watched.data?.open === false;
  const closedMessage = reviewClosedMessage(watched.data?.decided_by);
  useEffect(() => {
    // Unsaved text stays on screen; the notice above the case offers the next one.
    if (closedElsewhere && !inlineEditing) leaveClosed(selected, closedMessage);
  }, [closedElsewhere, inlineEditing, leaveClosed, selected, closedMessage]);
  const decide = useCallback(
    (decision: ReviewDecision) => {
      if (
        mutation.isPending ||
        cohortBulk.isPending ||
        decisionInFlight.current ||
        (inlineEditing && !decision.payload?.event_location && !decision.payload?.proposal_group)
      )
        return;
      // A callback retained by the previous detail must not decide it after
      // navigation or auto-advance. The ref tracks the committed detail identity,
      // not a possibly stale closure or the human-readable title.
      if (activeDecisionKey.current !== reviewKey(decision.item)) {
        toast.warning('The selected case changed. Review the current case before deciding.');
        return;
      }
      decisionInFlight.current = true;
      const next = nextAfter(decision.item);
      mutation.mutate(decision, {
        onSuccess: (batchId) => {
          if (
            (decision.item.meta?.review_case as { family?: string } | undefined)?.family !==
            'artwork'
          ) {
            // Do not re-enable an already saved detail during the next render.
            // Artwork cases may intentionally retain unselected pending members.
            activeDecisionKey.current = null;
            leftCases.current.add(reviewKey(decision.item));
          }
          // Keep the previous success toast away from the sticky decision footer.
          toast.success(`Decision saved: ${decision.item.title}`, { position: 'top-left' });
          setLastActed(!batchId && decision.item.can_reopen ? decision.item : null);
          setLastOutcome(batchId ?? null);
          if (round) advanceRound('saved');
          else changeParams({ selected: next ? reviewKey(next) : null }, false);
        },
        onError: (err) => {
          if (err instanceof ReviewClosedError) leaveClosed(decision.item, err.message);
          else toast.error(err.message);
        },
        onSettled: () => {
          decisionInFlight.current = false;
        },
      });
    },
    [
      mutation,
      cohortBulk.isPending,
      inlineEditing,
      nextAfter,
      leaveClosed,
      changeParams,
      round,
      advanceRound,
    ],
  );
  const legacyAction = useCallback(
    (action: TriageAction) => {
      if (!selected || busy) return;
      if (action === 'skip') {
        navigateItem(1);
        return;
      }
      const result = resolveDecision(selected, action, {
        ...answersByKey[reviewKey(selected)],
        safetyConfirmed: true,
        namesakeConfirmed: true,
      });
      if (!result.ok) {
        toast.warning(result.reason);
        return;
      }
      decide({
        item: selected,
        // Not always the button pressed: "not a venue" approves by archiving both
        // rows and closing the pair as not-a-duplicate.
        action: result.action === 'skip' ? action : result.action,
        notes: result.notes,
        confirm: result.confirm,
        payload: {
          ...result.payload,
          canned_slug: result.cannedSlug,
          namesake_confirmed: action === 'approve',
        },
      });
    },
    [selected, busy, navigateItem, answersByKey, decide],
  );
  const restoreInRound = useCallback(() => {
    const previous = round?.saved.at(-1);
    if (!round || !previous) return;
    setRound({
      ...round,
      remaining: [previous, ...round.remaining],
      saved: round.saved.slice(0, -1),
    });
    changeParams({ selected: previous }, false);
  }, [round, changeParams]);
  const undo = useCallback(() => {
    if (!lastActed || mutation.isPending) return;
    mutation.mutate(
      { item: lastActed, action: 'reopen' },
      {
        onSuccess: () => {
          leftCases.current.delete(reviewKey(lastActed));
          restoreInRound();
          toast.success('Decision undone');
          setLastActed(null);
        },
        onError: (err) => toast.error(err.message),
      },
    );
  }, [lastActed, mutation, restoreInRound]);
  const undoOutcome = useCallback(async () => {
    if (!lastOutcome) return;
    setUndoingOutcome(true);
    try {
      const result = await undoReviewOutcome(lastOutcome);
      if (result.skipped.length) toast.warning(`Not undone: ${result.skipped[0].error}`);
      else {
        restoreInRound();
        toast.success('Decision undone');
      }
      setLastOutcome(null);
      void query.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Undo failed');
    } finally {
      setUndoingOutcome(false);
    }
  }, [lastOutcome, restoreInRound, query]);
  const inRound = !!round;
  const openKey = selected ? reviewKey(selected) : null;
  useEffect(() => {
    // On phones the page itself scrolls (this column is not a scroll container, or the decision
    // bar's sticky bottom would bind to a box that never scrolls and ride below the fold).
    (inRound ? headerRef : detailRef).current?.scrollIntoView?.({ block: 'start' });
  }, [openKey, inRound]);
  // Every shortcut clicks the detail body's own button, so it passes the same gates as a click.
  const press = useCallback((action: 'approve' | 'reject' | 'edit') => {
    detailRef.current
      ?.querySelector<HTMLButtonElement>(`[data-review-action="${action}"]`)
      ?.click();
  }, []);
  const applyGroupSuggestions = (groupItems: ReviewItem[]) => {
    cohortBulk.mutate(
      { items: groupItems, action: 'suggested', notes: '' },
      {
        onSuccess: (result) => {
          changeParams({ selected: null }, false);
          const message = `${result.done} decided${result.failed ? `, ${result.failed} refused` : ''}${result.skipped ? `, ${result.skipped} skipped` : ''}`;
          if (result.failed) toast.warning(`${message}. ${result.firstError ?? ''}`);
          else toast.success(message);
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };
  const runCohort = (action: 'approve' | 'reject') => {
    cohortBulk.mutate(
      { items: cohort, action, notes: cohortNotes },
      {
        onSuccess: (result) => {
          setCohortAction(null);
          changeParams({ selected: null }, false);
          const message = `${result.done} decided${result.failed ? `, ${result.failed} refused` : ''}${result.skipped ? `, ${result.skipped} skipped` : ''}`;
          if (result.failed) toast.warning(`${message}. ${result.firstError ?? ''}`);
          else toast.success(message);
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (
        toolsOpen ||
        filtersOpen ||
        event.repeat ||
        view !== 'review' ||
        target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]') ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const key = event.key;
      if (busy && key !== '?') return;
      if (key === '?') setHelp(true);
      else if (key === 'j' || key === 'k') navigateItem(key === 'j' ? 1 : -1);
      else if (key === 's') navigateItem(1);
      else if (key === 'u') {
        if (lastOutcome) void undoOutcome();
        else undo();
      } else if (selected && (key === 'a' || key === 'r' || key === 'e'))
        press(key === 'a' ? 'approve' : key === 'r' ? 'reject' : 'edit');
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    view,
    navigateItem,
    selected,
    undo,
    lastOutcome,
    undoOutcome,
    press,
    busy,
    toolsOpen,
    filtersOpen,
  ]);
  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 50));
  const total = query.data?.total ?? 0;
  const firstVisible = items.length ? Math.min((filters.page - 1) * 50 + 1, total) : 0;
  const lastVisible = items.length ? Math.min(firstVisible + cards.size - 1, total) : 0;
  const error = mutation.error instanceof ReviewClosedError ? undefined : mutation.error?.message;
  useEffect(() => {
    if (!round && view === 'review' && query.data && filters.page > pages)
      changeParams({ page: String(pages), selected: null }, false);
  }, [query.data, filters.page, pages, changeParams, view, round]);
  const detailOpen = mobile && view === 'review' && !!selected;
  const focus = !!round || (!mobile && params.get('focus') === '1' && !!selected);
  const reviewed = (round?.saved.length ?? 0) + (round?.skipped.length ?? 0) + (round?.closed ?? 0);

  const humanTotal = summary?.human_total ?? query.data?.human_total;
  const filterCount = [
    queue || family,
    filters.content,
    filters.issue,
    filters.scope !== 'human',
    filters.sort !== 'priority',
    group !== 'record',
  ].filter(Boolean).length;
  const resetFilters = () =>
    changeParams({
      scope: null,
      queue: null,
      family: null,
      issue: null,
      content: null,
      group: null,
      sort: null,
      q: null,
    });
  const tools = [
    ['quality', 'Quality'],
    ['automation', 'Automation'],
    ['places', 'Link events to venues'],
  ] as const;
  const goToView = (next: string | null) => {
    setToolsOpen(false);
    setFiltersOpen(false);
    changeParams(
      {
        view: next,
        ...(legacyQuality ? { queue: null } : {}),
        ...(next === 'places' || (view === 'places' && next)
          ? { group: 'venue' }
          : !next && grouping === 'venue'
            ? { group: null }
            : {}),
      },
      false,
    );
  };
  const groupControl = (
    <label className="space-y-1 text-xs text-muted-foreground">
      Group by
      <select
        className={selectClass}
        aria-label="Group by"
        disabled={busy}
        value={view === 'places' ? 'venue' : group}
        onChange={(e) =>
          e.target.value === 'venue'
            ? goToView('places')
            : changeParams({
                view: null,
                group: e.target.value,
                scope: worklist ? filters.scope : null,
              })
        }
      >
        <option value="record">Record</option>
        <option value="venue">Venue · event linking</option>
        <option value="city">City</option>
        <option value="source">Source</option>
        <option value="issue">Issue</option>
      </select>
    </label>
  );
  const stageCountKey =
    filters.scope === 'human'
      ? 'needs_you'
      : filters.scope === 'research'
        ? 'researching'
        : filters.scope === 'ready' || filters.scope === 'blocked'
          ? filters.scope
          : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-background md:overflow-hidden">
      <header
        ref={headerRef}
        className={`relative flex-wrap ${detailOpen && !round ? 'hidden' : 'flex'} shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-2`}
      >
        <AdminArchetypeHeader title="Review queue" routeLine={null} className="py-0" />
        <DirectoryReview />
        {view === 'review' ? (
          <>
            {focus ? (
              <>
                {!finished && (
                  <Button variant="outline" className="px-2" disabled={busy} onClick={showList}>
                    <PanelLeftOpen size={16} className="hidden sm:block" />
                    Show list
                  </Button>
                )}
                {!finished && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Previous case"
                      disabled={
                        busy ||
                        (round
                          ? !round.skipped.length
                          : !selectedRow || items.indexOf(selectedRow) < 1)
                      }
                      onClick={() => navigateItem(-1)}
                    >
                      <ChevronLeft size={18} />
                    </Button>
                    {round && (
                      <span
                        aria-live="polite"
                        className="whitespace-nowrap text-sm font-semibold tabular-nums"
                      >
                        {reviewed + 1} of {reviewed + round.remaining.length}
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Next case"
                      disabled={
                        busy ||
                        (round
                          ? round.remaining.length === 1
                          : selectedRow === items.at(-1) && filters.page >= pages)
                      }
                      onClick={() => navigateItem(1)}
                    >
                      <ChevronRight size={18} />
                    </Button>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="relative min-w-0 flex-1 md:max-w-sm">
                  <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label="Search review queue"
                    disabled={busy}
                    placeholder="Search cases"
                    className="h-10 bg-card pl-10 text-foreground shadow-none placeholder:text-muted-foreground"
                    value={search}
                    onChange={(e) => changeParams({ q: e.target.value || null })}
                  />
                </div>

                <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant={filterCount ? 'default' : 'outline'}
                      disabled={busy}
                      className="min-h-10 px-2 sm:px-4"
                    >
                      <SlidersHorizontal size={16} aria-hidden="true" className="hidden sm:block" />
                      {filterCount ? `Filters (${filterCount})` : 'Filters'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    aria-label="Filter and sort all reviews"
                    className="max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-[min(30rem,calc(100vw-2rem))] overflow-auto border border-border bg-card"
                  >
                    <div className="grid grid-cols-2 items-end gap-4 [&>label]:min-w-0">
                      {worklist && (
                        <>
                          {(
                            [
                              ['content', 'Content type', query.data?.content_types],
                              ['issue', 'Issue', query.data?.issues],
                            ] as const
                          ).map(([key, label, choices]) => (
                            <label key={key} className="space-y-1 text-xs text-muted-foreground">
                              {label}
                              <select
                                className={selectClass}
                                aria-label={label}
                                disabled={busy}
                                value={params.get(key) ?? ''}
                                onChange={(e) =>
                                  changeParams({
                                    [key]: e.target.value || null,
                                    ...(key === 'content' ? { issue: null } : {}),
                                  })
                                }
                              >
                                <option value="">All</option>
                                {[...new Set([...(choices ?? []), params.get(key)])].map(
                                  (value) =>
                                    value && (
                                      <option key={value} value={value}>
                                        {value.replaceAll('_', ' ')}
                                      </option>
                                    ),
                                )}
                              </select>
                            </label>
                          ))}
                        </>
                      )}
                      <label
                        htmlFor="review-type-filter"
                        className="space-y-1 text-xs text-muted-foreground"
                      >
                        Review type
                        <select
                          id="review-type-filter"
                          aria-label="Review type"
                          disabled={busy}
                          value={queue ?? (family ? `family:${family}` : 'all')}
                          className={selectClass}
                          onChange={(e) => {
                            const value = e.target.value;
                            changeParams({
                              issue: null,
                              content: null,
                              queue: value.startsWith('family:') || value === 'all' ? null : value,
                              family: value.startsWith('family:') ? value.slice(7) : null,
                            });
                          }}
                        >
                          <option value="all">All types</option>
                          <option value="knowledge-editorial">Knowledge drafts</option>
                          <option value="website-enrichment">Website enrichment</option>
                          <option value="family:tags">Tags & glossary</option>
                          <option value="family:merge">Duplicates & merges</option>
                          <option value="family:enrichment">AI & enrichment</option>
                          {summary?.sources
                            .filter((source) => source.count > 0 || source.key === queue)
                            .map((source) => {
                              const count =
                                stageCountKey && !filters.search
                                  ? machine.data?.sourceHealth?.find(
                                      (health) => health.source_key === source.key,
                                    )?.[stageCountKey]
                                  : undefined;
                              return (
                                <option key={source.key} value={source.key}>
                                  {source.label}
                                  {typeof count === 'number' ? ` (${fmtCount(count)})` : ''}
                                </option>
                              );
                            })}
                        </select>
                      </label>
                      <label
                        htmlFor="review-status-filter"
                        className="space-y-1 text-xs text-muted-foreground"
                      >
                        Status
                        <select
                          id="review-status-filter"
                          aria-label="Review status"
                          value={filters.scope}
                          disabled={busy}
                          className={selectClass}
                          onChange={(event) => changeParams({ scope: event.target.value })}
                        >
                          {(['human', 'ready', 'research', 'blocked'] as const).map((scope) => (
                            <option key={scope} value={scope}>
                              {SCOPE_LABEL[scope]}
                            </option>
                          ))}
                          {!['human', 'ready', 'research', 'blocked'].includes(filters.scope) && (
                            <option value={filters.scope}>{SCOPE_LABEL[filters.scope]}</option>
                          )}
                        </select>
                      </label>
                      <label
                        htmlFor="review-sort"
                        className="space-y-1 text-xs text-muted-foreground"
                      >
                        Sort by
                        <select
                          id="review-sort"
                          aria-label="Sort reviews"
                          className={selectClass}
                          value={filters.sort}
                          disabled={busy}
                          onChange={(event) =>
                            changeParams({
                              sort: event.target.value === 'priority' ? null : event.target.value,
                            })
                          }
                        >
                          <option value="priority">Priority first</option>
                          <option value="age">Oldest first</option>
                        </select>
                      </label>
                      {worklist && groupControl}
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
                      <Button variant="ghost" disabled={busy} onClick={resetFilters}>
                        Reset all
                      </Button>
                      <Button onClick={() => setFiltersOpen(false)}>Show cases</Button>
                    </div>
                  </PopoverContent>
                </Popover>
                {roundKeys.length > 0 && (!selectedKey || selectedRow) && (
                  <Button
                    disabled={busy || query.isFetching || search !== debouncedSearch}
                    className="min-h-10 px-2 sm:px-4"
                    title="Review one case at a time. Skipped cases stay open."
                    onClick={() => startRound(roundKeys, pageKeys.slice(10))}
                  >
                    <Play size={14} className="hidden sm:block" />
                    Review {roundKeys.length}
                  </Button>
                )}
              </>
            )}
            {round ? (
              <span className="ml-auto text-sm text-muted-foreground">
                {!finished && (
                  <span className="hidden sm:inline">
                    {round.saved.length} saved · {round.skipped.length} skipped
                  </span>
                )}
              </span>
            ) : (
              <span className="ml-auto hidden shrink-0 text-sm tabular-nums text-muted-foreground md:inline">
                {!filterCount &&
                  !search &&
                  humanTotal != null &&
                  humanTotal !== query.data?.total && (
                    <span className="block">{fmtCount(humanTotal)} need review overall</span>
                  )}
                <span>
                  {fmtCount(query.data?.total)} {filterCount || search ? 'matches' : 'in this list'}
                </span>
              </span>
            )}
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => goToView(view !== 'places' && grouping === 'venue' ? 'places' : null)}
            >
              <ChevronLeft size={16} />
              Back to reviews
            </Button>
            <strong className="mr-auto truncate text-sm">
              {tools.find(([key]) => key === view)?.[1]}
            </strong>
          </>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {(lastActed || lastOutcome) && (
            <Button
              variant="outline"
              size="sm"
              onClick={lastOutcome ? () => void undoOutcome() : undo}
              disabled={busy || undoingOutcome}
            >
              Undo
            </Button>
          )}

          {!round && (
            <Popover open={toolsOpen} onOpenChange={setToolsOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="More review tools"
                  title="More review tools"
                  disabled={busy}
                >
                  <MoreHorizontal size={20} />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                aria-label="Review tools"
                className="w-60 border border-border bg-card p-2"
              >
                {tools.map(
                  ([key, label]) =>
                    key !== view && (
                      <Button
                        key={key}
                        variant="ghost"
                        className="min-h-10 w-full justify-start"
                        onClick={() => goToView(key)}
                      >
                        {label}
                      </Button>
                    ),
                )}
                <div className="mt-2 border-t border-border pt-2">
                  {(view === 'review' || view === 'automation') && (
                    <Button
                      variant="ghost"
                      className="min-h-10 w-full justify-start"
                      disabled={refreshing || busy}
                      onClick={() => {
                        setToolsOpen(false);
                        void (view === 'review' ? query : machine).refetch();
                      }}
                    >
                      {refreshing ? (
                        <TrackLoader size={16} label="Refreshing review queue" />
                      ) : (
                        <RefreshCw size={16} />
                      )}{' '}
                      Refresh review queue
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="hidden min-h-10 w-full justify-start md:flex"
                    onClick={() => {
                      setToolsOpen(false);
                      setHelp(true);
                    }}
                  >
                    <Keyboard size={16} /> Keyboard shortcuts
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
        {round && !finished && (
          <div
            className="absolute inset-x-0 bottom-0 h-0.5 bg-muted"
            role="progressbar"
            aria-label="Cases visited"
            aria-valuenow={reviewed}
            aria-valuemin={0}
            aria-valuemax={reviewed + round.remaining.length}
          >
            <div
              className="h-full bg-primary"
              style={{ width: `${(100 * reviewed) / (reviewed + round.remaining.length)}%` }}
            />
          </div>
        )}
      </header>
      {view === 'review' && !detailOpen && !round && (
        <div className="shrink-0 px-4 md:px-6">
          <ReviewSyncNotice />
          <ExactVenueAudienceAcceptance onApplied={() => void query.refetch()} />
          <JevReviewStatus
            alertOnly
            inspectionDisabled={busy}
            onInspectAutomation={() => changeParams({ view: 'automation' }, false)}
          />
        </div>
      )}
      {(visitedPlaces || view === 'places') && (
        <Activity mode={view === 'places' ? 'visible' : 'hidden'}>
          <>
            <div className="flex flex-wrap items-end gap-4 border-b border-border px-4 py-2 md:px-6">
              {groupControl}
            </div>
            <VenueBundleQueue />
          </>
        </Activity>
      )}
      {finished && round ? (
        <section
          className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-6 text-center"
          aria-live="polite"
        >
          <Check size={28} aria-hidden="true" />
          <h2 className="text-title font-semibold">Round complete</h2>
          <p className="text-sm tabular-nums">
            {round.saved.length} saved · {round.skipped.length} skipped
            {round.closed > 0 && ` · ${round.closed} no longer open`}
          </p>
          {round.skipped.length > 0 && (
            <p className="text-sm text-muted-foreground">Skipped cases stay in the queue.</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {nextKeys.length > 0 && (
              <Button
                disabled={busy}
                onClick={() => startRound(nextKeys, round.upcoming.slice(10))}
              >
                Review next {nextKeys.length}
              </Button>
            )}
            {round.skipped.length > 0 && (
              <Button
                variant={nextKeys.length ? 'outline' : 'default'}
                disabled={busy}
                onClick={() => startRound(round.skipped, round.upcoming)}
              >
                Review skipped
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={showList}>
              Back to queue
            </Button>
          </div>
        </section>
      ) : view === 'quality' ? (
        <QualityQueue />
      ) : view === 'automation' ? (
        <ReviewAutomationPanel
          summary={summary}
          onInspect={(scope, source) =>
            changeParams({
              view: null,
              scope,
              queue: source ?? null,
              content: null,
              issue: null,
              group: null,
              family: null,
              q: null,
            })
          }
        />
      ) : view === 'places' ? null : (
        <>
          {query.isError && !query.data ? (
            <div
              role="alert"
              className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
            >
              <h2 className="font-sans text-title font-bold">
                The review queue could not be loaded
              </h2>
              <p className="max-w-prose text-sm text-muted-foreground">{query.error.message}</p>
              <Button onClick={() => void query.refetch()}>Retry</Button>
            </div>
          ) : query.isLoading ? (
            <div className="p-4 md:p-6">
              <AdminTableSkeleton />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {query.isError && (
                <div
                  role="alert"
                  className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-4 py-2 text-sm md:px-6"
                >
                  <p>
                    {query.pageComplete
                      ? 'Could not refresh. Showing previously loaded cases.'
                      : 'Could not load the rest of this page.'}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                    Retry
                  </Button>
                </div>
              )}
              <div className="flex min-h-0 flex-1">
                {!detailOpen && !focus && (
                  <section
                    className="flex min-h-0 w-full flex-col md:w-1/3 md:min-w-72 md:max-w-96 md:bg-muted/20"
                    aria-label="Review worklist"
                  >
                    {(bulkSafe || pageSuggestions) && (
                      <details className="shrink-0 border-b border-border px-4 py-2">
                        <summary className="cursor-pointer text-xs font-medium">
                          Page actions
                        </summary>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Applies only to these {items.length} reviews on this page. Check each
                          review before applying one outcome to all.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {bulkSafe && (
                            <>
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  setCohort([...items]);
                                  setCohortAction('approve');
                                }}
                              >
                                Approve this page ({items.length})
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  setCohort([...items]);
                                  setCohortAction('reject');
                                }}
                              >
                                Reject this page ({items.length})
                              </Button>
                            </>
                          )}
                          {pageSuggestions && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => applyGroupSuggestions(items)}
                            >
                              Apply suggestions to this page ({items.length})
                            </Button>
                          )}
                        </div>
                      </details>
                    )}
                    {/* One scroller on mobile: the page root. md+ scrolls the column. */}
                    <div className="flex-1 md:min-h-0 md:overflow-y-auto">
                      {items.length === 0 ? (
                        <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
                          <Check className="size-7 text-muted-foreground" />
                          <h2 className="font-sans text-title font-bold">
                            {filters.scope === 'human' &&
                            !filters.search &&
                            !filters.queues &&
                            !filters.issue &&
                            !filters.content &&
                            query.data?.total === 0
                              ? 'Nothing needs you'
                              : 'No matching cases'}
                          </h2>
                          <p className="text-sm text-muted-foreground">
                            {filters.scope === 'human' &&
                            !filters.search &&
                            !filters.queues &&
                            !filters.issue &&
                            !filters.content
                              ? 'Machines are handling the rest. See Automation for what they did.'
                              : 'Clear the filters to see the remaining work.'}
                          </p>
                          {(filters.search ||
                            filters.queues ||
                            filters.issue ||
                            filters.content) && (
                            <Button
                              variant="outline"
                              onClick={() =>
                                changeParams({
                                  queue: null,
                                  content: null,
                                  issue: null,
                                  family: null,
                                  q: null,
                                })
                              }
                            >
                              Clear filters
                            </Button>
                          )}
                        </div>
                      ) : (
                        Array.from(cards.entries()).map(([key, rows], index, list) => {
                          const first = rows[0];
                          const current =
                            rows.find(
                              (row) =>
                                reviewKey(row) ===
                                (activeRow ? reviewKey(activeRow) : lastViewedKey),
                            ) ?? first;
                          const item = current;
                          const canBatch =
                            query.pageComplete &&
                            rows.length > 1 &&
                            rows.length <= 50 &&
                            rows.every(
                              (row) =>
                                isBulkSafe(row) && reviewGroupKey(row) === reviewGroupKey(first),
                            );
                          return (
                            <div key={key}>
                              {first.bucket && first.bucket !== list[index - 1]?.[1][0].bucket && (
                                <h2 className="sticky top-0 z-10 border-b border-border bg-muted px-4 py-2 text-xs font-semibold">
                                  {first.bucket}
                                </h2>
                              )}
                              <ReviewListRow
                                key={reviewKey(item)}
                                item={item}
                                detail={
                                  item.meta.review_type === 'city_link_conflict'
                                    ? cityReviewReason(item)
                                    : newsOf(item) && item.queue_type !== 'news-quality'
                                      ? reasonTitleFor(item)
                                      : undefined
                                }
                                active={
                                  activeRow
                                    ? reviewKey(activeRow) === reviewKey(item)
                                    : mobile && lastViewedKey === reviewKey(item)
                                }
                                disabled={busy}
                                onSelect={() => choose(item)}
                              />
                              {rows.length > 1 && (
                                <div className="space-y-1 border-b border-border bg-card p-2">
                                  <p className="px-2 text-xs text-muted-foreground">
                                    {rows.length} tasks for this record
                                  </p>
                                  {rows.map((row) => (
                                    <button
                                      key={reviewKey(row)}
                                      type="button"
                                      disabled={busy}
                                      aria-pressed={
                                        !!activeRow && reviewKey(row) === reviewKey(activeRow)
                                      }
                                      className="block min-h-10 w-full rounded-element px-2 text-left text-xs hover:bg-muted aria-pressed:bg-muted aria-pressed:font-semibold"
                                      onClick={() => choose(row)}
                                    >
                                      {row.source_label} · {row.subtitle || row.title}
                                    </button>
                                  ))}
                                  {canBatch &&
                                    (['approve', 'reject'] as const).map((action) => (
                                      <Button
                                        key={action}
                                        size="sm"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => {
                                          setCohort([...rows]);
                                          setCohortAction(action);
                                        }}
                                      >
                                        {action === 'approve' ? 'Approve' : 'Reject'} {rows.length}{' '}
                                        tasks
                                      </Button>
                                    ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                    <nav
                      aria-label="Review queue pages"
                      className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-t border-border px-4 text-sm"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Previous page"
                        disabled={busy || filters.page <= 1}
                        onClick={() =>
                          changeParams({ page: String(filters.page - 1), selected: null }, false)
                        }
                      >
                        <ChevronLeft size={16} />
                      </Button>
                      <span className="tabular-nums">
                        {firstVisible}–{lastVisible} of {fmtCount(total)}{' '}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Next page"
                        disabled={busy || filters.page >= pages}
                        onClick={() =>
                          changeParams({ page: String(filters.page + 1), selected: null }, false)
                        }
                      >
                        <ChevronRight size={16} />
                      </Button>
                    </nav>
                  </section>
                )}
                {/* Phones: this column is the one scroller, so the decision header and
                cohort bar scroll away with the evidence and only the action
                footer (sticky in each panel) stays pinned. md+ keeps the
                fixed header + scrolling body. */}
                {(!mobile || selected || round) && (
                  <div
                    ref={detailRef}
                    className={`flex min-h-0 min-w-0 flex-1 flex-col bg-card md:overflow-hidden ${focus ? 'mx-auto max-w-4xl' : 'md:border-l md:border-border'}`}
                  >
                    {selected ? (
                      <>
                        <ReviewDecisionHeader
                          item={selected}
                          busy={busy}
                          onBack={mobile && !round ? () => choose() : undefined}
                        />
                        <ReviewQualityStatus key={reviewKey(selected)} item={selected} />
                        {closedElsewhere && (
                          <div
                            role="alert"
                            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-sm md:px-6"
                          >
                            <p>{closedMessage} Your unsaved changes can no longer be saved here.</p>
                            <Button size="sm" onClick={() => leaveClosed(selected, closedMessage)}>
                              Next case
                            </Button>
                          </div>
                        )}
                        <ReviewOutcomeOption
                          key={`outcome:${reviewKey(selected)}`}
                          item={selected}
                          busy={busy || inlineEditing}
                          onDecision={decide}
                        />
                        <div className="flex-1 md:min-h-0">
                          {selected.queue_type === 'review-group' ? (
                            <ProposalGroupDetail
                              key={reviewKey(selected)}
                              item={selected}
                              busy={mutation.isPending || cohortBulk.isPending || undoingOutcome}
                              error={error}
                              onDecision={decide}
                              onSkip={skip}
                              onBack={round ? showList : () => choose()}
                              onEditingChange={setInlineEditing}
                            />
                          ) : selected.queue_type === 'review-case' ? (
                            <ReviewCaseDetail
                              key={reviewKey(selected)}
                              item={selected}
                              busy={busy}
                              decisionPending={
                                mutation.isPending || cohortBulk.isPending || undoingOutcome
                              }
                              onEditingChange={setInlineEditing}
                              error={error}
                              onDecision={decide}
                              onSkip={skip}
                              onSaved={() => {
                                setLastActed(null);
                                setLastOutcome(null);
                                if (round) advanceRound('saved');
                                else choose(nextAfter(selected));
                              }}
                              onBack={round ? showList : () => choose()}
                            />
                          ) : hasSpecialReview(selected) ? (
                            <ReviewTaskDetail
                              key={reviewKey(selected)}
                              item={selected}
                              busy={busy}
                              error={error}
                              onDecision={decide}
                              onSkip={skip}
                              onBack={round ? showList : () => choose()}
                              onEditingChange={setInlineEditing}
                              decisionPending={mutation.isPending || undoingOutcome}
                            />
                          ) : (
                            <div className="flex min-h-full flex-col md:h-full md:min-h-0">
                              {error && (
                                <p
                                  role="alert"
                                  className="shrink-0 px-4 py-2 text-sm text-destructive"
                                >
                                  {error}
                                </p>
                              )}
                              <div className="flex flex-1 flex-col md:min-h-0">
                                <TriageDetailPanel
                                  key={reviewKey(selected)}
                                  item={selected}
                                  answers={activeAnswers}
                                  onAnswersChange={(patch) =>
                                    setAnswersByKey((old) => ({
                                      ...old,
                                      [reviewKey(selected)]: {
                                        ...activeAnswers,
                                        ...patch,
                                      },
                                    }))
                                  }
                                  onAction={legacyAction}
                                  isActionLoading={busy}
                                  onEditingChange={setInlineEditing}
                                  hideHeader
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
                        <Inbox className="size-7 text-muted-foreground" />
                        <h2 className="font-sans text-title font-bold">
                          {bookmarked.isError || bookmarkMismatch
                            ? 'Could not load selected case'
                            : bookmarked.isLoading
                              ? 'Loading review'
                              : selectedKey
                                ? 'This case is no longer pending'
                                : 'Choose a case to review'}
                        </h2>
                        <p className="max-w-sm text-sm text-muted-foreground">
                          {bookmarked.isError || bookmarkMismatch
                            ? 'Retry loading the selected case to continue.'
                            : selectedKey
                              ? 'It may have been decided already, or it may require different permissions.'
                              : 'Why it needs you, the evidence and the decision appear here.'}
                        </p>
                        {(bookmarked.isError || bookmarkMismatch) && (
                          <Button onClick={() => void bookmarked.refetch()}>
                            Retry loading case
                          </Button>
                        )}
                        {round
                          ? !bookmarked.isLoading &&
                            !bookmarkMismatch && (
                              <Button
                                onClick={() =>
                                  advanceRound(bookmarked.isError ? 'skipped' : 'closed')
                                }
                              >
                                Continue
                              </Button>
                            )
                          : items[0] && (
                              <Button onClick={() => choose(items[0])}>Review first case</Button>
                            )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
      <AlertDialog
        open={cohortAction !== null}
        onOpenChange={(open) => !open && setCohortAction(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cohortAction === 'reject' ? 'Reject' : 'Approve'} {cohort.length} reviews on this
              page?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {cohortAction === 'reject'
                ? 'Each case is rejected through the same check as a single decision. Undo only reopens the most recent single decision, so this cannot be undone here.'
                : 'Each case is approved through the same check as a single decision. Outing and safety cases are never included.'}
            </AlertDialogDescription>
            <ul
              aria-label="Reviews included in this page action"
              className="mt-4 max-h-60 overflow-y-auto divide-y divide-border text-sm"
            >
              {cohort.map((item) => (
                <li className="py-2" key={reviewKey(item)}>
                  {item.title}
                  {typeof item.meta?.locale === 'string'
                    ? ` · ${item.meta.locale.toUpperCase()}`
                    : ''}
                </li>
              ))}
            </ul>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => cohortAction && runCohort(cohortAction)}
            >
              {cohortAction === 'reject' ? 'Reject' : 'Approve'} {cohort.length}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Review shortcuts</DialogTitle>
          </DialogHeader>
          <dl className="flex flex-col gap-4">
            {[
              ['J / K', 'Next / previous case'],
              ['A / R', 'Approve / reject with the same review checks'],
              ['E', 'Edit the record'],
              ['S', 'Skip without changing status'],
              ['U', 'Undo the last supported decision'],
              ['?', 'Show shortcuts'],
            ].map(([key, label]) => (
              <div key={key} className="flex justify-between gap-4 text-sm">
                <dt>{label}</dt>
                <dd className="shrink-0">
                  <kbd className="rounded-badge border border-border px-2 py-1">{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
