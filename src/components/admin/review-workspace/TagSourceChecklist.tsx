import { ExternalLink } from '@/components/icons';
import { Checkbox } from '@/components/ui/checkbox';
import { TagEditorialSourcesSection } from '@/components/admin/TagEditorialSourcesSection';
import { useTagSources } from '@/hooks/useTagSources';
import { sourceCanSupport } from './tagSourceSupport';

/**
 * Sources a reviewer can confirm for a `high_risk_missing_source` finding.
 *
 * The server (`api_private.review_tag_sources`) re-checks every ticked source:
 * it must belong to the tag and be a public formal citation, or an editorial
 * source with a web address and a stated claim. Sources that cannot qualify
 * are shown but cannot be ticked, so the reviewer sees why.
 */
export function TagSourceChecklist({
  tagId,
  selected,
  onChange,
}: {
  tagId: string;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const { sources, isLoading } = useTagSources(tagId);
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading sources…</p>;
  return (
    <div className="flex flex-col gap-4">
      {sources.length ? (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium">
            Open each source and tick the ones that support this entry
          </legend>
          {sources.map((s) => {
            const usable = sourceCanSupport(s);
            const id = `review-source-${s.id}`;
            return (
              <div key={s.id} className="flex items-start gap-2 text-sm">
                <Checkbox
                  id={id}
                  disabled={!usable}
                  checked={selected.includes(s.id)}
                  onCheckedChange={(v) =>
                    onChange(v === true ? [...selected, s.id] : selected.filter((x) => x !== s.id))
                  }
                />
                <div className="flex min-w-0 flex-col gap-2">
                  <label htmlFor={id} className="break-words">
                    {s.claim_summary?.trim() || s.official_title || s.source_type}
                  </label>
                  {s.source_url && /^https?:\/\//.test(s.source_url) ? (
                    <a
                      href={s.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 break-all underline underline-offset-4"
                    >
                      {s.source_url}
                      <ExternalLink size={14} />
                    </a>
                  ) : null}
                  {!usable && (
                    <span className="text-xs text-muted-foreground">
                      {s.rejected_at
                        ? `Rejected${s.review_note ? `: ${s.review_note}` : ''}`
                        : 'Needs a web address and a summary of what it supports before it can count.'}
                    </span>
                  )}
                  {s.verified_at && (
                    <span className="text-xs text-muted-foreground">
                      Last checked {new Date(s.verified_at).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </fieldset>
      ) : (
        <p className="text-sm">This entry has no sources. Add one below.</p>
      )}
      <details>
        <summary className="cursor-pointer text-sm underline underline-offset-4">
          Add, correct or reject a source
        </summary>
        <div className="mt-4">
          <TagEditorialSourcesSection tagId={tagId} canVerify={false} />
        </div>
      </details>
    </div>
  );
}
