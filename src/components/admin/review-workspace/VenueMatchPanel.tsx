import { useEffect, useState } from 'react';
import { ExternalLink, MapPin, RefreshCw } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { useVenueMatchReview } from '@/hooks/useVenueMatchReview';
import { reviewHttpUrl } from './reviewEvidence';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { GovernanceLocationField } from '@/components/admin/triage/GovernanceFieldControls';
import { useReviewContext, useSaveReviewFields } from '@/hooks/useReviewContext';

function EventLocationRepair({
  item,
  city,
  country,
  onDone,
  onCancel,
  onEditingChange,
  busy,
}: {
  item: ReviewItem;
  city: string | null;
  country: string | null;
  onDone: () => void;
  onCancel: () => void;
  onEditingChange?: (editing: boolean) => void;
  busy: boolean;
}) {
  const query = useReviewContext(item);
  if (query.isError)
    return (
      <p role="alert">
        Could not load event location.{' '}
        <button className="underline" onClick={() => void query.refetch()}>
          Retry
        </button>
      </p>
    );
  if (!query.data?.record) return <p role="status">Loading event location…</p>;
  return (
    <EventLocationForm
      item={item}
      record={query.data.record}
      city={city}
      country={country}
      onDone={onDone}
      onCancel={onCancel}
      onEditingChange={onEditingChange}
      busy={busy}
    />
  );
}
function EventLocationForm({
  item,
  record,
  city,
  country,
  onDone,
  onCancel,
  onEditingChange,
  busy,
}: {
  item: ReviewItem;
  record: Record<string, unknown>;
  city: string | null;
  country: string | null;
  onDone: () => void;
  onCancel: () => void;
  onEditingChange?: (editing: boolean) => void;
  busy: boolean;
}) {
  const [stamp] = useState(() => String(record.updated_at ?? ''));
  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({
    address: record.address ?? '',
    country: country || record.country || '',
    city: city || record.city || '',
    country_id: record.country_id ?? null,
    city_id: record.city_id ?? null,
    postal_code: record.postal_code ?? '',
    timezone: record.timezone ?? '',
    latitude: record.latitude ?? '',
    longitude: record.longitude ?? '',
  }));
  const [resolving, setResolving] = useState(false);
  const save = useSaveReviewFields('events', item.entity_id, stamp, record);
  useEffect(() => {
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [onEditingChange]);
  const stale = stamp !== record.updated_at;
  return (
    <section
      aria-label="Correct event location"
      className="space-y-4 rounded-element border border-border p-4"
    >
      <h4 className="font-semibold">Correct event location</h4>
      <p className="text-sm">
        Address or map pin fills location fields automatically. Save here, then choose the venue.
      </p>
      <GovernanceLocationField value={draft} onChange={setDraft} onResolvingChange={setResolving} />
      {!draft.city_id && !resolving && (
        <p role="status" className="text-sm">
          Choose the matching city in the City field to link this location.
        </p>
      )}
      {stale && <p role="alert">Event changed. Cancel this draft and reload before saving.</p>}
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="flex gap-2">
        <Button variant="outline" onClick={onCancel} disabled={save.isPending}>
          Cancel
        </Button>
        <Button
          disabled={
            busy || resolving || save.isPending || stale || !draft.country_id || !draft.city_id
          }
          onClick={() =>
            void save
              .mutateAsync(draft)
              .then(onDone)
              .catch(() => {})
          }
        >
          {save.isPending ? 'Saving…' : 'Save location'}
        </Button>
      </div>
    </section>
  );
}

