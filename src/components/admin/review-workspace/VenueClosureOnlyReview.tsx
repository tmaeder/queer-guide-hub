import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { isVenueClosureOnlyReview, closureDateValue, type Precision } from './venueClosureOnly';

type Context = {
  venue_id: string;
  name: string;
  address: string | null;
  postal_code: string | null;
  city: string;
  country: string;
  closure_status: string;
  updated_at: string;
  evidence: string;
  snapshot: string;
};
function ClosureForm({
  item,
  context,
  onCancel,
  onSaved,
}: {
  item: ReviewItem;
  context: Context;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [precision, setPrecision] = useState<Precision>('');
  const [date, setDate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const client = useQueryClient();
  const closedOn = closureDateValue(precision, date);
  const valid =
    /^https:\/\//.test(source.trim()) &&
    note.trim().length >= 20 &&
    (!precision || !!closedOn) &&
    confirmed;
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      const { data, error } = await untypedSupabase.rpc('save_review_venue_closure_only', {
        p_review_id: item.id,
        p_venue_id: context.venue_id,
        p_expected_evidence: context.evidence,
        p_expected_updated_at: context.updated_at,
        p_expected_snapshot: context.snapshot,
        p_source_url: source.trim(),
        p_source_note: note.trim(),
        p_closed_on: closedOn,
        p_closed_on_precision: precision || null,
        p_confirmed: confirmed,
      });
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No closure was returned. Reload before retrying.');
      return data;
    },
    onSuccess: () => {
      for (const key of [
        'review-context',
        'review-case',
        'admin-review-item',
        'admin-review-worklist',
        'admin-review-summary',
        'venue-closure-only-context',
      ])
        void client.invalidateQueries({ queryKey: [key] });
      onSaved();
    },
  });
  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold">
        {context.name} · {context.address || 'No street address'} · {context.postal_code}{' '}
        {context.city}, {context.country}
      </p>
      <p className="text-sm">
        Permanent closure hides this premises from public discovery. Historical records and original
        sources remain. This does not decide the geographic finding or create an organisation.
      </p>
      <label className="flex flex-col gap-2 text-sm" htmlFor={`${formId}-source`}>
        Authoritative closure source URL
        <Input
          id={`${formId}-source`}
          type="url"
          value={source}
          maxLength={2048}
          onChange={(e) => {
            setSource(e.target.value);
            setConfirmed(false);
          }}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm" htmlFor={`${formId}-note`}>
        Evidence of permanent closure at these exact premises
        <Textarea
          id={`${formId}-note`}
          value={note}
          maxLength={2000}
          onChange={(e) => {
            setNote(e.target.value);
            setConfirmed(false);
          }}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm" htmlFor={`${formId}-precision`}>
        Known closing date precision
        <select
          id={`${formId}-precision`}
          className="h-10 w-full border border-input bg-background px-4"
          value={precision}
          onChange={(e) => {
            setPrecision(e.target.value as Precision);
            setDate('');
            setConfirmed(false);
          }}
        >
          <option value="">Unknown</option>
          <option value="year">Year only</option>
          <option value="month">Month and year</option>
          <option value="day">Exact date</option>
        </select>
      </label>
      {precision && (
        <label className="flex flex-col gap-2 text-sm" htmlFor={`${formId}-date`}>
          Closing {precision === 'year' ? 'year' : precision === 'month' ? 'month' : 'date'}
          <Input
            id={`${formId}-date`}
            type={precision === 'year' ? 'text' : precision === 'month' ? 'month' : 'date'}
            inputMode={precision === 'year' ? 'numeric' : undefined}
            maxLength={precision === 'year' ? 4 : undefined}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setConfirmed(false);
            }}
          />
        </label>
      )}
      <label className="flex items-start gap-2 text-sm" htmlFor={`${formId}-confirm`}>
        <Checkbox
          id={`${formId}-confirm`}
          checked={confirmed}
          onCheckedChange={(value) => setConfirmed(value === true)}
        />
        I verified that this exact venue permanently closed, not merely moved, renamed, or
        temporarily closed.
      </label>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="destructive"
          disabled={!valid || save.isPending}
          onClick={() => save.mutate()}
        >
          Mark permanently closed only
        </Button>
        <Button variant="outline" disabled={save.isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

type CurrentClosureState = 'loading' | 'unavailable' | 'closed' | 'reviewable';

function currentClosureState(
  item: ReviewItem,
  record: Record<string, unknown> | null | undefined,
  recordLoading: boolean,
): CurrentClosureState {
  if (recordLoading) return 'loading';
  if (
    !item.entity_id ||
    !record ||
    record.id !== item.entity_id ||
    record.safety_gated !== false ||
    record.gated_location_private !== false ||
    record.category === 'cruising' ||
    record.duplicate_of_id !== null ||
    record.organization_id !== null ||
    record.review_status !== 'approved'
  )
    return 'unavailable';
  if (record.closure_status === 'permanently_closed') return 'closed';
  return record.closure_status === 'open' || record.closure_status === 'unknown'
    ? 'reviewable'
    : 'unavailable';
}

function recordedClosureDate(record: Record<string, unknown> | null | undefined): string {
  const date = record?.closed_on;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  switch (record?.closed_on_precision) {
    case 'year':
      return date.slice(0, 4);
    case 'month':
      return date.slice(0, 7);
    case 'day':
      return date;
    default:
      return '';
  }
}

type ClosureReviewProps = {
  item: ReviewItem;
  record: Record<string, unknown> | null | undefined;
  recordLoading: boolean;
  onEditingChange?: (editing: boolean) => void;
};

function ClosureReview({ item, record, recordLoading, onEditingChange }: ClosureReviewProps) {
  const [open, setOpen] = useState(false),
    [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const currentState = currentClosureState(item, record, recordLoading);
  const closureDate = recordedClosureDate(record);
  const query = useQuery({
    queryKey: ['venue-closure-only-context', user?.id, item.id],
    enabled: open && currentState === 'reviewable' && !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_review_venue_closure_only_context', { p_review_id: item.id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as Context | null;
    },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    onEditingChange?.(open || saved);
    return () => onEditingChange?.(false);
  }, [open, saved, onEditingChange]);
  return (
    <section aria-label="Permanent venue closure" className="space-y-4">
      {saved ? (
        <p role="status">
          Permanent closure saved. Geography remains a separate review; refresh before deciding it.
        </p>
      ) : currentState === 'loading' ? (
        <p role="status">Loading current venue status…</p>
      ) : currentState === 'closed' ? (
        <>
          <p role="status">
            Permanently closed
            {closureDate ? ` · ${closureDate}` : ' · Closing date unknown'}.
            {record?.seo_indexable === false ? ' SEO indexing disabled.' : ''}
            {' Geography remains a separate review.'}
          </p>
          {open && (
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          )}
        </>
      ) : currentState === 'unavailable' ? (
        <>
          <p className="text-sm text-muted-foreground">
            Current venue is unavailable for closure-only review.
          </p>
          {open && (
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          )}
        </>
      ) : !open ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Record verified permanent closure
        </Button>
      ) : query.isLoading || query.isFetching ? (
        <p role="status">Checking current venue eligibility…</p>
      ) : query.isError || !query.data ? (
        <>
          <p role="alert">
            This venue is unavailable for closure-only review. Linked organisations, protected
            records and current/future events require separate review.
          </p>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <ClosureForm
          key={`${item.id}:${query.data.snapshot}`}
          item={item}
          context={query.data}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            setSaved(true);
          }}
        />
      )}
    </section>
  );
}
export function VenueClosureOnlyReview(props: ClosureReviewProps) {
  if (!isVenueClosureOnlyReview(props.item)) return null;
  return <ClosureReview key={props.item.id} {...props} />;
}
