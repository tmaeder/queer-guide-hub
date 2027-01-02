/**
 * What the round marks in the list mean, in one line above the search field.
 * Draws the same mark as StatusSelect, inside the same circle, so the two
 * cannot look different.
 */
import { useTranslation } from 'react-i18next';
import type { StatusTone } from './types';

export function StatusLegend({ language }: { language?: string }) {
  const { t } = useTranslation(undefined, { lng: language });
  const entries: [StatusTone, string][] = [
    ['live', t('cms.statusLegend.live', 'Live')],
    ['review', t('cms.statusLegend.review', 'Needs review')],
    ['blocked', t('cms.statusLegend.blocked', 'Rejected or cancelled')],
    ['off', t('cms.statusLegend.off', 'Draft or archived')],
    ['none', t('cms.statusLegend.none', 'Other status')],
  ];
  return (
    <ul
      aria-label={t('cms.statusLegend.title', 'Status marks')}
      className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      {entries.map(([tone, label]) => (
        <li key={tone} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            aria-hidden="true"
            className="relative inline-block size-5 rounded-full"
            style={{ outline: '1px solid hsl(var(--input))', outlineOffset: -1 }}
          >
            <span className="status-mark" data-status-tone={tone} />
          </span>
          {label}
        </li>
      ))}
    </ul>
  );
}
