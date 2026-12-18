import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * A glossary entry's photo, for the editor.
 *
 * Writes go through `tag_image_admin_set` (migration 99991797633629): an
 * admin-only RPC that attributes the change to the signed-in person and writes
 * through `enforce_tag_image_contract`, which refuses a photo without https,
 * licence, attribution, source or alt text. A direct `.update()` cannot do this
 * job: most tags are `human_reviewed`, and the audit trigger refuses an
 * unattributed write to those.
 */

export const TAG_PHOTO_SOURCES = [
  { value: 'editorial', label: 'Own or commissioned work' },
  { value: 'wikimedia', label: 'Wikimedia Commons' },
  { value: 'wikidata:p18', label: 'Wikidata image (P18)' },
  { value: 'pexels', label: 'Pexels' },
  { value: 'unsplash', label: 'Unsplash' },
] as const;

/** Stock sources whose licences bar adult or sensitive subjects. */
export const STOCK_PHOTO_SOURCES = new Set(['pexels', 'unsplash']);

export interface TagPhoto {
  id: string;
  slug: string;
  name: string;
  is_adult: boolean | null;
  is_sensitive: boolean | null;
  image_url: string | null;
  image_alt: string | null;
  image_source: string | null;
  image_license: string | null;
  image_attribution: string | null;
  image_explicit: boolean | null;
}

export interface TagPhotoInput {
  url: string | null;
  alt?: string;
  source?: string;
  license?: string;
  attribution?: string;
  explicit?: boolean;
}

const PHOTO_COLUMNS =
  'id, slug, name, is_adult, is_sensitive, image_url, image_alt, image_source, image_license, image_attribution, image_explicit';

export const tagPhotoKey = (tagId: string) => ['tag-photo', tagId] as const;

export function useTagPhoto(tagId: string | null | undefined) {
  return useQuery({
    queryKey: tagPhotoKey(tagId ?? ''),
    enabled: Boolean(tagId),
    queryFn: async (): Promise<TagPhoto | null> => {
      const { data, error } = await supabase
        .from('unified_tags')
        .select(PHOTO_COLUMNS)
        .eq('id', tagId!)
        .maybeSingle();
      if (error) throw error;
      return (data as TagPhoto | null) ?? null;
    },
  });
}

/** Open machine proposals for this tag's photo in the "Glossary photos" queue. */
export function useTagPhotoProposalCount(tagId: string | null | undefined) {
  return useQuery({
    queryKey: ['tag-photo-proposals', tagId ?? ''],
    enabled: Boolean(tagId),
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from('entity_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('entity_type', 'tag')
        .eq('field', 'image_url')
        .eq('status', 'open')
        .eq('entity_id', tagId!);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useSaveTagPhoto(tagId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: TagPhotoInput) => {
      const { error } = await supabase.rpc(
        'tag_image_admin_set' as never,
        {
          p_tag_id: tagId,
          p_url: input.url,
          p_alt: input.alt ?? null,
          p_source: input.source ?? null,
          p_license: input.license ?? null,
          p_attribution: input.attribution ?? null,
          p_explicit: input.explicit ?? false,
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tagPhotoKey(tagId) });
      // The public page reads the tag through its own query.
      queryClient.invalidateQueries({ queryKey: ['tag-detail'] });
    },
  });
}

/** Turn the contract trigger's refusals into a sentence an editor can act on. */
export function tagPhotoErrorMessage(error: unknown): string {
  const message =
    (error as { message?: string } | null)?.message ??
    (error instanceof Error ? error.message : '');
  if (/needs image_alt/.test(message)) return 'Add alt text describing the photo.';
  if (/needs image_license/.test(message)) return 'Add the licence.';
  if (/needs image_attribution/.test(message)) return 'Add the credit (photographer or owner).';
  if (/needs image_source/.test(message)) return 'Choose where the photo comes from.';
  if (/https URL/.test(message)) return 'The photo address must start with https://.';
  if (/stock photography/.test(message))
    return 'Pexels and Unsplash photos cannot illustrate an adult or sensitive term. Use your own photo or one from Wikimedia Commons.';
  if (/explicit imagery requires is_adult/.test(message))
    return 'Only an adult-marked term can carry an explicit photo.';
  if (/only admins/.test(message)) return 'Only admins can edit glossary photos.';
  return message || 'The photo could not be saved.';
}
