import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

/**
 * Spine part S6 — on every one of the thirteen single types.
 *
 * The spec states it twice, which is how you know it is load-bearing:
 * "Every fact carries provenance: who added it, when it was last checked, and
 * how to correct it." A page that shows a fact without saying when it was
 * checked is asserting currency it has not earned — and on this product the
 * facts are door policies, legal status and access claims.
 *
 * `checkedAt` is rendered as an absolute date, never "2 months ago": a relative
 * string re-reads as fresh every time the page is opened, which is the exact
 * illusion provenance exists to break.
 */
export function ProvenanceLine({
  addedBy,
  addedAt,
  checkedAt,
  correctHref,
  className,
  compact = false,
}: {
  addedBy?: string | null;
  addedAt?: string | null;
  checkedAt?: string | null;
  /** Where "correct this" goes. Omitted = no affordance rendered, never a dead link. */
  correctHref?: string;
  className?: string;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const fmt = (iso?: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString(i18n.language || undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };
  const added = fmt(addedAt);
  const checked = fmt(checkedAt);

  // Rule 2: a module with no data does not render.
  if (!addedBy && !added && !checked && !correctHref) return null;

  const parts: string[] = [];
  if (addedBy)
    parts.push(
      added
        ? t('provenance.addedByOn', 'Added by {{who}} in {{date}}', { who: addedBy, date: added })
        : t('provenance.addedBy', 'Added by {{who}}', { who: addedBy }),
    );
  else if (added) parts.push(t('provenance.added', 'Added {{date}}', { date: added }));
  if (checked) parts.push(t('provenance.lastChecked', 'Last checked {{date}}', { date: checked }));
  const notChecked = t('provenance.notChecked', 'Not independently checked yet.');
  const correct = t('provenance.correct', 'Correct this page');

  if (compact) {
    return (
      <div
        className={cn(
          'flex flex-wrap items-baseline gap-x-4 gap-y-2 text-13 text-muted-foreground',
          className,
        )}
      >
        {parts.length > 0 && (
          <p>
            {parts.join('. ')}.{!checked && ` ${notChecked}`}
          </p>
        )}
        {correctHref && (
          <LocalizedLink
            to={correctHref}
            className="py-2 font-semibold text-foreground hover:underline"
          >
            {correct}
          </LocalizedLink>
        )}
      </div>
    );
  }

  return (
    <div className={cn('bg-muted rounded-element p-4', className)}>
      <div className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
        {t('provenance.title', 'Provenance')}
      </div>
      {parts.length > 0 && <p className="mt-2 text-13 leading-relaxed">{parts.join('. ')}.</p>}
      {!checked && parts.length > 0 && (
        // Saying "never checked" out loud beats implying freshness by omission.
        <p className="mt-1 text-13 text-muted-foreground">{notChecked}</p>
      )}
      {correctHref && (
        <LocalizedLink
          to={correctHref}
          className="mt-4 inline-block px-4 py-2 text-xs2 font-bold no-underline hover:bg-foreground hover:text-background"
        >
          {correct}
        </LocalizedLink>
      )}
    </div>
  );
}
