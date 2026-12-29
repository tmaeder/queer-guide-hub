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
  const eligible = readiness.verifiedCurrent + readiness.draftCurrent + readiness.eligibleFormal;
  const needsRepair = !!currentPassages && !eligible && readiness.editorial > 0;
  const checklist = (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-2 text-sm font-medium">
        {needsRepair ? 'Source details' : 'Tick only sources you checked that support this entry'}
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
                    : 'Requires a URL, claim and current sentence links.'}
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
  );
  const editor = (
    <details key="source-editor" open={needsRepair || undefined}>
      <summary className="cursor-pointer text-sm underline underline-offset-4">
        {needsRepair ? 'Edit sources and link sentences' : 'Add, correct or reject a source'}
      </summary>
      <div className="mt-4">
        <TagEditorialSourcesSection
          tagId={tagId}
          canVerify={false}
          onSourceChanged={() => onChange([])}
        />
      </div>
    </details>
  );
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Source review readiness" className="space-y-2 bg-muted p-4 text-sm">
        <p className="font-semibold">
          {eligible
            ? `${eligible} ${eligible === 1 ? 'source' : 'sources'} available to check`
            : needsRepair
              ? 'No source can be confirmed yet'
              : 'Source check'}
        </p>
        {needsRepair && (
          <p>
            {readiness.missingMappings > 0 &&
              `Missing links on ${readiness.missingMappings} ${readiness.missingMappings === 1 ? 'source' : 'sources'}. `}
            {readiness.staleMappings > 0 &&
              `Outdated links on ${readiness.staleMappings} ${readiness.staleMappings === 1 ? 'source' : 'sources'}. `}
            Edit a source or add one, then link it to the current text.
          </p>
        )}
        <details open={passagesError || undefined}>
          <summary className="cursor-pointer">Source history and coverage</summary>
          {recordedStatus && (
            <p>
              Recorded source status: <strong>{recordedStatus}</strong>. This is historical
              metadata, not proof of a current source check.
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
                Checked current editorial sources: {readiness.verifiedCurrent}. Current draft
                sources: {readiness.draftCurrent}.
              </p>
              <p>
                Missing mappings: {readiness.missingMappings}. Stale mappings:{' '}
                {readiness.staleMappings}. Incomplete source details: {readiness.incompleteDetails}.
                Rejected sources: {readiness.rejected}.
              </p>
              <p>
                Mapped saved-entry sentences: {readiness.mappedPassages} of{' '}
                {readiness.totalPassages}. Selected current mappings:{' '}
                {readiness.selectedMappedPassages} of {readiness.totalPassages}.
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
        </details>
        <p className="text-muted-foreground">
          Open each source to verify its claims. Medical claims require qualified review.
        </p>
      </section>
      {needsRepair && editor}
      {needsRepair ? (
        <details>
          <summary className="cursor-pointer text-sm">
            Unavailable sources ({sources.length})
          </summary>
          {checklist}
        </details>
      ) : sources.length ? (
        checklist
      ) : (
        <p className="text-sm">This entry has no sources. Add one below.</p>
      )}
      {!needsRepair && editor}
    </div>
  );
}
