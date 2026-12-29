import { useMemo, useState } from 'react';
import { ExternalLink } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import {
  useVenueBundle,
  type VenueBundle,
  type VenueBundleCandidate,
  type VenueBundleMember,
} from '@/hooks/useVenueBundles';
import type { NoVenueReason } from '@/hooks/useReviewOutcome';
import { NoFixedVenueOption } from './ReviewOutcomeOption';
import { reviewHttpUrl } from './reviewEvidence';
import {
  candidateEvidence,
  clearCandidate,
  groupBySeries,
  memberCanLink,
  memberDate,
} from './venueBundle';

function SourceLink({ url, label }: { url: string | null; label: string }) {
  const href = reviewHttpUrl(url);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-8 items-center gap-2 text-xs underline underline-offset-4"
    >
      {label}
      <ExternalLink size={12} aria-hidden="true" />
    </a>
  );
}

export function VenueBundleDetail({
  bundle,
  busy,
  handled,
  onLink,
  onNoVenue,
  onBack,
}: {
  bundle: VenueBundle;
  busy: boolean;
  handled: number;
  onLink: (venue: VenueBundleCandidate, members: VenueBundleMember[]) => void;
  onNoVenue: (reason: NoVenueReason, members: VenueBundleMember[]) => void;
  onBack?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const debounced = useDebounce(search, 300);
  const query = useVenueBundle(bundle, debounced);
  const members = useMemo(() => query.data?.members ?? [], [query.data]);
  const candidates = query.data?.candidates ?? [];
  const series = useMemo(() => groupBySeries(members), [members]);
  const selected = members.filter(
    (member) => memberCanLink(member) && !excluded.has(member.event_id),
  );
  const venueId = picked ?? (debounced ? null : clearCandidate(candidates));
  const venue = candidates.find((candidate) => candidate.id === venueId);
  const toggle = (rows: VenueBundleMember[], include: boolean) =>
    setExcluded((old) => {
      const next = new Set(old);
      for (const row of rows) {
        if (include) next.delete(row.event_id);
        else next.add(row.event_id);
      }
      return next;
    });

  return (
    <section
      aria-label={`Venue decision for ${bundle.venue_name}`}
      className="flex min-h-full flex-col md:h-full md:min-h-0"
    >
      <div className="flex-1 space-y-6 p-4 md:min-h-0 md:overflow-y-auto md:p-6">
        <header>
          {onBack && (
            <Button variant="ghost" size="sm" onClick={onBack} disabled={busy}>
              Back to places
            </Button>
          )}
          <h2 className="font-sans text-title font-bold">{bundle.venue_name}</h2>
          <p className="text-sm text-muted-foreground">
            {[bundle.address, bundle.city, bundle.country].filter(Boolean).join(', ')}
          </p>
          {bundle.addresses > 1 && (
            <p className="mt-2 text-sm">
              The sources give {bundle.addresses} different addresses. Check the events before
              linking.
            </p>
          )}
        </header>
        {query.isError ? (
          <div role="alert" className="space-y-2">
            <p className="text-sm">{query.error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        ) : query.isLoading ? (
          <TrackLoader size={20} label="Loading events and venues" />
        ) : (
          <>
            <fieldset disabled={busy} className="space-y-2">
              <legend className="text-base font-semibold">Which venue is it?</legend>
              <Input
                aria-label="Search venues in this city"
                placeholder="Search venues in this city"
                value={search}
                onChange={(event) => {
                  setPicked(null);
                  setSearch(event.target.value);
                }}
              />
              {candidates.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No matching venue in the catalogue. Search another name, or add the place from one
                  of these events in the review list.
                </p>
              )}
              <ul className="divide-y divide-border">
                {candidates.map((candidate) => {
                  const evidence = candidateEvidence(candidate);
                  return (
                    <li key={candidate.id} className="py-2">
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="radio"
                          aria-label={candidate.name}
                          name="bundle-venue"
                          className="mt-1 size-4 accent-current"
                          checked={venueId === candidate.id}
                          onChange={() => setPicked(candidate.id)}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{candidate.name}</span>
                          <span className="block break-words text-sm text-muted-foreground">
                            {candidate.address || 'Address not supplied'}
                          </span>
                          <span className="mt-1 block text-xs">
                            {evidence.length ? evidence.join(' · ') : 'Similar name only'}
                          </span>
                          {candidate.possible_duplicates.length > 0 && (
                            <span className="mt-1 block text-xs font-medium">
                              Possible duplicate of{' '}
                              {candidate.possible_duplicates.map((other) => other.name).join(', ')}
                            </span>
                          )}
                        </span>
                      </label>
                      <div className="ml-6">
                        <SourceLink url={candidate.website} label="Venue website" />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
            <fieldset disabled={busy} className="space-y-2">
              <legend className="text-base font-semibold">
                Events ({selected.length} of {members.length} selected)
              </legend>
              <ul className="divide-y divide-border">
                {series.map((group) => {
                  const eligible = group.members.filter(memberCanLink);
                  const included = eligible.filter((m) => !excluded.has(m.event_id)).length;
                  const needsReview = group.members.length - eligible.length;
                  return (
                    <li key={group.key} className="py-2">
                      <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          aria-label={`${group.title}, ${group.members.length} ${group.members.length === 1 ? 'date' : 'dates'}`}
                          className="mt-1 size-4 accent-current"
                          disabled={eligible.length === 0}
                          checked={eligible.length > 0 && included === eligible.length}
                          ref={(node) => {
                            if (node)
                              node.indeterminate = included > 0 && included < eligible.length;
                          }}
                          onChange={(event) => toggle(eligible, event.target.checked)}
                        />
                        <span className="min-w-0">
                          <span className="block font-medium">{group.title}</span>
                          <span className="block text-xs text-muted-foreground">
                            {group.members.length === 1
                              ? memberDate(group.members[0])
                              : `${group.members.length} dates, first ${memberDate(group.members[0])}`}{' '}
                            · {[...new Set(group.members.map((m) => m.source))].join(', ')}
                          </span>
                          {needsReview > 0 && (
                            <span className="block text-xs font-medium">
                              {needsReview === 1
                                ? '1 occurrence needs status review before linking.'
                                : `${needsReview} occurrences need status review before linking.`}
                            </span>
                          )}
                          {group.members.some((member) => member.date_status === 'projected') && (
                            <span className="block text-xs">Contains projected dates.</span>
                          )}
                        </span>
                      </label>
                      <div className="ml-6">
                        <SourceLink url={group.members[0].source_url} label="Event source" />
                        {group.members.length > 1 && (
                          <details>
                            <summary className="cursor-pointer text-xs">Single dates</summary>
                            <ul>
                              {group.members.map((member) => (
                                <li key={member.event_id}>
                                  <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs">
                                    <input
                                      type="checkbox"
                                      className="size-4 accent-current"
                                      disabled={!memberCanLink(member)}
                                      checked={memberCanLink(member) && !excluded.has(member.event_id)}
                                      onChange={(event) => toggle([member], event.target.checked)}
                                    />
                                    {memberDate(member)}
                                    {!memberCanLink(member) ? ' · Review occurrence status' : ''}
                                    {member.address && member.address !== bundle.address
                                      ? ` · ${member.address}`
                                      : ''}
                                  </label>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
            <NoFixedVenueOption
              count={selected.length}
              busy={busy || query.isFetching}
              onSave={(reason) => onNoVenue(reason, selected)}
            />
          </>
        )}
      </div>
      <footer className="sticky bottom-0 border-t border-border bg-card px-4 py-2 md:px-6">
        <Button
          className="min-h-10 w-full sm:w-auto"
          disabled={busy || query.isFetching || !venue || selected.length === 0}
          onClick={() => venue && onLink(venue, selected)}
        >
          {busy
            ? `Saving… ${handled} of ${selected.length}`
            : venue
              ? `Link ${selected.length} ${selected.length === 1 ? 'event' : 'events'} to ${venue.name}`
              : 'Choose a venue'}
        </Button>
      </footer>
    </section>
  );
}
