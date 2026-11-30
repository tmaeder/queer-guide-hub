import { WP_UA } from './image-search.ts'

/**
 * Does this Commons file depict a specific, named human? Reads the file's
 * structured data (P180 "depicts") and asks Wikidata whether any depicted
 * entity is itself an instance of human (P31=Q5). `P180=Q5` alone -- "a human",
 * a crowd -- is not a person and does not count.
 *
 * `ref` is either `File:Title.jpg` (P18) or a Commons page id (keyword search).
 * Returns null when either lookup fails: absence of evidence is not evidence,
 * and the row still goes to a human reviewer.
 */
export async function depictsNamedPerson(ref: string): Promise<boolean | null> {
  try {
    const q = /^\d+$/.test(ref)
      ? `ids=M${ref}`
      : `sites=commonswiki&titles=${encodeURIComponent(ref)}`
    const r1 = await fetch(
      `https://commons.wikimedia.org/w/api.php?action=wbgetentities&${q}&props=claims&format=json`,
      { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
    )
    if (!r1.ok) return null
    const ent = Object.values((await r1.json())?.entities ?? {})[0] as
      | { statements?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>> }
      | undefined
    const depicted = (ent?.statements?.P180 ?? [])
      .map((c) => c.mainsnak?.datavalue?.value?.id)
      .filter((id): id is string => !!id && id !== 'Q5')
      .slice(0, 20)
    if (depicted.length === 0) return false

    const r2 = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${depicted.join('|')}&props=claims&format=json`,
      { headers: { 'User-Agent': WP_UA, Accept: 'application/json' } },
    )
    if (!r2.ok) return null
    const ents = Object.values((await r2.json())?.entities ?? {}) as Array<{
      claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>>
    }>
    return ents.some((e) =>
      (e.claims?.P31 ?? []).some((c) => c.mainsnak?.datavalue?.value?.id === 'Q5'),
    )
  } catch {
    return null
  }
}
