import { Button } from '@/components/ui/button';
import { Cookie } from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { OPEN_COOKIE_PREFERENCES_EVENT } from '@/lib/analyticsConsent';
import { useTranslation } from 'react-i18next';

/** Cookie consent, otherwise only reachable from the footer. Adult content lives in Moderation. */
export function ContentConsentSettings() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle icon={Cookie}>
          {t('settings.contentConsent.title', { defaultValue: 'Cookies' })}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col">
        <div className="flex items-center justify-between gap-4 py-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium">
              {t('settings.contentConsent.label', { defaultValue: 'Cookies & analytics' })}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('settings.contentConsent.description', {
                defaultValue: 'What this browser may store and measure.',
              })}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_PREFERENCES_EVENT))}
          >
            {t('settings.contentConsent.manage', { defaultValue: 'Manage' })}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
