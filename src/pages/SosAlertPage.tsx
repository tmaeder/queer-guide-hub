import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CrisisBar } from '@/components/help/CrisisBar';
import { AuthGate } from '@/components/layout/AuthGate';
import { PageContainer } from '@/components/layout/PageContainer';
import { EntityMap } from '@/components/map/EntityMap';
import { StartConversationButton } from '@/components/messaging/StartConversationButton';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/EmptyState';
import { useAuth } from '@/hooks/useAuth';
import { useGeoCountry } from '@/hooks/useGeoCountry';
import { useMeta } from '@/hooks/useMeta';
import { useSosAlert, type SosAlert } from '@/hooks/useSosAlert';

function AlertBody({ alert }: { alert: SosAlert }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const mine = alert.sender_id === user?.id;
  const name = alert.senderName || t('common.unknown', 'Unknown');
  const sentAt = new Date(alert.created_at).toLocaleString(i18n.language, {
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const { lat, lng } = alert;

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-display leading-none">
          {mine
            ? t('sos.alert.mine', 'Your SOS')
            : t('sos.alert.needsHelp', { name, defaultValue: '{{name}} needs help' })}
        </h1>
        <p className="text-body-lg">
          <time dateTime={alert.created_at}>
            {t('sos.alert.sentAt', { time: sentAt, defaultValue: 'Sent {{time}}' })}
          </time>
        </p>
      </header>
      {!mine && (
        <div className="flex flex-wrap gap-2">
          <StartConversationButton userId={alert.sender_id} userName={name} />
          <Button asChild variant="outline">
            <LocalizedLink to={`/user/${alert.sender_id}`}>
              {t('sos.alert.profile', 'Open profile')}
            </LocalizedLink>
          </Button>
        </div>
      )}
      <section aria-labelledby="sos-location" className="flex flex-col gap-4">
        <h2 id="sos-location" className="text-headline">
          {t('sos.alert.location', 'Location')}
        </h2>
        {lat == null || lng == null ? (
          <p className="text-body-lg">
            {alert.location_deleted_at
              ? t('sos.alert.locationDeleted', 'The location was deleted after 7 days.')
              : t('sos.alert.noLocation', 'No location was shared with this SOS.')}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {t(
                'sos.alert.locationNote',
                'This is where the SOS was sent from. It does not update.',
              )}
            </p>
            {/* Coordinates as text first: they can be read out on a call, and
                they are there even if the map does not load. */}
            <p className="select-all text-title tabular-nums">
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </p>
            {alert.accuracy != null && (
              <p className="text-sm text-muted-foreground">
                {t('sos.alert.accuracy', {
                  meters: Math.round(alert.accuracy),
                  defaultValue: 'Accurate to about {{meters}} m',
                })}
              </p>
            )}
            <EntityMap
              center={[lng, lat]}
              zoom={15}
              height={320}
              markers={[{ id: alert.id, lat, lng, name, primary: true }]}
              className="w-full"
            />
            <Button asChild className="self-start">
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('sos.alert.directions', 'Directions in Google Maps')}
              </a>
            </Button>
          </>
        )}
      </section>
    </>
  );
}

/** /sos/:alertId: what a push or inbox alert opens. Static, like /help. */
export default function SosAlertPage() {
  const { t } = useTranslation();
  const { alertId } = useParams();
  const { country } = useGeoCountry();
  const { data: alert, isLoading, isError, refetch } = useSosAlert(alertId);
  // The tab title and history entry stay neutral.
  useMeta({ title: t('sos.alert.pageTitle', 'Urgent message'), noIndex: true });

  return (
    <AuthGate
      title={t('sos.alert.pageTitle', 'Urgent message')}
      description={t('sos.alert.gate', 'Sign in to read it.')}
    >
      <PageContainer size="reading">
        <div className="flex flex-col gap-8">
          <CrisisBar country={country} />
          {isError ? (
            <ErrorState
              title={t('sos.alert.loadFailed', 'Could not load this SOS.')}
              onRetry={() => void refetch()}
            />
          ) : isLoading ? (
            <TrackLoader label={t('sos.alert.loading', 'Loading SOS')} />
          ) : alert ? (
            <AlertBody alert={alert} />
          ) : (
            <h1 className="text-headline">
              {t('sos.alert.gone', 'This SOS is not available to you.')}
            </h1>
          )}
          <LocalizedLink to="/sos?for=contact" className="self-start underline">
            {t('sos.howItWorks', 'How SOS works')}
          </LocalizedLink>
        </div>
      </PageContainer>
    </AuthGate>
  );
}
