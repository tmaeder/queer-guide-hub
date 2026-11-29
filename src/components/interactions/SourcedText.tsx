import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMedicalText } from '@/hooks/useMedicalText';

/**
 * Sourced medical text in the reader's language, marked as a translation with
 * the original one tap away. English, or text with no translation, renders as
 * plain text with no marker.
 */
export function SourcedText({ text, from }: { text: string; from?: string }) {
  const { t } = useTranslation();
  const translate = useMedicalText();
  const [original, setOriginal] = useState(false);
  const translated = translate(text);
  if (!translated) return <>{text}</>;
  return (
    <>
      <span lang={original ? 'en' : undefined}>{original ? text : translated}</span>{' '}
      <button
        type="button"
        onClick={() => setOriginal((o) => !o)}
        className="inline min-h-0 rounded-badge px-0.5 text-2xs font-normal underline opacity-80 hover:opacity-100"
      >
        {original
          ? t('knowledge.showTranslation', 'Show translation')
          : from
            ? t('knowledge.translatedFrom', 'Translated from {{source}} · show original', {
                source: from,
              })
            : t('knowledge.translatedShowOriginal', 'Translated · show original')}
      </button>
    </>
  );
}
