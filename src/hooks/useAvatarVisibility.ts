import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useSocialModeration } from '@/hooks/useSocialModeration';
import { avatarLabels, avatarVisibility, type AvatarVisibility } from '@/lib/avatarLabels';

/**
 * What a (possibly labelled) avatar does for the current viewer. Call it only
 * where the URL is labelled (`avatarLabels(url).length > 0`), so the hundreds
 * of unlabelled avatars on a page never load moderation prefs.
 *
 * Adult content counts as on only when both halves are on, exactly as the
 * single switch in Settings → Moderation reads it.
 */
export function useAvatarVisibility(url: string | null | undefined): AvatarVisibility {
  const m = useSocialModeration();
  const age = useAgeAffirmation();
  return avatarVisibility(avatarLabels(url), {
    adultContentEnabled: age.affirmed && m.adultContentEnabled,
    labelPrefs: m.labelPrefs,
  });
}
