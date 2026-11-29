import { useTranslation } from 'react-i18next';
import { interactionVisual } from '@/lib/substanceRisk';
import { standaloneWarning } from '@/lib/interactions/standaloneWarnings';
import { SourcedText } from './SourcedText';

/**
 * "Dangerous on its own" — rendered above any answer about the substance, so
 * a low-risk pairing is never the last word on something that can kill alone.
 * Uses the chart's own "dangerous" tint so it reads as the same scale.
 */
export function StandaloneWarningNote({ slug, name }: { slug: string; name: string }) {
  const { t } = useTranslation();
  const w = standaloneWarning(slug);
  if (!w) return null;
  const v = interactionVisual('dangerous');
  const Icon = v.Icon;
  return (
    <div
      role="note"
      data-testid="standalone-warning"
      className="flex items-start gap-2 rounded-container p-4 text-13 leading-relaxed"
      style={{ backgroundColor: `hsl(${v.tint})`, color: `hsl(${v.ink})` }}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <p className="m-0">
        <strong>
          {t('interactions.aloneTitle', '{{name}} is dangerous on its own.', { name })}
        </strong>{' '}
        <SourcedText text={w.text} from={w.source} />{' '}
        <a href={w.url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap">
          {w.source}
        </a>
      </p>
    </div>
  );
}
