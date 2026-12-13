import type { ReactNode } from 'react';

export interface HealthSegment {
  key: string;
  label: string;
  count: number;
  /** Fill class for the bar segment and its legend dot. */
  className: string;
}

/**
 * One sentence plus a proportional bar: a whole registry at a glance. Each
 * legend entry is a button that filters to that state, and carries its own
 * label and number, so the bar's colours are never the only cue.
 */
export function AdminHealthSummary({
  sentence,
  segments,
  onPick,
}: {
  sentence: ReactNode;
  segments: HealthSegment[];
  onPick?: (key: string) => void;
}) {
  const total = segments.reduce((n, s) => n + s.count, 0) || 1;
  return (
    <section aria-label="Health summary" className="flex flex-col gap-2">
      <p className="m-0 text-15">{sentence}</p>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {segments.map((s) =>
          s.count > 0 ? (
            <span
              key={s.key}
              className={s.className}
              style={{ width: `${(s.count / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <div className="flex flex-wrap gap-4 text-13">
        {segments.map((s) => (
          <button
            key={s.key}
            type="button"
            disabled={!onPick}
            onClick={() => onPick?.(s.key)}
            className="inline-flex min-h-6 items-center gap-2 text-left enabled:hover:underline"
          >
            <span className={`size-2 rounded-full ${s.className}`} aria-hidden="true" />
            {s.label} <span className="font-bold tabular-nums">{s.count}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
