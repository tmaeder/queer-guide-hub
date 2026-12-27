import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useSaveReviewFields } from '@/hooks/useReviewContext';
import type { ReviewRef } from '@/hooks/useReviewStatus';
import { ReviewThumb } from './ReviewMedia';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { publicationEvidence, type ClaimRow } from './publicationEvidence';

const CONNECTIONS = [
  ['community_member', 'Community member'],
  ['activist', 'Activist'],
  ['ally', 'Ally'],
  ['representation', 'Representation'],
] as const;
const CONNECTION_LABEL: Record<string, string> = Object.fromEntries(CONNECTIONS);
const FIELD_LABEL: Record<string, string> = {
  description: 'Summary',
  lgbti_details: 'Community explanation',
  lgbti_connection: 'Connection category',
  bio: 'Biography',
  profession: 'Profession',
  pronouns: 'Pronouns',
};
const STATUS_LABEL = {
  verified: 'Verified',
  grounded: 'Source found, verified when you publish',
  missing: 'No source',
} as const;

const chars = (value: unknown) => Array.from(String(value ?? '').trim()).length;
const summaryOk = (value: unknown) => chars(value) >= 120 && chars(value) <= 240;
const explanationOk = (value: unknown) => chars(value) >= 80;
const connectionOk = (value: unknown) => String(value ?? '') in CONNECTION_LABEL;

function Counter({ value, min, max }: { value: string; min: number; max?: number }) {
  const n = chars(value);
  const ok = n >= min && (max === undefined || n <= max);
  return (
    <span className={cn('tabular-nums', ok ? 'text-muted-foreground' : 'font-semibold')}>
      {n}/{max ? `${min}–${max}` : `${min}+`}
    </span>
  );
}

/**
 * Person publication, top to bottom: what is missing (filled in right here), what is up for
 * review (the community connection), and the profile as it will be published.
 */
export function PublicationReview({
  record,
  claims = [],
  title,
  entityId,
  suggested,
  review,
  onEditingChange,
}: {
  record: Record<string, unknown>;
  claims?: ClaimRow[];
  title: string;
  entityId: string;
  /** Researched values (research_recommendation.payload) that prefill the missing fields. */
  suggested?: Record<string, unknown>;
  review?: ReviewRef;
  onEditingChange?: (editing: boolean) => void;
}) {
  const evidence = publicationEvidence(record, claims);
  const save = useSaveReviewFields('personalities', entityId, undefined, undefined, review);
  const initial = (field: string) =>
    String(record[field] || (typeof suggested?.[field] === 'string' ? suggested[field] : '') || '');
  const [summary, setSummary] = useState(initial('description'));
  const [explanation, setExplanation] = useState(initial('lgbti_details'));
  const [connection, setConnection] = useState(initial('lgbti_connection'));
  const missing = {
    description: !summaryOk(record.description),
    lgbti_details: !explanationOk(record.lgbti_details),
    lgbti_connection: !connectionOk(record.lgbti_connection),
  };
  const anyMissing = Object.values(missing).some(Boolean);
  const changed =
    summary !== String(record.description ?? '') ||
    explanation !== String(record.lgbti_details ?? '') ||
    connection !== String(record.lgbti_connection ?? '');
  const typed =
    summary !== initial('description') ||
    explanation !== initial('lgbti_details') ||
    connection !== initial('lgbti_connection');
  useEffect(() => {
    onEditingChange?.(typed || save.isPending);
    return () => onEditingChange?.(false);
  }, [typed, save.isPending, onEditingChange]);
  const image = typeof record.image_url === 'string' ? record.image_url : null;
  const shown = {
    summary: missing.description ? summary : String(record.description ?? ''),
    explanation: missing.lgbti_details ? explanation : String(record.lgbti_details ?? ''),
    connection: missing.lgbti_connection ? connection : String(record.lgbti_connection ?? ''),
  };
  return (
    <div className="space-y-6">
      {anyMissing && (
        <section aria-label="Missing" className="space-y-2">
          <h3 className="text-base font-semibold">Missing</h3>
          {missing.description && (
            <div className="space-y-1">
              <label
                htmlFor="publication-summary"
                className="flex justify-between text-xs text-muted-foreground"
              >
                Summary
                <Counter value={summary} min={120} max={240} />
              </label>
              <Textarea
                id="publication-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="min-h-20 text-sm"
              />
            </div>
          )}
          {missing.lgbti_details && (
            <div className="space-y-1">
              <label
                htmlFor="publication-explanation"
                className="flex justify-between text-xs text-muted-foreground"
              >
                Community explanation
                <Counter value={explanation} min={80} />
              </label>
              <Textarea
                id="publication-explanation"
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                className="min-h-20 text-sm"
              />
            </div>
          )}
          {missing.lgbti_connection && (
            <fieldset className="space-y-1">
              <legend className="text-xs text-muted-foreground">Connection category</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CONNECTIONS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={connection === value}
                    onClick={() => setConnection(value)}
                    className={cn(
                      'min-h-10 rounded-badge border px-2 text-xs',
                      connection === value
                        ? 'border-foreground bg-foreground text-background'
                        : 'border-input',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              className="min-h-10"
              disabled={!changed || save.isPending}
              onClick={() =>
                save.mutate({
                  ...(missing.description ? { description: summary.trim() } : {}),
                  ...(missing.lgbti_details ? { lgbti_details: explanation.trim() } : {}),
                  ...(missing.lgbti_connection ? { lgbti_connection: connection } : {}),
                })
              }
            >
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            {save.error && (
              <p role="alert" className="text-xs text-destructive">
                {save.error.message}
              </p>
            )}
          </div>
        </section>
      )}
      <section aria-label="Up for review" className="space-y-1">
        <h3 className="text-base font-semibold">Up for review</h3>
        <p className="text-sm">
          Is this person&rsquo;s community connection true and fine to publish?
        </p>
        <ul aria-label="Sources" className="space-y-2">
          {evidence.map((e) => (
            <li key={e.field} className="space-y-1 text-sm">
              <p className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="font-semibold">{FIELD_LABEL[e.field] ?? e.field}</span>
                <span
                  className={e.status === 'missing' ? 'font-semibold' : 'text-muted-foreground'}
                >
                  {STATUS_LABEL[e.status]}
                </span>
              </p>
              {e.quotes.map((q) => (
                <blockquote key={q} className="border-l-2 border-border pl-2 text-muted-foreground">
                  &ldquo;{q}&rdquo;
                </blockquote>
              ))}
              {e.url && (
                <a
                  href={e.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-xs underline"
                >
                  {e.url}
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Preview" className="space-y-2">
        <h3 className="text-base font-semibold">Preview</h3>
        <div className="space-y-4 rounded-container bg-muted p-4">
          <div className="flex items-center gap-2">
            <ReviewThumb src={image} name={title} size="md" />
            <div className="min-w-0">
              <p className="truncate text-title font-bold">{String(record.name ?? title)}</p>
              <p className="truncate text-xs text-muted-foreground">
                {[record.profession, CONNECTION_LABEL[shown.connection]]
                  .filter(Boolean)
                  .map(String)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {shown.summary ? (
            <p className="text-sm leading-relaxed">{shown.summary}</p>
          ) : (
            <AdminEmpty noun="summary" />
          )}
          {shown.explanation && (
            <p className="text-sm leading-relaxed text-muted-foreground">{shown.explanation}</p>
          )}
        </div>
      </section>
    </div>
  );
}
