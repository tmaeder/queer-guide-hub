/**
 * Content labels on profile photos, carried in the avatar URL itself.
 *
 * The on-device check (src/lib/photoCheck.ts) labels an explicit upload, and
 * each VIEWER decides what labelled photos do for them, with the same settings
 * that govern labelled posts (Settings → Moderation: adult content on/off, and
 * show / warn / hide per label).
 *
 * Why the URL: profile photos are drawn in ~170 places from rows that carry
 * only `avatar_url`. A `#qg-labels=porn` fragment travels with the URL through
 * every one of them with no schema or query change, and a fragment is never
 * sent to the image server, so caching and resizing are unaffected.
 *
 * The label is set by the uploader's browser, so it can be stripped by someone
 * determined to. It informs viewers' filters; it is not enforcement.
 */
import { SELF_LABELS, type LabelPreference, type SelfLabel } from '@/lib/atprotoModeration';

const PARAM = 'qg-labels';
const FACE_PARAM = 'qg-face';

/**
 * Write what the photo check found into the avatar URL's fragment, replacing
 * any earlier result. `face` null (detection did not run) writes nothing.
 */
export function tagAvatarUrl(
  url: string,
  { labels = [], face = null }: { labels?: SelfLabel[]; face?: boolean | null },
): string {
  const base = url.split('#')[0];
  const parts: string[] = [];
  if (labels.length) parts.push(`${PARAM}=${labels.join(',')}`);
  if (face !== null) parts.push(`${FACE_PARAM}=${face ? '1' : '0'}`);
  return parts.length ? `${base}#${parts.join('&')}` : base;
}

/** Labels only. */
export const labelAvatarUrl = (url: string, labels: SelfLabel[]) => tagAvatarUrl(url, { labels });

function fragmentParam(url: string | null | undefined, name: string): string | null {
  const hash = url?.split('#')[1];
  return hash ? new URLSearchParams(hash).get(name) : null;
}

/** Whether the photo check found a face; null when the URL records nothing. */
export function avatarHasFace(url: string | null | undefined): boolean | null {
  const value = fragmentParam(url, FACE_PARAM);
  return value === '1' ? true : value === '0' ? false : null;
}

/** The known labels on an avatar URL; [] when none. */
export function avatarLabels(url: string | null | undefined): SelfLabel[] {
  const value = fragmentParam(url, PARAM);
  if (!value) return [];
  return value
    .split(',')
    .filter((l): l is SelfLabel => (SELF_LABELS as readonly string[]).includes(l));
}

export type AvatarVisibility = 'show' | 'blur' | 'hide';

export interface AvatarViewer {
  adultContentEnabled: boolean;
  labelPrefs: Partial<Record<SelfLabel, LabelPreference>>;
}

/** Bluesky's defaults when the viewer has set no preference for a label. */
const DEFAULT_PREF: Record<SelfLabel, LabelPreference> = {
  porn: 'warn',
  sexual: 'warn',
  nudity: 'ignore',
  'graphic-media': 'warn',
};
const ADULT_ONLY: ReadonlySet<SelfLabel> = new Set(['porn', 'sexual', 'nudity']);

/**
 * What a labelled photo does for this viewer. Adult labels are hidden while
 * adult content is off (always the case for signed-out visitors); otherwise
 * the strictest per-label preference wins.
 */
export function avatarVisibility(labels: SelfLabel[], viewer: AvatarViewer): AvatarVisibility {
  let result: AvatarVisibility = 'show';
  for (const label of labels) {
    if (ADULT_ONLY.has(label) && !viewer.adultContentEnabled) return 'hide';
    const pref = viewer.labelPrefs[label] ?? DEFAULT_PREF[label];
    if (pref === 'hide') return 'hide';
    if (pref === 'warn') result = 'blur';
  }
  return result;
}
