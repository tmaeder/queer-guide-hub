import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export type Signal = {
  source_table: string;
  source_id: string;
  score: number | null;
  reason: string | null;
  web_status?: string;
  web_checked_at?: string | null;
  web_url?: string | null;
  web_quote?: string | null;
};

const websiteLabels: Record<string, string> = {
  confirmed: 'Evidence found',
  unclear: 'Evidence unclear',
  mismatch: 'Check identity',
  unavailable: 'Retry scheduled',
  unsafe: 'Unsuitable URL',
  missing: 'No source',
  protected: 'Protected',
  expired: 'Recheck due',
  queued: 'Queued',
};

export function RelevanceBadge({
  signal,
  unavailable,
}: {
  signal?: Signal;
  unavailable?: boolean;
}) {
  const score = signal?.score;
  const website = signal?.web_status && websiteLabels[signal.web_status];
  const checked = signal?.web_checked_at && new Date(signal.web_checked_at).toLocaleString();
  const link = signal?.web_url?.startsWith('https://') ? signal.web_url : null;
  const label = unavailable
    ? 'Unavailable'
    : score == null
      ? 'Pending'
      : score >= 80
        ? 'Strong'
        : score >= 40
          ? 'Review'
          : 'Weak';
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="rounded-badge bg-muted px-2 py-1 text-xs font-medium tabular-nums hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          Relevance · {label}
          {score != null && ' ' + score + '/100'}
        </button>
      </PopoverTrigger>
      <PopoverContent
        onClick={(e) => e.stopPropagation()}
        className="max-h-[70vh] space-y-2 overflow-auto text-sm"
      >
        <strong>Relevance · {label}</strong>
        <p>
          {signal?.reason ??
            (unavailable
              ? 'Could not load the check. Retrying automatically.'
              : 'Waiting for the saved record to be checked.')}
        </p>
        {website && (
          <div className="space-y-1 border-t pt-2 text-xs">
            <p className="font-medium">Website · {website}</p>
            {checked && <p>Checked {checked}</p>}
            {signal?.web_quote && (
              <blockquote className="break-words border-l-2 pl-2">{signal.web_quote}</blockquote>
            )}
            {link && (
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="block break-all underline"
              >
                {link}
              </a>
            )}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Automated assessment. Weak 0–39 · Review 40–79 · Strong 80–100. Advisory only. Publication
          stays unchanged.
        </p>
      </PopoverContent>
    </Popover>
  );
}
