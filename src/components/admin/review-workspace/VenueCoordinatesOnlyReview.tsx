import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { useAuth } from '@/hooks/useAuth';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { isVenueLocationOnlyReview } from './venueLocationOnly';

interface CoordinateContext {
  venue_id: string;
  name: string;
  city: string;
  state: string;
  country: string;
  address: string;
  latitude: number;
  longitude: number;
  updated_at: string;
  fingerprint: string;
  evidence: string;
}

function validPoint(lat: string, lon: string) {
  const a = Number(lat);
  const b = Number(lon);
  const decimal = /^-?\d+(\.\d{1,8})?$/;
  return (
    decimal.test(lat) &&
    decimal.test(lon) &&
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.abs(a) <= 90 &&
    Math.abs(b) <= 180 &&
    (a !== 0 || b !== 0)
  );
}

function CoordinateForm({
  item,
  context,
  onSaved,
  onCancel,
}: {
  item: ReviewItem;
  context: CoordinateContext;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState({
    latitude: '',
    longitude: '',
    coordinateSource: '',
    identitySource: '',
    note: '',
    confirmed: false,
  });
  const change = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) =>
    setDraft((d) => ({
      ...d,
      [key]: value,
      confirmed: key === 'confirmed' ? Boolean(value) : false,
    }));
  const client = useQueryClient();
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      const { data, error } = await untypedSupabase.rpc('save_review_venue_coordinates', {
        p_review_id: item.id,
        p_venue_id: context.venue_id,
        p_expected_fingerprint: context.fingerprint,
        p_expected_evidence: context.evidence,
        p_expected_updated_at: context.updated_at,
        p_latitude: Number(draft.latitude),
        p_longitude: Number(draft.longitude),
        p_coordinate_source_url: draft.coordinateSource.trim(),
        p_identity_source_url: draft.identitySource.trim(),
        p_source_note: draft.note.trim(),
        p_confirmed: draft.confirmed,
      });
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No correction returned. Reload before continuing.');
      return data;
    },
    onSuccess: () => {
      for (const key of [
        'review-context',
        'review-case',
        'admin-review-item',
        'admin-review-worklist',
        'admin-review-summary',
        'venue-coordinate-review-context',
      ]) {
        void client.invalidateQueries({ queryKey: [key] });
      }
      onSaved();
    },
  });
  const valid =
    validPoint(draft.latitude, draft.longitude) &&
    /^https:\/\//.test(draft.coordinateSource.trim()) &&
    /^https:\/\//.test(draft.identitySource.trim()) &&
    draft.coordinateSource.trim().replace(/\/$/, '') !==
      draft.identitySource.trim().replace(/\/$/, '') &&
    draft.note.trim().length >= 40 &&
    draft.confirmed;

  return (
    <div className="space-y-4">
      <p className="text-sm">
        {context.name} · {context.address} · {context.city}, {context.state}, {context.country}
      </p>
      <p className="text-sm">
        Current point: {context.latitude}, {context.longitude}. Do not use the city midpoint.
      </p>
      {(
        [
          ['latitude', 'New latitude'],
          ['longitude', 'New longitude'],
          ['coordinateSource', 'Official coordinate source URL'],
          ['identitySource', 'Official hotel identity/address source URL'],
        ] as const
      ).map(([key, label]) => (
        <label key={key} htmlFor={`${formId}-${key}`} className="block space-y-1 text-sm">
          {label}
          <Input
            id={`${formId}-${key}`}
            value={draft[key]}
            inputMode={key === 'latitude' || key === 'longitude' ? 'decimal' : 'url'}
            onChange={(e) => change(key, e.target.value)}
            disabled={save.isPending}
          />
        </label>
      ))}
      <label htmlFor={`${formId}-note`} className="block space-y-1 text-sm">
        Evidence: exact public hotel name, address, country and published point
        <Textarea
          id={`${formId}-note`}
          value={draft.note}
          onChange={(e) => change('note', e.target.value)}
          disabled={save.isPending}
          maxLength={2000}
        />
      </label>
      <label htmlFor={`${formId}-confirm`} className="flex items-start gap-2 text-sm">
        <Checkbox
          id={`${formId}-confirm`}
          checked={draft.confirmed}
          onCheckedChange={(value) => change('confirmed', value === true)}
          disabled={save.isPending}
        />
        I checked both official sources and confirmed this exact public hotel and point in its
        existing city and country; no private location or guessed coordinates.
      </label>
      {save.isError && <p role="alert">{save.error.message}</p>}
      <div className="flex gap-2">
        <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          Save coordinates only
        </Button>
        <Button variant="outline" disabled={save.isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CoordinateReview({
  item,
  onEditingChange,
}: {
  item: ReviewItem;
  onEditingChange?: (editing: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [
      'venue-coordinate-review-context',
      user?.id,
      item.id,
      (item.meta.details as Record<string, unknown>).evidence,
    ],
    enabled: open && !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_review_venue_coordinates_context', { p_review_id: item.id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as CoordinateContext | null;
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
    <section aria-label="Coordinate-only correction" className="space-y-2 text-sm">
      {saved ? (
        <p role="status">
          Coordinates saved. Normal reconciliation will re-evaluate the finding. No other venue
          fields or review decision were changed.
        </p>
      ) : !open ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Correct hotel coordinates only
        </Button>
      ) : query.isFetching ? (
        <p role="status">Loading the current venue and review evidence…</p>
      ) : query.isError || !query.data ? (
        <>
          <p role="alert">
            This coordinate-only operation is unavailable for linked, sensitive, non-hotel or
            changed records. No correction was made.
          </p>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close correction
          </Button>
        </>
      ) : (
        <CoordinateForm
          key={`${item.id}:${query.data.fingerprint}`}
          item={item}
          context={query.data}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setSaved(true);
            setOpen(false);
          }}
        />
      )}
    </section>
  );
}

export function VenueCoordinatesOnlyReview(props: {
  item: ReviewItem;
  onEditingChange?: (editing: boolean) => void;
}) {
  if (!isVenueLocationOnlyReview(props.item)) return null;
  return <CoordinateReview {...props} />;
}
