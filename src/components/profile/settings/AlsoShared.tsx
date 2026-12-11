import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Share2 } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useBodyProfile } from '@/hooks/useBodyProfile';
import { useProfilePage } from '@/hooks/useProfilePage';
import { useMyIntimateProfile } from '@/hooks/useIntimateProfile';
import { useDatingMatchingSettings } from '@/hooks/useDatingMatching';

interface Row {
  id: string;
  label: string;
  state: string;
  to: string;
}

/**
 * Settings → Privacy: what else you share, set outside this page. The main
 * question above covers the profile itself; these four have their own switch
 * next to their data, so this is the one place that answers "what can other
 * people see right now" without opening every section.
 *
 * Read-only by design: a second switch here is how two places end up saying
 * different things. A row whose data has not loaded, or failed to, is left out
 * rather than shown with a guessed state.
 */
export function AlsoShared() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const body = useBodyProfile(user?.id).data;
  const page = useProfilePage(user?.id).data;
  const intimate = useMyIntimateProfile();
  const dating = useDatingMatchingSettings().data;

  const rows: Row[] = [];
  if (body !== undefined)
    rows.push({
      id: 'body',
      label: t('settings.alsoShared.body', { defaultValue: 'Body & sizes' }),
      state:
        body?.visibility === 'members'
          ? t('settings.alsoShared.members', { defaultValue: 'Members' })
          : t('settings.alsoShared.onlyMe', { defaultValue: 'Only me' }),
      to: '/settings/body',
    });
  if (page !== undefined)
    rows.push({
      id: 'link-page',
      label: t('settings.alsoShared.linkPage', { defaultValue: 'Link page' }),
      state: page?.public_page
        ? t('settings.alsoShared.anyoneWithLink', { defaultValue: 'Anyone with the link' })
        : t('settings.alsoShared.off', { defaultValue: 'Off' }),
      to: '/settings/profile',
    });
  if (intimate.isSuccess)
    rows.push({
      id: 'intimate',
      label: t('settings.alsoShared.intimate', { defaultValue: 'Intimate profile' }),
      state: !intimate.data
        ? t('settings.alsoShared.notSetUp', { defaultValue: 'Not set up' })
        : intimate.data.opted_in_at
          ? t('settings.alsoShared.optedInAdults', { defaultValue: 'Opted-in 18+ members' })
          : t('settings.alsoShared.hidden', { defaultValue: 'Hidden' }),
      to: '/settings/dating',
    });
  if (dating !== undefined)
    rows.push({
      id: 'dating',
      label: t('settings.alsoShared.dating', { defaultValue: 'Dating discovery' }),
      state: dating?.dating_enabled
        ? t('settings.alsoShared.optedInMembers', { defaultValue: 'Members who also opted in' })
        : t('settings.alsoShared.hidden', { defaultValue: 'Hidden' }),
      to: '/settings/dating',
    });

  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle icon={Share2}>
          {t('settings.alsoShared.title', { defaultValue: 'Also shared' })}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('settings.alsoShared.description', {
            defaultValue: 'Set next to their own details, outside this page.',
          })}
        </p>
      </CardHeader>
      <CardContent>
        <dl className="flex flex-col divide-y divide-border">
          {rows.map((row) => (
            <div
              key={row.id}
              data-testid={`also-shared-${row.id}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
            >
              <dt className="text-sm font-medium">{row.label}</dt>
              <dd className="flex items-baseline gap-4 text-sm">
                <span className="text-muted-foreground">{row.state}</span>
                <LocalizedLink to={row.to} className="underline underline-offset-4">
                  {t('settings.alsoShared.change', {
                    defaultValue: 'Change',
                  })}
                  <span className="sr-only">: {row.label}</span>
                </LocalizedLink>
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
