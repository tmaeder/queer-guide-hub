import { useTranslation } from 'react-i18next';
import { Check } from '@/components/icons';
import type { SharedInterests } from '@/hooks/useUserInterests';
import { cn } from '@/lib/utils';

/** "You share: Roller Derby, Ballroom +2" — absent when nothing is shared. */
export function SharedInterestsLine({
  shared,
  className,
}: {
  shared?: SharedInterests | null;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!shared || shared.total <= 0 || shared.names.length === 0) return null;
  const more = shared.total - shared.names.length;
  return (
    <p className={cn('flex items-start gap-1 text-13 leading-snug', className)}>
      <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>
        <span className="font-bold">{t('people.card.youShare', 'You share:')}</span>{' '}
        {shared.names.join(', ')}
        {more > 0 &&
          ` ${t('people.card.youShareMore', { defaultValue: '+{{count}}', count: more })}`}
      </span>
    </p>
  );
}
