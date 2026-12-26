import { ExternalLink } from '@/components/icons';
import { Input } from '@/components/ui/input';
import { useVenueStatusEvidence, type VenueStatusAnswer } from '@/hooks/useVenueStatusCheck';
import { reviewHttpUrl } from './reviewEvidence';

export type VenueStatusOutcome = 'open' | 'permanently_closed';

const ANSWER_LABEL: Record<VenueStatusAnswer, string> = {
  open: 'Open',
  closed: 'Closed',
  not_sure: 'Not sure',
};

/** What members reported about a presumed-closed venue, and the outcome an admin picks. */
export function VenueStatusReportsPanel({
  venueId,
  outcome,
  source,
  onOutcome,
  onSource,
}: {
  venueId: string | null;
  outcome: VenueStatusOutcome | '';
  source: string;
  onOutcome: (outcome: VenueStatusOutcome) => void;
  onSource: (source: string) => void;
}) {
  const evidence = useVenueStatusEvidence(venueId);
  const data = evidence.data;
  return (
    <div className="mb-6 flex flex-col gap-6">
      <section aria-label="Member answers" className="flex flex-col gap-4">
        <h3 className="text-base font-semibold">Member answers</h3>
        {evidence.isLoading && <p role="status">Loading answers…</p>}
        {evidence.isError && (
          <p role="alert" className="text-destructive">
            Could not load the answers. Reload to try again.
          </p>
        )}
        {data && (
          <>
            <dl className="flex flex-wrap gap-6">
              {(['open', 'closed', 'not_sure'] as const).map((key) => (
                <div key={key}>
                  <dt className="text-xs text-muted-foreground">{ANSWER_LABEL[key]}</dt>
                  <dd className="text-title tabular-nums">{data[key]}</dd>
                </div>
              ))}
            </dl>
            {data.comments.length > 0 && (
              <ul className="flex flex-col gap-2">
                {data.comments.map((comment, index) => {
                  const url = reviewHttpUrl(comment.link);
                  return (
                    <li key={index} className="rounded-element bg-muted p-4">
                      <p className="text-xs text-muted-foreground">
                        {ANSWER_LABEL[comment.answer]} · {comment.month}
                      </p>
                      {comment.note && (
                        <p className="mt-1 whitespace-pre-wrap break-words">{comment.note}</p>
                      )}
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="mt-1 inline-flex items-center gap-1 break-all underline underline-offset-4"
                        >
                          {url}
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              Answers are anonymous. They are evidence, not a vote.
            </p>
          </>
        )}
      </section>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-base font-semibold">Confirmed status</legend>
        {(
          [
            ['open', 'Open'],
            ['permanently_closed', 'Permanently closed'],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="inline-flex min-h-10 items-center gap-2">
            <input
              type="radio"
              name="venue-status-outcome"
              value={value}
              checked={outcome === value}
              onChange={() => onOutcome(value)}
              className="accent-current"
            />
            {label}
          </label>
        ))}
        <label htmlFor="venue-status-source" className="mt-2 font-medium">
          Source link (optional)
        </label>
        <Input
          id="venue-status-source"
          type="url"
          placeholder="https://"
          value={source}
          onChange={(e) => onSource(e.target.value)}
        />
      </fieldset>
    </div>
  );
}
