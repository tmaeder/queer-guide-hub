/**
 * SeriesCarryover — "Eventreihen" prompt. When the typed event title matches past editions
 * of a series, offers to clone last time's details into the form (everything except the new
 * occurrence's dates / edition label). Non-blocking.
 */

import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { History } from '@/components/icons';
import type { PreviousEdition } from '@/hooks/submission/useEventSeries';

interface SeriesCarryoverProps {
  editions: PreviousEdition[];
  onClone: (edition: PreviousEdition) => void;
}

function editionLabel(e: PreviousEdition, t: TFunction): string {
  if (e.edition) return e.edition;
  if (e.start_date) return new Date(e.start_date).getFullYear().toString();
  return t('submission.carryover.previous');
}

export function SeriesCarryover({ editions, onClone }: SeriesCarryoverProps) {
  const { t } = useTranslation();
  if (editions.length === 0) return null;

  return (
    <Card role="status" aria-live="polite" className="mb-6">
      <CardContent>
        <div className="flex items-start gap-2 mb-4">
          <History size={18} className="shrink-0 mt-0.5 text-foreground" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">
              {t('submission.carryover.title', { title: editions[0].title })}
            </p>
            <p className="text-xs text-muted-foreground">{t('submission.carryover.body')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {editions.map((e) => (
            <Button
              key={e.id}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onClone(e)}
              className="flex items-center gap-1.5"
            >
              <History size={14} aria-hidden="true" />
              {t('submission.carryover.use', { edition: editionLabel(e, t) })}
              {e.city ? ` · ${e.city}` : ''}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
