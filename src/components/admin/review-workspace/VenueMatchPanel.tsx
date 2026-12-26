import { useEffect, useState } from 'react';
import { ExternalLink, MapPin, RefreshCw } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { useVenueMatchReview } from '@/hooks/useVenueMatchReview';
import { reviewHttpUrl } from './reviewEvidence';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { GovernanceLocationField } from '@/components/admin/triage/GovernanceFieldControls';
import { LANDMARK_KINDS } from '@/lib/landmarkKinds';
import { VENUE_CATEGORY_OPTIONS } from '@/lib/venueCategories';
import type { OutcomeDecision } from '@/hooks/useReviewOutcome';
import { NoFixedVenueOption } from './ReviewOutcomeOption';

type LocationKind = 'venue' | 'landmark' | 'outdoor';
export interface EventLocationDecision {
  kind: LocationKind;
  location_id?: string;
  fields: Record<string, unknown>;
  new_location?: { name: string; category?: string; landmark_kind?: string; website?: string };
}
export interface VenueMatchSelection {
  venue_id?: string;
  expected_updated_at: string;
  event_location?: EventLocationDecision;
}
const LOCATION_FIELDS = [
  'venue_name',
  'address',
  'city',
  'country',
  'city_id',
  'country_id',
  'postal_code',
  'timezone',
  'latitude',
  'longitude',
];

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
  onOutcome,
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
  onOutcome?: (outcome: OutcomeDecision) => void;
}) {
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<LocationKind | null>(null);
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [category, setCategory] = useState('event-venue');
  const [landmarkKind, setLandmarkKind] = useState('landmark');
  const [resolving, setResolving] = useState(false);
  const [draft, setDraft] = useState<{ stamp: string | null; fields: Record<string, unknown> }>({
    stamp: null,
    fields: {},
  });
  const dirty = Object.keys(draft.fields).length > 0 || kind !== null;
  const debouncedSearch = useDebounce(search, 300);
  const debouncedLocation = useDebounce(draft.fields, 400);
  const query = useVenueMatchReview(item.entity_id, debouncedSearch, debouncedLocation);
  const context = query.data;
  const event = context?.event;
  const loading =
    query.isFetching || search !== debouncedSearch || draft.fields !== debouncedLocation;
  const stale = !!event && draft.stamp !== null && draft.stamp !== event.updated_at;
  const blocked =
    decisionPending ||
    (busy && !dirty) ||
    linkingBlocked ||
    loading ||
    query.isError ||
    !!context?.location_error ||
    !event ||
    !!event.venue_id ||
    !!event.landmark_id ||
    event.location_kind === 'outdoor' ||
    !event.city_id ||
    !event.country_id ||
    resolving ||
    stale;
  const eventFields = (event ?? {}) as Record<string, unknown>;
  const location: Record<string, unknown> = {
    ...Object.fromEntries(LOCATION_FIELDS.map((field) => [field, eventFields[field] ?? ''])),
    city: context?.city ?? '',
    country: context?.country ?? '',
    ...draft.fields,
  };
  const publisher = context?.publisher_location;
  const source = reviewHttpUrl(publisher?.source_url) || reviewHttpUrl(event?.source_url);
  const selectedId = selection?.event_location?.location_id ?? selection?.venue_id;
  const selectionCurrent =
    !!selection &&
    !blocked &&
    selection.expected_updated_at === event?.updated_at &&
    !!context?.candidates.some(
      (candidate) =>
        candidate.id === selectedId &&
        (candidate.kind ?? 'venue') === (selection.event_location?.kind ?? 'venue'),
    );
  useEffect(() => {
    onEditingChange?.(dirty || resolving);
    return () => onEditingChange?.(false);
  }, [dirty, resolving, onEditingChange]);
  useEffect(() => {
    if (selection && !selectionCurrent) onSelect(null);
  }, [onSelect, selection, selectionCurrent]);
  function changeLocation(value: Record<string, unknown>) {
    onSelect(null);
    setDraft({
      stamp: draft.stamp ?? event?.updated_at ?? null,
      fields: Object.fromEntries(
        LOCATION_FIELDS.filter((field) => field in value).map((field) => [field, value[field]]),
      ),
    });
  }
  function choice(targetKind: LocationKind, id?: string): VenueMatchSelection {
    return {
      ...(targetKind === 'venue' && id ? { venue_id: id } : {}),
      expected_updated_at: draft.stamp ?? event!.updated_at,
      event_location: {
        kind: targetKind,
        ...(id ? { location_id: id } : {}),
        fields:
          targetKind === 'outdoor' ? { ...draft.fields, venue_name: name.trim() } : draft.fields,
        ...(!id && targetKind !== 'outdoor'
          ? {
              new_location: {
                name: name.trim(),
                website: website.trim(),
                ...(targetKind === 'venue' ? { category } : { landmark_kind: landmarkKind }),
              },
            }
          : {}),
      },
    };
  }
  function discard() {
    setDraft({ stamp: null, fields: {} });
    setKind(null);
    setEditing(false);
    setResolving(false);
    onSelect(null);
  }
  const validCoordinates =
    location.latitude !== '' &&
    location.longitude !== '' &&
    location.latitude != null &&
    location.longitude != null &&
    Number.isFinite(Number(location.latitude)) &&
    Number.isFinite(Number(location.longitude)) &&
    Math.abs(Number(location.latitude)) <= 90 &&
    Math.abs(Number(location.longitude)) <= 180 &&
    !(Number(location.latitude) === 0 && Number(location.longitude) === 0);
  return (
    <section
      aria-label="Location comparison"
      className="mt-4 space-y-4 border-y border-border py-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Choose event location</h3>
        <Button
          variant="ghost"
          size="sm"
          disabled={loading || decisionPending || dirty}
          onClick={() => {
            onSelect(null);
            onReload?.();
            void query.refetch();
          }}
          aria-label="Reload location candidates"
        >
          <RefreshCw size={14} />
        </Button>
      </div>
      {context && (
        <div className="space-y-2 bg-muted/40 p-2 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Event source says</p>
          <p className="font-semibold">
            {publisher?.venue_name || event?.venue_name || 'Meeting place missing'}
          </p>
          <p>{publisher?.address || event?.address || 'Address missing'}</p>
          {((publisher?.venue_name &&
            event?.venue_name &&
            publisher.venue_name !== event.venue_name) ||
            (publisher?.address && event?.address && publisher.address !== event.address)) && (
            <details>
              <summary className="cursor-pointer text-xs">Saved location differs</summary>
              <p className="mt-2">
                {event?.venue_name} · {event?.address}
              </p>
            </details>
          )}
          <p className="flex items-center gap-2 text-muted-foreground">
            <MapPin size={14} />
            {[context.city, context.country].filter(Boolean).join(', ') || 'Location missing'}
          </p>
          {source && (
            <a
              href={source}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center gap-2 underline underline-offset-4"
            >
              {publisher?.source_url ? 'Open publisher listing' : 'Open event website'}
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      )}
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          Location comparison could not be loaded. Reload before matching.
        </p>
      )}
      {stale && (
        <p role="alert" className="text-sm">
          Event changed. Discard this draft and review the current location.
        </p>
      )}
      {context?.location_error && (
        <p role="alert" className="text-sm text-destructive">
          {context.location_error}
        </p>
      )}
      {event && (event.venue_id || event.landmark_id || event.location_kind === 'outdoor') && (
        <p role="status">This event already has a reviewed location. Refresh the queue.</p>
      )}
      {kind === null && (
        <>
          {(!onConfirm || searchOpen || context?.candidates.length === 0) && (
            <div className="space-y-2">
              <label htmlFor="venue-match-search" className="block text-sm font-medium">
                Search venues and landmarks in this city
              </label>
              <Input
                id="venue-match-search"
                value={search}
                disabled={decisionPending}
                placeholder="Place name"
                onChange={(event) => {
                  onSelect(null);
                  setSearch(event.target.value);
                }}
              />
            </div>
          )}
          {loading && (
            <p role="status" className="text-sm text-muted-foreground">
              Finding current catalogue matches…
            </p>
          )}
          {context?.candidates.length === 0 && !loading && (
            <p className="text-sm text-muted-foreground">
              No matching venue or landmark. Search another name, add the missing place, or use an
              outdoor meeting point.
            </p>
          )}
          {!!context?.candidates.length && (
            <fieldset disabled={blocked} className="divide-y divide-border">
              <legend className="pb-2 text-sm font-medium">
                {context.candidates.length} {context.candidates.length === 1 ? 'match' : 'matches'}
              </legend>
              {context.candidates.map((candidate) => {
                const candidateKind = candidate.kind ?? 'venue';
                const url = reviewHttpUrl(candidate.website);
                const selected = selectionCurrent && selectedId === candidate.id;
                return (
                  <div key={candidateKind + ':' + candidate.id} className="space-y-2 py-2">
                    <div className="flex min-h-11 items-start gap-2">
                      {!onConfirm && (
                        <input
                          type="radio"
                          aria-label={'Select ' + candidate.name}
                          name="venue-match"
                          className="mt-1 size-4 accent-current"
                          checked={selected}
                          onChange={() => onSelect(choice(candidateKind, candidate.id))}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{candidate.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {candidate.draft
                            ? 'Draft landmark'
                            : candidateKind === 'landmark'
                              ? 'Landmark'
                              : 'Venue'}
                        </p>
                        <p className="mt-1 break-words text-sm text-muted-foreground">
                          {candidate.address || 'Address not supplied'}
                        </p>
                        <p className="mt-2 text-xs">
                          {candidate.name_exact ? 'Exact name' : 'Different name'} ·{' '}
                          {candidate.street_address_overlap && 'Street address overlaps · '}
                          {candidate.distance_m == null
                            ? 'Coordinates unavailable'
                            : Math.round(candidate.distance_m).toLocaleString() + ' m away'}
                        </p>
                      </div>
                      {onConfirm && (
                        <Button
                          size="sm"
                          aria-label={'Link ' + candidate.name}
                          disabled={blocked}
                          data-review-action={selected ? 'approve' : undefined}
                          onFocus={() => onSelect(choice(candidateKind, candidate.id))}
                          onClick={() => onConfirm(choice(candidateKind, candidate.id))}
                        >
                          {Object.keys(draft.fields).length ? 'Save & approve' : 'Use & approve'}
                        </Button>
                      )}
                    </div>
                    {candidate.street_address_overlap && !candidate.name_exact && (
                      <p className="ml-8 text-xs text-muted-foreground">
                        Check whether the event names a room or another place at this address.
                      </p>
                    )}
                    {url && (
                      <a
                        className="ml-8 inline-flex min-h-9 max-w-full items-center gap-2 break-all text-sm underline"
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {new URL(url).hostname}
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                );
              })}
            </fieldset>
          )}
          <div className="flex flex-wrap gap-2">
            {!searchOpen && !!context?.candidates.length && (
              <Button
                variant="ghost"
                size="sm"
                disabled={decisionPending}
                onClick={() => setSearchOpen(true)}
              >
                Search another place
              </Button>
            )}
            {onConfirm && event && (
              <Button
                variant="outline"
                size="sm"
                disabled={decisionPending || query.isError || stale}
                onClick={() => {
                  onSelect(null);
                  setKind('venue');
                  setName(publisher?.venue_name || event.venue_name || '');
                  setDraft((current) => ({ ...current, stamp: current.stamp ?? event.updated_at }));
                }}
              >
                Add missing location
              </Button>
            )}
            {event && !editing && (
              <Button
                variant="ghost"
                size="sm"
                disabled={decisionPending}
                onClick={() => setEditing(true)}
              >
                {event.city_id ? 'Correct event location' : 'Fill event location'}
              </Button>
            )}
          </div>
          {onOutcome && event && !event.venue_id && !event.landmark_id && (
            <NoFixedVenueOption
              busy={decisionPending || busy || loading || linkingBlocked || dirty || stale}
              onSave={(kind) =>
                onOutcome({
                  outcome: 'no_fixed_venue',
                  kind,
                  targets: [{ id: item.entity_id!, updated_at: event.updated_at }],
                })
              }
            />
          )}
        </>
      )}
      {kind !== null && (
        <section aria-label="Add event location" className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="event-location-kind" className="block text-sm font-medium">
              Location type
            </label>
            <select
              id="event-location-kind"
              value={kind}
              disabled={decisionPending}
              onChange={(event) => setKind(event.target.value as LocationKind)}
              className="min-h-11 w-full rounded-element border border-input bg-background px-4"
            >
              <option value="venue">Venue</option>
              <option value="landmark">Landmark, park or public square</option>
              <option value="outdoor">Outdoor meeting point</option>
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="event-location-name" className="block text-sm font-medium">
              {kind === 'outdoor' ? 'Meeting point name' : 'Place name'}
            </label>
            <Input
              id="event-location-name"
              value={name}
              disabled={decisionPending}
              onChange={(event) => setName(event.target.value)}
              maxLength={255}
            />
          </div>
          {kind !== 'outdoor' && (
            <>
              <div className="space-y-2">
                <label htmlFor="event-location-category" className="block text-sm font-medium">
                  {kind === 'venue' ? 'Venue category' : 'Landmark kind'}
                </label>
                <select
                  id="event-location-category"
                  disabled={decisionPending}
                  value={kind === 'venue' ? category : landmarkKind}
                  onChange={(event) =>
                    kind === 'venue'
                      ? setCategory(event.target.value)
                      : setLandmarkKind(event.target.value)
                  }
                  className="min-h-11 w-full rounded-element border border-input bg-background px-4"
                >
                  {kind === 'venue'
                    ? VENUE_CATEGORY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))
                    : LANDMARK_KINDS.map((value) => (
                        <option key={value} value={value}>
                          {value.charAt(0).toUpperCase() + value.slice(1)}
                        </option>
                      ))}
                </select>
              </div>
              <div className="space-y-2">
                <label htmlFor="event-location-website" className="block text-sm font-medium">
                  Place website (optional)
                </label>
                <Input
                  id="event-location-website"
                  type="url"
                  value={website}
                  disabled={decisionPending}
                  onChange={(event) => setWebsite(event.target.value)}
                />
              </div>
            </>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={decisionPending || !name.trim()}
            onClick={() => {
              onSelect(null);
              setSearch(name.trim());
              setSearchOpen(true);
              setKind(null);
            }}
          >
            Search this name instead
          </Button>
        </section>
      )}
      {(editing || kind !== null || context?.location_error || (event && !event.city_id)) && (
        <details
          aria-label="Event address and map"
          open={
            editing ||
            kind === 'outdoor' ||
            !!context?.location_error ||
            !validCoordinates ||
            !event?.city_id
          }
          className="space-y-2 rounded-element border border-border p-4"
        >
          <summary className="cursor-pointer font-semibold">Address and map</summary>
          <p className="text-sm text-muted-foreground">
            Address or map point fills location fields automatically. Changes are saved with
            approval.
          </p>
          <fieldset disabled={decisionPending}>
            <GovernanceLocationField
              value={location}
              onChange={changeLocation}
              onResolvingChange={setResolving}
            />
          </fieldset>
        </details>
      )}
      {kind !== null && (
        <>
          {(!validCoordinates || !event?.city_id || !event?.country_id) && (
            <p role="status" className="text-sm">
              Choose a city, country and precise map point before approving.
            </p>
          )}
          {kind === 'venue' && !String(location.address ?? '').trim() && (
            <p role="status" className="text-sm">
              Add the venue street address.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {kind === 'outdoor'
              ? 'Uses this meeting point for the event.'
              : 'Creates a draft ' + kind + ' and links this event.'}
          </p>
          <Button
            disabled={
              blocked ||
              !name.trim() ||
              !validCoordinates ||
              (kind === 'venue' && !String(location.address ?? '').trim()) ||
              (kind !== 'outdoor' && !!website.trim() && !reviewHttpUrl(website))
            }
            data-review-action="approve"
            onClick={() => onConfirm?.(choice(kind))}
          >
            {decisionPending
              ? 'Saving…'
              : kind === 'outdoor'
                ? 'Use meeting point & approve'
                : 'Create ' + kind + ' & approve'}
          </Button>
        </>
      )}
      {(dirty || editing) && (
        <Button variant="ghost" size="sm" disabled={decisionPending} onClick={discard}>
          Discard changes
        </Button>
      )}
    </section>
  );
}
