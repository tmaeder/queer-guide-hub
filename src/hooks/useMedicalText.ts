import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

// One file per language, keyed by the English source text. Loaded lazily and
// only by the knowledge pages, so it never reaches the site-wide bundle.
const files = import.meta.glob<Record<string, string>>('../i18n/medical/*.json', {
  import: 'default',
});

/**
 * Translation of sourced medical text (rating notes, standalone warnings,
 * testing notes). Keyed by the English text, so a source note that changes
 * falls back to English rather than showing a translation of the old wording.
 */
export function useMedicalText(): (english: string | null | undefined) => string | undefined {
  const { i18n } = useTranslation();
  const lang = (i18n.language ?? 'en').split('-')[0];
  const loader = files[`../i18n/medical/${lang}.json`];
  const { data } = useQuery({
    queryKey: ['medical-text', lang],
    enabled: lang !== 'en' && !!loader,
    staleTime: Infinity,
    queryFn: () => loader!(),
  });
  return (english) => (english ? data?.[english] : undefined);
}
