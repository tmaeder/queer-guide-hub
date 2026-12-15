import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useTourDeparture } from '@/hooks/useTours';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ErrorState } from '@/components/ui/EmptyState';
import { TOUR_AUDIENCES, TOUR_STATUSES, TOUR_TYPES, type TourDeparture } from '@/lib/tours';
import { toast } from '@/hooks/use-toast';

function TourEditor({ initial }: { initial: TourDeparture }) {
  const formId = useId();
  const [draft, setDraft] = useState(initial);
  const [destinationsText, setDestinationsText] = useState(initial.destinations.join(', '));
  const [countryCodesText, setCountryCodesText] = useState(initial.country_codes.join(', '));
  const queryClient = useQueryClient();
  const patch = (values: Partial<TourDeparture>) =>
    setDraft((current) => ({ ...current, ...values }));
  const save = useMutation({
    mutationFn: async () => {
      if (!draft.title.trim() || !draft.source_name.trim())
        throw new Error('Enter a title and operator.');
      const url = new URL(draft.source_url);
      if (url.protocol !== 'https:') throw new Error('Source URL must use HTTPS.');
      if (draft.ends_on && (!draft.starts_on || draft.ends_on < draft.starts_on))
        throw new Error('End date must follow start date.');
      if (draft.price_from != null && (!draft.currency || !/^[A-Z]{3}$/.test(draft.currency)))
        throw new Error('Enter a three-letter currency for the price.');
      const destinations = destinationsText
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      const country_codes = countryCodesText
        .split(',')
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean);
      if (
        !destinations.length ||
        !country_codes.length ||
        country_codes.some((code) => !/^[A-Z]{2}$/.test(code))
      )
        throw new Error('Enter destinations and two-letter country codes.');
      if (!draft.checked_at || Number.isNaN(Date.parse(draft.checked_at)))
        throw new Error('Enter the source check date.');
      const { id, event_slug: _eventSlug, ...values } = draft;
      const { error } = await untypedFrom('tour_departures').upsert(
        {
          ...values,
          destinations,
          country_codes,
          ...(id ? { id } : {}),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'event_id' },
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tour-departure', draft.event_id] });
      void queryClient.invalidateQueries({ queryKey: ['tour-list'] });
      toast({ title: 'Tour details saved' });
    },
    onError: (error: Error) => toast({ title: error.message, variant: 'destructive' }),
  });
  const textFields = [
    ['title', 'Trip title'],
    ['source_name', 'Operator / source'],
    ['source_url', 'Source / booking URL'],
    ['schedule_note', 'Schedule and price notes'],
  ] as const;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Full package dates can differ from cruise sailing dates. Publishing adds this event to Trips
        & Tours.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {textFields.map(([field, label]) => (
          <label key={field} htmlFor={`${formId}-${field}`} className="space-y-1 text-sm">
            <span>{label}</span>
            <Input
              id={`${formId}-${field}`}
              value={draft[field]}
              onChange={(event) => patch({ [field]: event.target.value })}
            />
          </label>
        ))}
        <label className="space-y-1 text-sm" htmlFor={`${formId}-destinations`}>
          <span>Destinations, separated by commas</span>
          <Input
            id={`${formId}-destinations`}
            value={destinationsText}
            onChange={(event) => setDestinationsText(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-sm" htmlFor={`${formId}-countries`}>
          <span>Country codes, separated by commas (for destination safety)</span>
          <Input
            id={`${formId}-countries`}
            value={countryCodesText}
            onChange={(event) => setCountryCodesText(event.target.value)}
            placeholder="PT, ES"
          />
        </label>
        {(
          [
            ['tour_type', 'Trip type', TOUR_TYPES],
            ['audience', 'Audience', TOUR_AUDIENCES],
            ['booking_status', 'Booking status', TOUR_STATUSES],
          ] as const
        ).map(([field, label, options]) => (
          <label key={field} htmlFor={`${formId}-${field}`} className="space-y-1 text-sm">
            <span>{label}</span>
            <select
              id={`${formId}-${field}`}
              className="min-h-11 w-full rounded-element border border-input bg-background px-4"
              value={draft[field]}
              onChange={(event) => patch({ [field]: event.target.value })}
            >
              {options.map((value) => (
                <option key={value} value={value}>
                  {value.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
        ))}
        {(['starts_on', 'ends_on'] as const).map((field) => (
          <label key={field} htmlFor={`${formId}-${field}`} className="space-y-1 text-sm">
            <span>{field === 'starts_on' ? 'Package start date' : 'Package end date'}</span>
            <Input
              id={`${formId}-${field}`}
              type="date"
              value={draft[field] ?? ''}
              onChange={(event) =>
                patch({ [field]: event.target.value || null, announced_month: null })
              }
            />
          </label>
        ))}
        <label className="space-y-1 text-sm" htmlFor={`${formId}-days`}>
          <span>Days</span>
          <Input
            id={`${formId}-days`}
            type="number"
            min={1}
            max={365}
            value={draft.duration_days ?? ''}
            onChange={(event) =>
              patch({ duration_days: event.target.value ? Number(event.target.value) : null })
            }
          />
        </label>
        <label className="space-y-1 text-sm" htmlFor={`${formId}-price`}>
          <span>Price per person, from</span>
          <Input
            id={`${formId}-price`}
            type="number"
            min={0}
            value={draft.price_from ?? ''}
            onChange={(event) =>
              patch({ price_from: event.target.value ? Number(event.target.value) : null })
            }
          />
        </label>
        <label className="space-y-1 text-sm" htmlFor={`${formId}-currency`}>
          <span>Currency</span>
          <Input
            id={`${formId}-currency`}
            maxLength={3}
            value={draft.currency ?? ''}
            onChange={(event) => patch({ currency: event.target.value.toUpperCase() || null })}
          />
        </label>
        <label className="space-y-1 text-sm" htmlFor={`${formId}-checked`}>
          <span>Source checked</span>
          <Input
            id={`${formId}-checked`}
            type="date"
            value={draft.checked_at.slice(0, 10)}
            onChange={(event) =>
              patch({ checked_at: event.target.value ? `${event.target.value}T00:00:00Z` : '' })
            }
            required
          />
        </label>
      </div>
      <label htmlFor={`${formId}-summary`} className="block space-y-1 text-sm">
        <span>Summary</span>
        <Textarea
          id={`${formId}-summary`}
          value={draft.summary}
          onChange={(event) => patch({ summary: event.target.value })}
        />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.published}
          onChange={(event) => patch({ published: event.target.checked })}
        />
        Published in Trips & Tours
      </label>
      <Button type="button" loading={save.isPending} onClick={() => save.mutate()}>
        Save tour details
      </Button>
    </div>
  );
}

export function TourDeparturePanel({ eventId }: { eventId: string }) {
  const tour = useTourDeparture(eventId);
  const event = useQuery({
    queryKey: ['admin-tour-event', eventId],
    queryFn: async () => {
      const { data, error } = await untypedFrom('events')
        .select('title,start_date,end_date,website,organizer_name')
        .eq('id', eventId)
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
  });
  if (tour.isError || event.isError)
    return (
      <ErrorState
        title="Tour details could not be loaded."
        onRetry={() => {
          void tour.refetch();
          void event.refetch();
        }}
      />
    );
  if (tour.isLoading || event.isLoading) return <p role="status">Loading tour details…</p>;
  const values: Record<string, unknown> = event.data ?? {};
  const initial: TourDeparture = tour.data ?? {
    id: '',
    event_id: eventId,
    event_slug: null,
    source_key: `admin:${eventId}`,
    alternate_urls: [],
    source_name: String(values.organizer_name ?? ''),
    source_url: String(values.website ?? ''),
    title: String(values.title ?? ''),
    summary: '',
    destinations: [],
    country_codes: [],
    tour_type: 'group_trip',
    audience: 'mixed',
    starts_on: String(values.start_date ?? '').slice(0, 10) || null,
    ends_on: String(values.end_date ?? '').slice(0, 10) || null,
    announced_month: null,
    duration_days: null,
    price_from: null,
    currency: null,
    booking_status: 'on_request',
    checked_at: new Date().toISOString(),
    schedule_note: '',
    published: false,
  };
  return <TourEditor key={initial.id || eventId} initial={initial} />;
}
