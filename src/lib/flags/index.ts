import { observeReferenceTaxonomies } from '@/lib/referenceTaxonomyStore';
import { PRIDE_FLAGS, type PrideFlag } from './prideFlags';

export { PRIDE_FLAGS, type PrideFlag, type FlagStripe, type FlagOverlay } from './prideFlags';
export { HANKY_CODE, HANKY_CODE_TAG_SLUG, type HankyCodeEntry } from './hankyCode';

/** Maps are derived on demand so backend changes reach all reference surfaces. */
export let flagByTagSlug: ReadonlyMap<string, PrideFlag> = new Map(
  PRIDE_FLAGS.filter((flag) => flag.flagTagSlug).map((flag) => [flag.flagTagSlug!, flag]),
);
observeReferenceTaxonomies((taxonomy) => {
  if (taxonomy === 'pride_flag')
    flagByTagSlug = new Map(
      PRIDE_FLAGS.filter((flag) => flag.flagTagSlug).map((flag) => [flag.flagTagSlug!, flag]),
    );
});
export function flagsForIdentityTag(slug: string | null | undefined): readonly PrideFlag[] {
  return slug ? PRIDE_FLAGS.filter((flag) => flag.identityTagSlugs.includes(slug)) : [];
}
export function flagById(id: string): PrideFlag | undefined {
  return PRIDE_FLAGS.find((flag) => flag.id === id);
}
/** The known flags among `ids`, in order; unknown ids are dropped. */
export function knownFlags(ids: readonly string[] | null | undefined): PrideFlag[] {
  return (ids ?? []).map((id) => flagById(id)).filter((f): f is PrideFlag => !!f);
}
/** The stripes that carry a meaning, each meaning once (trans blue/pink and
 *  mirrored flags repeat a stripe), in stripe order. */
export function stripeMeanings(flag: PrideFlag) {
  const seen = new Set<string>();
  return flag.stripes.filter((s) => {
    if (!s.meaningEn) return false;
    const key = `${s.hex}:${s.meaningEn}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export { HANKY_POCKET, HANKY_FOLD } from './hankyPocket';
