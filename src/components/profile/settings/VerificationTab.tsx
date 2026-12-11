import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Award, CheckCircle2, Circle, Link2, ShieldCheck } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { readAccounts } from '@/lib/socialAccounts';
import { SectionErrorFallback } from '@/components/error/ErrorBoundary';
import { OptimizedLoader } from '@/components/loading/OptimizedLoader';
import {
  checksForLevel,
  useMyAuthenticity,
  type AuthenticityCheck,
  type AuthenticityLevel,
} from '@/hooks/useMyAuthenticity';

function countVerifiedSocial(accounts: unknown): number {
  return readAccounts(accounts).filter((a) => a.verified && a.verified !== 'unverified').length;
}

function CheckRow({ check }: { check: AuthenticityCheck }) {
  const { t } = useTranslation();
  const checkLabel: Record<string, string> = {
    email_confirmed: t('settings.verification.check.email_confirmed', 'Email address confirmed'),
    account_days: t('settings.verification.check.account_days', 'Days since you joined'),
    active_days: t('settings.verification.check.active_days', 'Active days in the last 180 days'),
    vouches: t('settings.verification.check.vouches', 'Members who vouch for you'),
    activity_points: t('settings.verification.check.activity_points', 'Activity points'),
    circles: t('settings.verification.check.circles', 'Independent circles among them'),
    verified_actions: t(
      'settings.verification.check.verified_actions',
      'Verified actions (on-site check-ins, approved submissions)',
    ),
  };
  const Icon = check.met ? CheckCircle2 : Circle;
  const value =
    typeof check.current === 'boolean'
      ? check.current
        ? t('settings.verification.yes', 'Yes')
        : t('settings.verification.no', 'Not yet')
      : check.met
        ? t('settings.verification.atLeast', '{{current}} (min. {{required}})', {
            current: check.current,
            required: check.required,
          })
        : t('settings.verification.progress', '{{current}} of {{required}}', {
            current: check.current,
            required: check.required,
          });
  return (
    <li className="flex items-start gap-2.5 py-2">
      <Icon
        size={18}
        aria-hidden
        className={
          check.met ? 'mt-0.5 shrink-0 text-foreground' : 'mt-0.5 shrink-0 text-muted-foreground'
        }
      />
      <span className="min-w-0 flex-1">
        {checkLabel[check.key] ?? check.label}
        <span className="sr-only">
          {check.met
            ? t('settings.verification.met', '(met)')
            : t('settings.verification.open', '(not met yet)')}
        </span>
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground">{value}</span>
    </li>
  );
}

/** Settings → Your account (/settings/data): the member's own authenticity level and what it rests on. */
export function VerificationTab({ socialAccounts }: { socialAccounts?: unknown }) {
  const { t, i18n } = useTranslation();
  const levelName = [
    t('settings.verification.level.0', 'New'),
    t('settings.verification.level.1', 'Confirmed'),
    t('settings.verification.level.2', 'Established'),
    t('settings.verification.level.3', 'Trusted'),
  ];
  const levelMeaning = [
    t(
      'settings.verification.meaning.0',
      'Your account is new. Nothing is limited by this; the level grows as you use queer.guide.',
    ),
    t(
      'settings.verification.meaning.1',
      'Your email is confirmed and you have been active for a while.',
    ),
    t(
      'settings.verification.meaning.2',
      'Other members vouch for you and you take part regularly.',
    ),
    t(
      'settings.verification.meaning.3',
      'Several independent circles vouch for you, and you have verified on-site activity.',
    ),
  ];
  const { data, isLoading, error, refetch } = useMyAuthenticity();

  if (isLoading) return <OptimizedLoader type="profile" />;
  if (error) return <SectionErrorFallback message={error.message} onRetry={() => void refetch()} />;
  if (!data) {
    return (
      <p className="text-muted-foreground">
        {t('settings.verification.none', 'No status yet. Check back after your first visit.')}
      </p>
    );
  }

  const level = data.level;
  const next = level < 3 ? ((level + 1) as AuthenticityLevel) : null;
  const nextChecks = next ? checksForLevel(data, next) : [];
  const vouchesNeeded = nextChecks.some((c) => c.key === 'vouches' && !c.met);
  const verifiedSocial = countVerifiedSocial(socialAccounts);
  const since = data.level_since
    ? new Date(data.level_since).toLocaleDateString(i18n.language, { dateStyle: 'medium' })
    : null;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle id="verification-level" icon={ShieldCheck}>
            {t('settings.verification.levelTitle', 'Your authenticity level')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <section aria-labelledby="verification-level" className="flex flex-col gap-2">
            <p className="font-display text-headline leading-none">
              {t('settings.verification.levelValue', {
                defaultValue: 'Level {{level}} of 3',
                level,
              })}
              <span className="ml-2 font-sans text-title font-bold">· {levelName[level]}</span>
            </p>
            <p className="text-13 text-muted-foreground">{levelMeaning[level]}</p>
            {since && level > 0 && (
              <p className="text-13 text-muted-foreground">
                {t('settings.verification.since', {
                  defaultValue: 'At this level since {{date}}.',
                  date: since,
                })}
              </p>
            )}
            <p className="text-13 text-muted-foreground">
              {t(
                'settings.verification.privacy',
                'Only you see this. Other members do not see your level.',
              )}
            </p>
          </section>
        </CardContent>
      </Card>

      {next && (
        <Card>
          <CardHeader>
            <CardTitle id="verification-next">
              {t('settings.verification.nextTitle', {
                defaultValue: 'Next: level {{level}}',
                level: next,
              })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul aria-labelledby="verification-next" className="divide-y divide-border">
              {nextChecks.map((c) => (
                <CheckRow key={c.key} check={c} />
              ))}
            </ul>
            {vouchesNeeded && (
              <p className="mt-4 text-13 text-muted-foreground">
                {t(
                  'settings.verification.vouchNote',
                  'Vouches come from friends at level 2 or higher. Vouching is not yet possible in the app.',
                )}
              </p>
            )}
            <p className="mt-4 text-13 text-muted-foreground">
              {t(
                'settings.verification.recompute',
                'The checks above are current. Your level itself is updated regularly, so it can take a day to follow.',
              )}
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle icon={Link2}>
            {t('settings.verification.socialTitle', 'Linked accounts')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p>
            {t('settings.verification.socialCount', {
              defaultValue: '{{count}} verified linked accounts',
              count: verifiedSocial,
            })}
          </p>
          <LocalizedLink to="/settings/profile" className="text-13 underline underline-offset-4">
            {t('settings.verification.socialLink', 'Verify a linked account in your profile')}
          </LocalizedLink>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle icon={Award}>
            {t('settings.verification.tierTitle', 'Contribution tier')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-13 text-muted-foreground">
            {t(
              'settings.verification.tierText',
              'Separate from authenticity: your tier grows with accepted submissions and validated safety reports. It is shown on your profile.',
            )}
          </p>
          <LocalizedLink to="/hub/progress" className="text-13 underline underline-offset-4">
            {t('settings.verification.tierLink', 'See your tier progress')}
          </LocalizedLink>
        </CardContent>
      </Card>
    </>
  );
}
