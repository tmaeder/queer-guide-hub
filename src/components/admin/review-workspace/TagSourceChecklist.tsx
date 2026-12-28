import { useEffect } from 'react';
import { ExternalLink } from '@/components/icons';
import { Checkbox } from '@/components/ui/checkbox';
import { TagEditorialSourcesSection } from '@/components/admin/TagEditorialSourcesSection';
import { useTagPassages, useTagSources } from '@/hooks/useTagSources';
import { sourceCanSupport } from './tagSourceSupport';

/**
 * Sources a reviewer can confirm for a `high_risk_missing_source` finding.
 *
 * The server (`api_private.review_tag_sources`) re-checks every ticked source:
 * it must belong to the tag and be a public formal citation, or an editorial
 * source with a web address, stated claim and current entry sentence mappings.
 * Sources that cannot qualify are shown but cannot be ticked, so the reviewer sees why.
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
  const { data: passages } = useTagPassages(tagId);
  const currentPassages = passages ? new Set(passages.map((p) => p.text)) : undefined;
  useEffect(() => {
    if (isLoading || !passages || selected.length === 0) return;
    const current = new Set(passages.map((p) => p.text));
    const valid = selected.filter((id) =>
      sources.some((s) => s.id === id && sourceCanSupport(s, current)),
    );
    if (valid.length !== selected.length) onChange(valid);
  }, [isLoading, passages, sources, selected, onChange]);
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading sources…</p>;
  return (
    <div className="flex flex-col gap-4">
      {sources.length ? (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium">
            Open each source and tick the ones that support this entry
          </legend>
          {sources.map((s) => {
            const usable = sourceCanSupport(s, currentPassages);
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
                        : 'Needs a web address, claim summary and current saved-entry sentence mappings. Edit the source below before checking it.'}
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
          <TagEditorialSourcesSection tagId={tagId} canVerify={false} onSourceChanged={() => onChange([])} />
        </div>
      </details>
    </div>
  );
}
