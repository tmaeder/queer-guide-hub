import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuth } from '@/hooks/useAuth';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { VenueCabaRegionOnlyReview } from './VenueCabaRegionOnlyReview';
import {
  isVenueCityLinkCorrectionReview,
  isCabaRegionReview,
  venueLocationOnlyPayload,
  venueAddressOnlyPayload,
  type LocationContext,
  type LocationDraft,
} from './venueLocationOnly';

function LocationForm({
  reviewId,
  context,
  onCancel,
  onSaved,
}: {
  reviewId?: string;
  context: LocationContext;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState<LocationDraft>({
    cityId: '',
    postal: '',
    address: context.address ?? '',
    source: '',
    note: '',
    confirmed: false,
  });
  const change = <K extends keyof LocationDraft>(key: K, value: LocationDraft[K]) =>
    setDraft((d) => ({
      ...d,
      [key]: value,
      confirmed: key === 'confirmed' ? Boolean(value) : false,
    }));
  const client = useQueryClient();
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      const { data, error } = reviewId
        ? await untypedSupabase.rpc(
            'save_review_venue_location_only',
            venueLocationOnlyPayload(reviewId, context, draft),
          )
        : await untypedSupabase.rpc(
            'save_venue_address_only',
            venueAddressOnlyPayload(context, draft),
          );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No location correction was returned. Reload before retrying.');
      return data;
    },
    onSuccess: () => {
      for (const key of [
        'review-context',
        'review-case-details',
        'admin-review-item',
        'admin-review',
        'admin-review-summary',
      ])
        void client.invalidateQueries({
          queryKey: [key],
          refetchType: key === 'admin-review' ? 'none' : 'active',
        });
      onSaved();
    },
  });
  const selected = context.candidates.find((c) => c.id === draft.cityId);
  const { user } = useAuth();
  const address = draft.address.trim();
  const postal = draft.postal.trim();
  const ready = !!reviewId && !!selected && !!address && !!postal;
  const locationKey = JSON.stringify([draft.cityId, address, postal]);
  const settled = useDebounce(locationKey, 300);
  const waiting = locationKey !== settled;
  const check = useQuery({
    queryKey: ['review-location-duplicate', user?.id, reviewId, context.updated_at, locationKey],
    enabled: ready && !waiting,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('check_review_location_duplicate', {
          p_review_id: reviewId,
          p_city_id: draft.cityId,
          p_address: address,
          p_postal_code: postal,
        })
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(1500)]));
      if (error || !data) throw new Error('Duplicate check unavailable');
      return data as { duplicate: boolean; slug?: string | null };
    },
  });
  const checking = ready && (waiting || check.isPending);
  const conflict = ready && !checking && check.data?.duplicate;
  const valid =
    !checking &&
    !conflict &&
    (!reviewId || (!!selected && !!context.evidence)) &&
    !!draft.postal.trim() &&
    !!draft.address.trim() &&
    /^https:\/\//.test(draft.source.trim()) &&
    draft.note.trim().length >= 20 &&
    draft.confirmed;
  return (
    <div className="space-y-4">
      <p className="text-sm">
        Current: {context.address || 'No street address'} ·{' '}
        {context.postal_code || 'No postal code'} {context.city} · {context.state},{' '}
        {context.country}
      </p>
      {reviewId && (
        <>
          <label htmlFor={`${formId}-city`} className="flex flex-col gap-2 text-sm">
            Verified existing city
            <select
              id={`${formId}-city`}
              aria-label="Verified existing city"
              className="h-10 w-full border border-input bg-background px-4"
              value={draft.cityId}
              onChange={(e) => change('cityId', e.target.value)}
            >
              <option value="">Choose the verified city</option>
              {context.candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.region_name} ({(c.distance_m / 1000).toFixed(1)} km from stored
                  point)
                </option>
              ))}
            </select>
          </label>
          {!context.candidates.length && (
            <p className="text-sm text-muted-foreground">
              No existing settlement within the safe coordinate limit. Use dedicated geographic
              review instead.
            </p>
          )}
        </>
      )}
      <label htmlFor={`${formId}-postal`} className="flex flex-col gap-2 text-sm">
        Verified postal code
        <Input
          id={`${formId}-postal`}
          value={draft.postal}
          onChange={(e) => change('postal', e.target.value)}
          maxLength={16}
        />
      </label>
      <label htmlFor={`${formId}-address`} className="flex flex-col gap-2 text-sm">
        Street address
        <Input
          id={`${formId}-address`}
          value={draft.address}
          disabled={!context.address_editable}
          onChange={(e) => change('address', e.target.value)}
        />
      </label>
      {checking && <p role="status">Checking for matching venues…</p>}
      {conflict && (
        <p role="alert" className="text-sm text-destructive">
          This location matches an existing venue. Review duplicates before saving.{' '}
          {check.data?.slug && (
            <a
              className="underline"
              href={`/venues/${encodeURIComponent(check.data.slug)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open matching venue
            </a>
          )}
        </p>
      )}
      {ready && !checking && check.isError && (
        <p role="status">Duplicate preview unavailable. Saving still checks for duplicates.</p>
      )}
      {!context.address_editable && (
        <p className="text-sm text-muted-foreground">
          Structured address parts exist; this action preserves them. Use the dedicated address
          editor for street changes.
        </p>
      )}
      <label htmlFor={`${formId}-source`} className="flex flex-col gap-2 text-sm">
        Verified source URL
        <Input
          id={`${formId}-source`}
          type="url"
          placeholder="https://…"
          value={draft.source}
          onChange={(e) => change('source', e.target.value)}
        />
      </label>
      <label htmlFor={`${formId}-note`} className="flex flex-col gap-2 text-sm">
        What the source verifies
        <Textarea
          id={`${formId}-note`}
          value={draft.note}
          onChange={(e) => change('note', e.target.value)}
          placeholder="Exact venue, address, city and postal code confirmed by the source."
          maxLength={2000}
        />
      </label>
      <label htmlFor={`${formId}-confirm`} className="flex items-start gap-2 text-sm">
        <Checkbox
          id={`${formId}-confirm`}
          checked={draft.confirmed}
          onCheckedChange={(v) => change('confirmed', v === true)}
        />
        I verified this exact venue's location and intend to change its location only, not create an
        organisation.
      </label>
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          Save location only
        </Button>
        <Button variant="outline" disabled={save.isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function LocationReview({
  item,
  onEditingChange,
}: {
  item: ReviewItem;
  onEditingChange?: (editing: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [
      'venue-location-only-context',
      user?.id,
      item.id,
      (item.meta.details as Record<string, unknown>).evidence,
    ],
    enabled: open && !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_review_venue_location_only_context', { p_review_id: item.id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as LocationContext | null;
    },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    if (!open) return;
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [open, onEditingChange]);
  return (
    <section aria-label="Location-only correction" className="space-y-2 text-sm">
      {open && (
        <p>
          Changes only the venue location. Save first, then decide this case. No organisation is
          created.
        </p>
      )}
      {saved ? (
        <p role="status" className="font-medium">
          Location saved. The finding will be re-evaluated by the normal review workflow; no
          organisation was created.
        </p>
      ) : !open ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Correct location only
        </Button>
      ) : query.isLoading ? (
        <p role="status">Loading the current review and existing cities…</p>
      ) : query.isError || !query.data ? (
        <>
          <p role="alert">
            Location-only correction is unavailable. The finding or record may have changed, or the
            venue may be linked, private, or require separate review.
          </p>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close correction
          </Button>
        </>
      ) : (
        <LocationForm
          key={`${item.id}:${query.data.updated_at}`}
          reviewId={item.id}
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

export function VenueLocationOnlyReview({
  item,
  onEditingChange,
}: {
  item: ReviewItem;
  onEditingChange?: (editing: boolean) => void;
}) {
  if (!isVenueCityLinkCorrectionReview(item)) return null;
  if (isCabaRegionReview(item))
    return <VenueCabaRegionOnlyReview item={item} onEditingChange={onEditingChange} />;
  return <LocationReview item={item} onEditingChange={onEditingChange} />;
}

export function VenueAddressOnlyEditor({
  venueId,
  onEditingChange,
}: {
  venueId: string;
  onEditingChange?: (editing: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['venue-address-only-context', user?.id, venueId],
    enabled: open && !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_venue_address_only_context', { p_venue_id: venueId })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as LocationContext | null;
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
    <section aria-label="Address-only correction" className="space-y-4 mt-4">
      {saved ? (
        <p role="status">
          Address saved without creating an organisation. Close and reopen this editor before making
          other changes.
        </p>
      ) : !open ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Correct address/postal code only
        </Button>
      ) : query.isLoading ? (
        <p role="status">Loading current address…</p>
      ) : query.isError || !query.data ? (
        <>
          <p role="alert">
            Address-only correction is unavailable. The city or identity may require separate
            review.
          </p>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close correction
          </Button>
        </>
      ) : (
        <LocationForm
          key={venueId + ':' + query.data.updated_at}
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
