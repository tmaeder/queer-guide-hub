import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Siren } from '@/components/icons';
import { SosContactList } from '@/components/safety/SosContactList';
import { SosQuickGuide } from '@/components/safety/SosQuickGuide';
import { cn } from '@/lib/utils';

/** Who an SOS reaches: its own settings section, and on the friends page.
 * `titled={false}` where the page already names it. */
export function SosContactsSettings({ titled = true }: { titled?: boolean }) {
  const { t } = useTranslation();
  return (
    <Card>
      {titled && (
        <CardHeader>
          <CardTitle icon={Siren}>{t('sos.contacts.title', 'SOS contacts')}</CardTitle>
        </CardHeader>
      )}
      <CardContent className={cn('flex flex-col gap-6', !titled && 'pt-6')}>
        <SosQuickGuide />
        <SosContactList />
      </CardContent>
    </Card>
  );
}
