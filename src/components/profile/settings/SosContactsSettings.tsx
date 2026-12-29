import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Siren } from '@/components/icons';
import { SosContactList } from '@/components/safety/SosContactList';
import { useSosCount } from '@/hooks/useSosCount';

/** Who an SOS reaches: in Settings → Security and on the friends page. */
export function SosContactsSettings() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const ref = useRef<HTMLDivElement>(null);
  const { ready } = useSosCount();

  const wanted = params.get('field') === 'sos';
  useEffect(() => {
    if (wanted && ready) ref.current?.scrollIntoView?.({ block: 'start' });
  }, [wanted, ready]);

  return (
    <Card ref={ref} className="scroll-mt-28">
      <CardHeader>
        <CardTitle icon={Siren}>{t('sos.contacts.title', 'SOS contacts')}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(
            'sos.contacts.description',
            'Who is alerted when you send an SOS. They get an alert on Queer Guide, with your location if your device shares it.',
          )}{' '}
          <LocalizedLink to="/sos" className="underline">
            {t('sos.howItWorks', 'How SOS works')}
          </LocalizedLink>
        </p>
      </CardHeader>
      <CardContent>
        <SosContactList />
      </CardContent>
    </Card>
  );
}
