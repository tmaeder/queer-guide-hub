export interface DiagramRights {
  id: string;
  title: string;
  status: string;
  human_approved: boolean;
  licence: string;
  licence_url: string;
  attribution: string;
  licence_scope: string;
  source_url: string;
}

/** Missing/incomplete metadata must not turn into an approval or a reuse claim. */
export function reviewedDiagramRights(
  figure: { id: string; title: string },
  rows: DiagramRights[] = [],
) {
  if (!Array.isArray(rows)) return undefined;
  const rights = rows.find((row) => row && row.id === figure.id && row.title === figure.title);
  if (
    !rights ||
    rights.status !== 'approved_for_draft' ||
    rights.human_approved !== true ||
    rights.licence !== 'CC BY 4.0' ||
    rights.licence_url !== 'https://creativecommons.org/licenses/by/4.0/' ||
    typeof rights.attribution !== 'string' ||
    !rights.attribution.trim() ||
    typeof rights.licence_scope !== 'string' ||
    !rights.licence_scope.trim() ||
    typeof rights.source_url !== 'string'
  )
    return undefined;
  try {
    if (new URL(rights.source_url).protocol !== 'https:') return undefined;
  } catch {
    return undefined;
  }
  return rights;
}