export interface VenueMatchSelection {
  venue_id: string;
  expected_updated_at: string;
}
export function VenueMatchPanel({
  item,
  busy,
  selection,
  onSelect,
  onConfirm,
  onReload,
  onEditingChange,
  decisionPending = busy,
  linkingBlocked = false,
}: {
  item: ReviewItem;
  busy: boolean;
  selection: VenueMatchSelection | null;
  onSelect: (selection: VenueMatchSelection | null) => void;
  onConfirm?: (selection: VenueMatchSelection) => void;
  onReload?: () => void;
  onEditingChange?: (editing: boolean) => void;
  decisionPending?: boolean;
  linkingBlocked?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const debouncedSearch = useDebounce(search, 300);
  const query = useVenueMatchReview(item.entity_id, debouncedSearch);
  const loadingMatches = query.isFetching || search !== debouncedSearch;
  const context = query.data;
  const selectionCurrent =
    !!selection &&
    !loadingMatches &&
    !query.isError &&
    !context?.event.venue_id &&
    selection.expected_updated_at === context?.event.updated_at &&
    !!context?.candidates.some((candidate) => candidate.id === selection.venue_id);
  useEffect(() => {
    if (selection && !selectionCurrent) onSelect(null);
  }, [onSelect, selection, selectionCurrent]);
  const publisher = context?.publisher_location;
  const publisherUrl = reviewHttpUrl(publisher?.source_url);
  const source = publisherUrl || reviewHttpUrl(context?.event.source_url);
  const location = [context?.city, context?.country].filter(Boolean).join(', ');
  const differs = (saved: string | null | undefined, captured: string | null | undefined) =>
    !!saved?.trim() &&
    !!captured?.trim() &&
    saved.trim().toLowerCase() !== captured.trim().toLowerCase();
  const locationDiffers =
    differs(context?.event.venue_name, publisher?.venue_name) ||
    differs(context?.event.address, publisher?.address);
  // Selection belongs to this exact live query. A search/reload immediately
  // clears it so a previous response cannot submit a stale hidden candidate.
  const clear = () => {
    onSelect(null);
  };
  return (
    <section aria-label="Venue comparison" className="mt-4 space-y-2 border-y border-border py-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Choose the matching venue</h3>
        <Button
          variant="ghost"
          size="sm"
          disabled={query.isFetching || busy}
          onClick={() => {
            clear();
            onReload?.();
            void query.refetch();
          }}
          aria-label="Reload venue candidates"
        >
          <RefreshCw size={14} className="mr-2" />
        </Button>
      </div>
      {context && (
        <div className="space-y-2 bg-muted/40 p-2 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Event source says</p>
          <p className="font-semibold">
            {publisher?.venue_name || context.event.venue_name || 'Venue name missing'}
          </p>
          <p>{publisher?.address || context.event.address || 'Address missing'}</p>
          {locationDiffers && (
            <details>
              <summary className="cursor-pointer text-xs">Saved location differs</summary>
              <p className="mt-2">
                {context.event.venue_name} · {context.event.address}
              </p>
            </details>
          )}
          <p className="flex items-center gap-2 text-muted-foreground">
            <MapPin size={14} />
            {location || 'Location missing'}
          </p>
          {source && (
            <a
              href={source}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 underline underline-offset-4"
            >
              {publisherUrl ? 'Open publisher listing' : 'Open event website'}
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      )}
      {(!onConfirm || searchOpen || context?.candidates.length === 0) && (
        <>
          <label htmlFor="venue-match-search" className="block text-sm font-medium">
            Search venues in this city
          </label>
          <Input
            id="venue-match-search"
            value={search}
            disabled={busy}
            placeholder="Venue name"
            onChange={(e) => {
              clear();
              setSearch(e.target.value);
            }}
          />
        </>
      )}
      {query.isFetching && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading current catalogue matches…
        </p>
      )}
      {query.isError ? (
        <div role="alert" className="text-sm text-destructive">
          Venue comparison could not be loaded. Reload before linking.
        </div>
      ) : context?.event.venue_id ? (
        <p className="text-sm">
          This event is already linked. Refresh the queue to see remaining work.
        </p>
      ) : context && !context.event.city_id ? (
        <p className="text-sm">
          Event location is missing. Fill it below to find venues in the correct city.
        </p>
      ) : context?.candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No open catalogue venue matches in this city. Try another spelling or check the publisher
          listing for a building name.
        </p>
      ) : (
        context && (
          <fieldset disabled={busy || loadingMatches || editing} className="divide-y divide-border">
            <legend className="pb-2 text-sm font-medium">
              {context.candidates.length} {context.candidates.length === 1 ? 'match' : 'matches'}
            </legend>
            {context.candidates.map((candidate) => {
              const website = reviewHttpUrl(candidate.website);
              return (
                <div key={candidate.id} className="py-2">
                  <div
                    aria-label={`Select ${candidate.name}`}
                    className="flex min-h-11 cursor-pointer items-start gap-2"
                  >
                    {!onConfirm && (
                      <input
                        type="radio"
                        aria-label={`Select ${candidate.name}`}
                        id={`venue-candidate-${candidate.id}`}
                        name="venue-match"
                        className="mt-1 size-4 accent-current"
                        checked={selectionCurrent && selection?.venue_id === candidate.id}
                        onChange={() => {
                          onSelect({
                            venue_id: candidate.id,
                            expected_updated_at: context.event.updated_at,
                          });
                        }}
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{candidate.name}</span>
                      <span className="mt-1 block break-words text-sm text-muted-foreground">
                        {candidate.address || 'Address not supplied'}
                      </span>
                      <span className="mt-2 block text-xs">
                        {candidate.name_exact
                          ? 'Exact name'
                          : candidate.street_address_overlap
                            ? 'Different name'
                            : 'Similar name'}{' '}
                        · {candidate.street_address_overlap && 'Street address overlaps · '}
                        {candidate.distance_m == null
                          ? 'Coordinates unavailable'
                          : `${Math.round(candidate.distance_m).toLocaleString()} m away`}
                      </span>
                    </span>
                    {onConfirm && (
                      <Button
                        size="sm"
                        disabled={
                          busy ||
                          linkingBlocked ||
                          loadingMatches ||
                          query.isError ||
                          !context.event.city_id ||
                          !context.event.country_id
                        }
                        aria-label={`Link ${candidate.name}`}
                        data-review-action={
                          selectionCurrent && selection?.venue_id === candidate.id
                            ? 'approve'
                            : undefined
                        }
                        onFocus={() =>
                          onSelect({
                            venue_id: candidate.id,
                            expected_updated_at: context.event.updated_at,
                          })
                        }
                        onClick={() =>
                          onConfirm({
                            venue_id: candidate.id,
                            expected_updated_at: context.event.updated_at,
                          })
                        }
                      >
                        Link venue
                      </Button>
                    )}
                  </div>
                  {candidate.street_address_overlap && !candidate.name_exact && (
                    <p className="ml-8 mt-2 text-xs text-muted-foreground">
                      Check whether the event names a room or another venue at this address.
                    </p>
                  )}
                  {website && (
                    <a
                      className="ml-8 mt-2 inline-flex min-h-9 max-w-full items-center gap-2 break-all text-sm underline underline-offset-4"
                      href={website}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {new URL(website).hostname}
                      <ExternalLink size={14} className="shrink-0" />
                    </a>
                  )}
                </div>
              );
            })}
          </fieldset>
        )
      )}
      {onConfirm && !searchOpen && !!context?.candidates.length && (
        <Button variant="ghost" size="sm" onClick={() => setSearchOpen(true)} disabled={busy}>
          Search another venue
        </Button>
      )}
      {context && !editing && (
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)} disabled={busy}>
          {context.event.city_id ? 'Correct event location' : 'Fill event location'}
        </Button>
      )}
      {editing && (
        <EventLocationRepair
          item={item}
          city={context?.city ?? null}
          country={context?.country ?? null}
          busy={decisionPending}
          onEditingChange={onEditingChange}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            clear();
            void query.refetch();
            onReload?.();
          }}
        />
      )}
      {onConfirm && (
        <p className="text-xs text-muted-foreground">
          Linking uses the existing venue and keeps the event. No new venue is created.
        </p>
      )}
    </section>
  );
}
