import { useEffect, useMemo } from 'react';
import { ExternalLink } from '@/components/icons';
import { Checkbox } from '@/components/ui/checkbox';
import { TagEditorialSourcesSection } from '@/components/admin/TagEditorialSourcesSection';
import { useTagPassages, useTagSources } from '@/hooks/useTagSources';
import { sourceCanSupport, sourceMappingReadiness } from './tagSourceSupport';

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
  recordedStatus,
}: {
  tagId: string;
  selected: string[];
  onChange: (ids: string[]) => void;
  recordedStatus?: string;
}) {
  const { sources, isLoading } = useTagSources(tagId);
  const { data: passages, isError: passagesError } = useTagPassages(tagId);
  const currentPassages = useMemo(
    () => (passages && !passagesError ? new Set(passages.map((p) => p.text)) : undefined),
    [passages, passagesError],
  );
  useEffect(() => {
    if (isLoading || selected.length === 0) return;
    const valid = selected.filter((id) =>
      sources.some((s) => s.id === id && sourceCanSupport(s, currentPassages)),
    );
    if (valid.length !== selected.length) onChange(valid);
  }, [isLoading, currentPassages, sources, selected, onChange]);
  const readiness = sourceMappingReadiness(sources, currentPassages, selected);
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading sources…</p>;
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Source review readiness" className="space-y-2 bg-muted p-4 text-sm">
        <p className="font-medium">Current source review readiness</p>
        {recordedStatus && (
          <p>
            Recorded source status: <strong>{recordedStatus}</strong>. This is historical metadata,
            not proof of a current source check.
          </p>
        )}
        {readiness.totalPassages === null ? (
          <p>
            The current saved-entry text is unavailable. Editorial mapping readiness cannot be
            determined.
          </p>
        ) : (
          <>
            <p>
              Checked current editorial sources: {readiness.verifiedCurrent}. Current draft sources:{' '}
              {readiness.draftCurrent}.
            </p>
            <p>
              Missing mappings: {readiness.missingMappings}. Stale mappings:{' '}
              {readiness.staleMappings}. Incomplete source details: {readiness.incompleteDetails}.
              Rejected sources: {readiness.rejected}.
            </p>
            <p>
              Mapped saved-entry sentences: {readiness.mappedPassages} of {readiness.totalPassages}.{' '}
              Selected current mappings: {readiness.selectedMappedPassages} of{' '}
              {readiness.totalPassages}.
            </p>
            {readiness.unmappedPassages.length > 0 && (
              <details>
                <summary className="cursor-pointer">
                  Unmapped saved-entry sentences ({readiness.unmappedPassages.length})
                </summary>
                <ul className="mt-2 list-disc space-y-2 pl-4">
                  {readiness.unmappedPassages.map((p) => (
                    <li key={p} className="break-words">
                      {p}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {readiness.eligibleFormal > 0 && (
          <p>
            Public formal citations eligible for the separate citation review path:{' '}
            {readiness.eligibleFormal}.
          </p>
        )}
        <p className="text-muted-foreground">
          Ready for review does not mean reviewed. A mapping is not evidence of accuracy. Qualified
          review of substantive medical claims is still needed; open each source and check what it
          actually supports.
        </p>
      </section>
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
          <TagEditorialSourcesSection
            tagId={tagId}
            canVerify={false}
            onSourceChanged={() => onChange([])}
          />
        </div>
      </details>
    </div>
  );
}
