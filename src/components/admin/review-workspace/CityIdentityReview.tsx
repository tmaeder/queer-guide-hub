import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { GovernanceLocationField } from '@/components/admin/triage/GovernanceFieldControls';
import {
  useCityIdentityDecision,
  useCityIdentityRelated,
  type CityIdentityDecision,
} from '@/hooks/useReviewCase';
import { useReviewLookup, type ReviewItem } from '@/hooks/useAdminReview';
import { useReviewContext } from '@/hooks/useReviewContext';

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const draftFor = (city: Record<string, unknown>) =>
  ({
    name: text(city.name),
    region_name: text(city.region_name),
    wikidata_qid: text(city.wikidata_qid),
    address: [text(city.name), text(city.country)].filter(Boolean).join(', '),
    country: text(city.country),
    city: text(city.name),
    postal_code: '',
    timezone: text(city.timezone),
    latitude: city.latitude ?? '',
    longitude: city.longitude ?? '',
    official_website: text(city.official_website),
  }) as Record<string, unknown>;

export function CityIdentityReview({
  item,
  city,
  fingerprint,
  busy,
  onSaved,
  onEditingChange,
}: {
  item: ReviewItem;
  city: Record<string, unknown>;
  fingerprint: string;
  busy: boolean;
  onSaved: (closed: boolean) => void;
  onEditingChange?: (editing: boolean) => void;
}) {
  const geography = object(city.geography),
    checks = object(geography.checks),
    classification = object(city.classification);
  const verified =
    geography.status === 'verified' &&
    checks.identity_verified === true &&
    checks.coordinates_verified === true &&
    checks.country_match === true &&
    classification.status === 'settlement';
  const description = text(city.description).trim();
  const firstSentence = description.match(/^.*?[.!?](?:\s|$)/)?.[0].trim() ?? description;
  const canKeepReference =
    city.seo_indexable === false &&
    checks.country_match === true &&
    (city.shell_status === 'placeholder' || text(city.slug).startsWith('tmp-'));
  const [outcome, setOutcome] = useState<CityIdentityDecision['outcome'] | ''>(
    verified ? 'confirm' : '',
  );
  const [draft, setDraft] = useState(() => draftFor(city));
  const [baseline, setBaseline] = useState(() => ({
    fingerprint,
    updatedAt: text(city.updated_at),
    draft: draftFor(city),
  }));
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [targetId, setTargetId] = useState('');
  const [confirmedEvidence, setConfirmedEvidence] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [resolving, setResolving] = useState(false);
  const mutation = useCityIdentityDecision();
  const lookup = useReviewLookup('cities', search, outcome === 'merge');
  const target = useReviewContext(
    { ...item, entity_table: 'cities', entity_id: targetId, queue_type: 'general-review' },
    null,
    !!targetId,
  );
  const confirmationEvidence = JSON.stringify([
    fingerprint,
    city.updated_at,
    outcome,
    draft,
    targetId,
    target.data?.record?.updated_at,
  ]);
  const confirmed = confirmedEvidence === confirmationEvidence;
  const counts = object(city.relationship_counts);
  const related = useCityIdentityRelated(text(city.id) || item.entity_id || '', counts);
  const linkedCount = Object.values(counts).reduce<number>(
    (sum, value) => sum + (typeof value === 'number' ? value : 0),
    0,
  );
  const countsKnown =
    Object.keys(counts).length > 0 &&
    Object.values(counts).every((value) => typeof value === 'number' && value >= 0);
  const stale =
    baseline.fingerprint !== fingerprint || baseline.updatedAt !== text(city.updated_at);
  const dirty =
    (outcome === 'correct' && JSON.stringify(draft) !== JSON.stringify(baseline.draft)) ||
    !!notes.trim();
  const needsConfirmation =
    outcome === 'merge' ||
    outcome === 'archive' ||
    outcome === 'reference' ||
    item.risk === 'safety' ||
    Boolean(item.risk_flags?.requires_confirm || item.risk_flags?.confirm_may_be_required);
  useEffect(() => {
    onEditingChange?.(dirty || mutation.isPending);
    return () => onEditingChange?.(false);
  }, [dirty, mutation.isPending, onEditingChange]);
  function reset() {
    setOutcome(verified ? 'confirm' : '');
    setDraft(draftFor(city));
    setBaseline({ fingerprint, updatedAt: text(city.updated_at), draft: draftFor(city) });
    setNotes('');
    setConfirmedEvidence(null);
    setMessage('');
  }
  const labels = {
    confirm: 'Confirm place',
    correct: 'Save corrections & recheck',
    merge: 'Move records & merge',
    archive: 'Archive unused placeholder',
    reference: 'Keep hidden reference',
  };
  const disabled =
    busy ||
    mutation.isPending ||
    (outcome === 'correct' && resolving) ||
    stale ||
    !baseline.updatedAt ||
    !outcome ||
    (needsConfirmation && !confirmed) ||
    (outcome === 'confirm' && !verified) ||
    (outcome === 'merge' &&
      (!target.data?.record || target.isFetching || target.isError || targetId === city.id)) ||
    (outcome === 'archive' && (!countsKnown || linkedCount > 0)) ||
    (outcome === 'reference' && !canKeepReference) ||
    (outcome === 'correct' && !text(draft.name).trim());
  async function save() {
    if (disabled || !outcome) return;
    setMessage('');
    try {
      const result = await mutation.mutateAsync({
        caseId: String(
          (item.meta.review_case && (item.meta.review_case as { id: string }).id) || item.id,
        ),
        fingerprint: baseline.fingerprint,
        updatedAt: baseline.updatedAt,
        outcome,
        notes,
        confirm: confirmed,
        fields:
          outcome === 'correct'
            ? {
                name: draft.name,
                country: draft.country_code ?? draft.country,
                region_name: draft.region_name,
                latitude: draft.latitude,
                longitude: draft.longitude,
                wikidata_qid: draft.wikidata_qid,
                official_website: draft.official_website,
                timezone: draft.timezone,
              }
            : undefined,
        targetId: outcome === 'merge' ? targetId : undefined,
        targetUpdatedAt: outcome === 'merge' ? text(target.data?.record?.updated_at) : undefined,
      });
      setMessage(result.message);
      if (result.updated_at)
        setBaseline({ fingerprint, updatedAt: result.updated_at, draft: { ...draft } });
      setNotes('');
      onSaved(result.closed);
    } catch {
      /* Mutation error stays alongside the action. */
    }
  }
  return (
    <section
      aria-label="Decide place identity"
      className="space-y-4 rounded-container border border-border p-4"
    >
      <div>
        <p className="text-sm">
          {verified
            ? 'Settlement identity verified. Confirm to make this place available in the guide.'
            : `${text(city.name)} is stored as a city in ${text(city.country) || 'an unknown country'}, but its settlement identity is unverified. It stays hidden until verified.`}
        </p>
      </div>
      {description && (
        <div className="space-y-2 text-sm">
          <p>{firstSentence}</p>
          {description.length > firstSentence.length && (
            <details>
              <summary className="cursor-pointer text-muted-foreground">Full description</summary>
              <p className="mt-2 whitespace-pre-wrap">
                {description.slice(firstSentence.length).trim()}
              </p>
            </details>
          )}
        </div>
      )}
      {linkedCount > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            View {linkedCount} linked records
          </summary>
          <section aria-label="Linked content">
            {related.isFetching && <p role="status">Loading linked content…</p>}
            {related.error && (
              <p role="alert">
                Could not load linked content.{' '}
                <button className="underline" onClick={() => void related.refetch()}>
                  Retry
                </button>
              </p>
            )}
            <ul className="mt-2 divide-y divide-border">
              {related.data?.map((record) => (
                <li key={`${record.kind}:${record.id}`} className="py-2 text-sm">
                  <p className="font-medium">
                    {String(record.name ?? record.title ?? 'Unnamed record')}
                  </p>
                  <p className="text-muted-foreground">
                    {[record.kind, record.address, record.venue_name].filter(Boolean).join(' · ')}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              All linked records are preserved. Only accessible records appear here.
            </p>
          </section>
        </details>
      )}
      <label className="block space-y-2 text-sm font-medium">
        What should happen to this record?
        <select
          aria-label="Place identity outcome"
          value={outcome}
          onChange={(event) => {
            setOutcome(event.target.value as typeof outcome);
            setConfirmedEvidence(null);
            setMessage('');
          }}
          className="min-h-11 w-full rounded-element border border-input bg-background px-4"
          disabled={busy || mutation.isPending}
        >
          <option value="">Choose what this record represents</option>
          <option value="confirm" disabled={!verified}>
            This is a verified city, town or village
          </option>
          <option value="correct">It is a settlement — correct its details</option>
          <option value="reference">Not a city — keep as hidden reference</option>
          <option value="merge">It duplicates another city — move its records</option>
          <option value="archive">This is not a city and has no linked records</option>
        </select>
      </label>
      {outcome === 'confirm' && (
        <p className="text-sm">
          Activates this place using its verified identity and location. Keeps all linked records
          and closes this review.
        </p>
      )}
      {outcome === 'correct' && (
        <div className="space-y-4">
          <p className="text-sm">
            Search an address or move the map pin. Location fields fill automatically. Save here to
            rerun verification; unverified places remain under review.
          </p>
          <label htmlFor="place-identity-name" className="block text-sm font-medium">
            Place name
            <Input
              id="place-identity-name"
              aria-label="Place name"
              value={text(draft.name)}
              onChange={(event) => setDraft((old) => ({ ...old, name: event.target.value }))}
            />
          </label>
          <GovernanceLocationField
            value={draft}
            onChange={setDraft}
            onResolvingChange={setResolving}
          />
          <label htmlFor="place-identity-wikidata" className="block text-sm font-medium">
            Wikidata identifier (if known)
            <Input
              id="place-identity-wikidata"
              aria-label="Wikidata identifier"
              placeholder="Q…"
              value={text(draft.wikidata_qid)}
              onChange={(event) =>
                setDraft((old) => ({ ...old, wikidata_qid: event.target.value }))
              }
            />
          </label>
          <label htmlFor="place-identity-website" className="block text-sm font-medium">
            Official website (if known)
            <Input
              id="place-identity-website"
              aria-label="Official website"
              value={text(draft.official_website)}
              onChange={(event) =>
                setDraft((old) => ({ ...old, official_website: event.target.value }))
              }
            />
          </label>
        </div>
      )}
      {outcome === 'merge' && (
        <div className="space-y-4">
          <p className="text-sm">
            Choose the correct city. Its record remains; this placeholder redirects to it. All
            linked records move together.
          </p>
          <Input
            aria-label="Search correct city"
            placeholder="Search correct city…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            aria-label="Correct city"
            className="min-h-11 w-full rounded-element border border-input bg-background px-4"
            value={targetId}
            onChange={(event) => {
              setTargetId(event.target.value);
              setConfirmedEvidence(null);
            }}
          >
            <option value="">Choose matching city</option>
            {lookup.data
              ?.filter((candidate) => candidate.id !== city.id)
              .map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
          </select>
          {lookup.error && <p role="alert">City search failed. Change the search to retry.</p>}
          {target.data?.record && (
            <div aria-label="Selected city comparison" className="rounded-element bg-muted p-4">
              <p className="font-semibold">{String(target.data.record.name)}</p>
              <p>{target.data.location}</p>
              <p className="text-sm">
                {String(target.data.record.latitude ?? 'No latitude')},{' '}
                {String(target.data.record.longitude ?? 'No longitude')}
              </p>
            </div>
          )}
          {target.error && (
            <p role="alert">Could not load target city. Choose it again before merging.</p>
          )}
        </div>
      )}
      {outcome === 'archive' && (
        <p className="text-sm">
          {linkedCount > 0
            ? 'This record has linked content and cannot be archived here. Inspect the linked records first. Merge only if every record belongs to the same destination city; a region can contain several cities.'
            : !countsKnown
              ? 'Relationship counts are unavailable. Refresh evidence before archiving.'
              : 'Archives this unused placeholder and hides it from the guide. No record is deleted.'}
        </p>
      )}
      {outcome === 'reference' && (
        <p className="text-sm">
          {canKeepReference
            ? `Keeps this region or other non-city record hidden. All ${linkedCount} linked records stay in place. No records move or disappear, and this place is not verified as a settlement.`
            : 'This option requires an unpublished place with a matching country. Correct its country or publication status first.'}
        </p>
      )}
      {outcome && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Note (optional)
          </summary>
          <label htmlFor="place-identity-note" className="sr-only">
            Place review note (optional)
          </label>
          <Textarea
            id="place-identity-note"
            aria-label="Place review note (optional)"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Anything worth recording (optional)"
            className="mt-2"
          />
        </details>
      )}
      {outcome && needsConfirmation && (
        <label htmlFor="place-identity-confirm" className="flex items-start gap-2 text-sm">
          <Checkbox
            id="place-identity-confirm"
            checked={confirmed}
            onCheckedChange={(value) =>
              setConfirmedEvidence(value === true ? confirmationEvidence : null)
            }
          />
          <span>
            {outcome === 'merge'
              ? 'I checked the destination city. All linked records should move there.'
              : outcome === 'archive'
                ? 'I checked that this placeholder is unused and should be archived.'
                : outcome === 'reference'
                  ? 'This is not a city, town or village. Keep it hidden and preserve its links.'
                  : 'I checked the safety-sensitive place evidence.'}
          </span>
        </label>
      )}
      {stale && (
        <p role="alert">
          Place evidence changed. Review the current evidence, then discard this draft before
          saving.
        </p>
      )}
      {mutation.error && (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error.message}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(dirty || stale) && (
          <Button variant="outline" onClick={reset} disabled={mutation.isPending}>
            Discard changes
          </Button>
        )}
        {outcome && (
          <Button onClick={() => void save()} disabled={!!disabled}>
            {mutation.isPending ? 'Saving…' : labels[outcome]}
          </Button>
        )}
      </div>
    </section>
  );
}
