import { useTranslation } from 'react-i18next';
import { useFestivalProgrammeCoverage } from '@/hooks/useEventProgramme';

export function ProgrammeCoverage({ eventId, count }: { eventId: string; count: number }) {
  const { t, i18n } = useTranslation();
  const { data, isLoading, isError, refetch } = useFestivalProgrammeCoverage(eventId);
  return (
    <div className="mb-4 text-13 text-muted-foreground" aria-live="polite">
      <p>{t('festivals.coverage.listed', '{{count}} sessions listed', { count })}</p>
      {isLoading ? (
        <p>{t('festivals.coverage.loading', 'Checking programme coverage…')}</p>
      ) : isError ? (
        <p>
          {t('festivals.coverage.error', 'Coverage information could not load.')}{' '}
          <button type="button" className="underline" onClick={() => void refetch()}>
            {t('common.retry', 'Retry')}
          </button>
        </p>
      ) : (
        <p>
          {data?.state === 'partial'
            ? t(
                'festivals.coverage.partial',
                'Import incomplete. Check the official programme for more sessions.',
              )
            : data?.state === 'not_found' && count === 0
              ? t(
                  'festivals.coverage.notFound',
                  'No programme found on the last check. Announcement status is unverified.',
                )
              : t(
                  'festivals.coverage.unverified',
                  'Programme completeness not verified. Check the official programme before planning.',
                )}
        </p>
      )}
      {data?.checked_at && (
        <p>
          {t('festivals.coverage.checked', 'Last checked: {{date}}', {
            date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
              new Date(data.checked_at),
            ),
          })}
        </p>
      )}
    </div>
  );
}
