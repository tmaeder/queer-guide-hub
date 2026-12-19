/** Pure helpers for the glossary photo editor (`TagPhotoEditor`). */
import type { TagPhoto } from '@/hooks/useTagPhoto';

export const TAG_PHOTO_QUEUE_PATH = '/admin/governance?mode=triage&queue=quality-tag';

export interface TagPhotoDraft {
  url: string;
  alt: string;
  source: string;
  license: string;
  attribution: string;
  explicit: boolean;
}

export function draftFrom(photo: TagPhoto | null | undefined): TagPhotoDraft {
  return {
    url: photo?.image_url ?? '',
    alt: photo?.image_alt ?? '',
    source: photo?.image_source ?? 'editorial',
    license: photo?.image_license ?? '',
    attribution: photo?.image_attribution ?? '',
    explicit: Boolean(photo?.image_explicit),
  };
}

/** What is missing before the database would accept the photo. */
export function missingPhotoFields(draft: TagPhotoDraft): string[] {
  const missing: string[] = [];
  if (!draft.url.trim()) missing.push('photo');
  else if (!/^https:\/\//i.test(draft.url.trim())) missing.push('https address');
  if (!draft.alt.trim()) missing.push('alt text');
  if (!draft.license.trim()) missing.push('licence');
  if (!draft.attribution.trim()) missing.push('credit');
  return missing;
}
