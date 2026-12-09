import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { useMeta } from '@/hooks/useMeta';
import {
  formatChf,
  useApplyForMembership,
  useAssociationSettings,
  useMyMembership,
  type BeitragModus,
  type MembershipKategorie,
} from '@/hooks/useAssociationMembership';
import { ASSOCIATION_MEMBERSHIP_ENABLED } from '@/lib/featureFlags';

/**
 * /verein — portrait of Verein Querverbindung, the association behind Queer Guide.
 * The portrait is public; the join form (statutes Art. 4) appears only while the
 * membership flag is on.
 */
export default function Verein() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const settings = useAssociationSettings(ASSOCIATION_MEMBERSHIP_ENABLED);
  const mine = useMyMembership(ASSOCIATION_MEMBERSHIP_ENABLED && !!user);
  const apply = useApplyForMembership();

  const [kategorie, setKategorie] = useState<MembershipKategorie>('aktiv');
  const [modus, setModus] = useState<BeitragModus>('standard');
  const [orgName, setOrgName] = useState('');
  const [consent, setConsent] = useState(false);

  useMeta({
    title: t('verein.metaTitle', 'Verein Querverbindung — the association behind Queer Guide'),
    description: t(
      'verein.metaDescription',
      'Queer Guide is run by Verein Querverbindung, a non-commercial association under Swiss law based in the canton of Zurich.',
    ),
  });

  const s = settings.data;
  const fee = !s
    ? null
    : modus === 'erlassen'
      ? 0
      : modus === 'reduziert'
        ? s.fee_reduziert_cents
        : kategorie === 'aktiv'
          ? s.fee_aktiv_cents
          : s.fee_foerder_cents;

  const live = mine.data && ['pending', 'active', 'lapsed'].includes(mine.data.status);

  const submit = async () => {
    try {
      const res = await apply.mutateAsync({
        kategorie,
        beitrag_modus: modus,
        organisation_name: kategorie === 'foerder' && orgName.trim() ? orgName.trim() : undefined,
        consent_public_name: consent,
      });
      if (res.url) window.location.href = res.url;
      else
        toast.success(
          t('verein.waiverSent', 'Application sent. The board will decide on the fee waiver.'),
        );
    } catch {
      toast.error(t('verein.error', 'Something went wrong. Please try again.'));
    }
  };

  return (
    <PageContainer size="reading">
      <div className="flex flex-col gap-10">
        <header>
          <p className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('verein.eyebrow', 'The association behind Queer Guide')}
          </p>
          <h1 className="mt-2 font-display text-headline leading-tight md:text-display">
            Verein Querverbindung
          </h1>
          <p className="mt-4 text-body-lg text-muted-foreground">
            {t(
              'verein.intro',
              'Queer Guide is run by Verein Querverbindung, an association under Swiss law (Art. 60 ff. ZGB) based in the canton of Zurich. The association carries the platform and is responsible for running it.',
            )}
          </p>
        </header>

        <section className="flex flex-col gap-2">
          <h2 className="text-title font-bold">{t('verein.whyTitle', 'Why a separate name')}</h2>
          <p className="text-15 text-muted-foreground">
            {t(
              'verein.why',
              'Queer Guide is the platform and the brand. The legal entity carries a neutral name on purpose: a membership fee or a donation shows up on bank and card statements, and those statements should not out anyone. Statements read "QUERVERBINDUNG BEITRAG".',
            )}
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-title font-bold">{t('verein.orgTitle', 'How it is organised')}</h2>
          <ul className="flex flex-col gap-2 pl-4 text-15 text-muted-foreground">
            <li>
              {t(
                'verein.orgGv',
                'The general assembly is the highest body. Active members vote there; it can meet online and decide in writing or electronically.',
              )}
            </li>
            <li>
              {t(
                'verein.orgBoard',
                'The board runs the association, decides on fee reductions and waivers, and keeps the member register.',
              )}
            </li>
            <li>
              {t(
                'verein.orgMoney',
                'The association is funded by membership fees and donations. Queer Guide has no ads, no paywall and no premium tier.',
              )}
            </li>
          </ul>
        </section>

        {params.get('status') === 'success' && (
          <p role="status" className="rounded-container bg-card p-6">
            {t(
              'verein.paid',
              'Payment received. You are a member of Verein Querverbindung. The board can revoke a new admission within 30 days; the fee is then refunded in full.',
            )}
          </p>
        )}

        <section className="flex flex-col gap-4">
          <h2 className="text-title font-bold">{t('verein.categories', 'Membership')}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-container bg-card p-6">
              <p className="font-bold">{t('verein.aktiv', 'Active member')}</p>
              <p className="mt-2 text-15 text-muted-foreground">
                {t('verein.aktivText', 'Natural persons. Voting right at the general assembly.')}
              </p>
              {s && (
                <p className="mt-2 font-bold">
                  {formatChf(s.fee_aktiv_cents)} / {t('verein.year', 'year')}
                </p>
              )}
            </div>
            <div className="rounded-container bg-card p-6">
              <p className="font-bold">{t('verein.foerder', 'Supporting member')}</p>
              <p className="mt-2 text-15 text-muted-foreground">
                {t('verein.foerderText', 'Natural and legal persons. No voting right.')}
              </p>
              {s && (
                <p className="mt-2 font-bold">
                  {formatChf(s.fee_foerder_cents)} / {t('verein.year', 'year')}
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-title font-bold">{t('verein.privacyTitle', 'Privacy')}</h2>
          <p className="text-15 text-muted-foreground">
            {t(
              'verein.privacy',
              'The member register is confidential. No member list is published. Your name is shown only if you consent, and you can withdraw that consent at any time. The payment provider receives your email address only. Bank and card statements read "QUERVERBINDUNG BEITRAG", never "queer".',
            )}
          </p>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-title font-bold">{t('verein.applyTitle', 'Join')}</h2>
          {!ASSOCIATION_MEMBERSHIP_ENABLED ? (
            <p className="text-15 text-muted-foreground">
              {t(
                'verein.joinSoon',
                'Online membership opens soon. Until then you can support Queer Guide with a donation.',
              )}{' '}
              <LocalizedLink to="/donate" className="font-bold">
                {t('verein.donate', 'Donate')}
              </LocalizedLink>
            </p>
          ) : !user ? (
            <p>
              <LocalizedLink to="/auth?redirect=%2Fverein" className="font-bold">
                {t('verein.signIn', 'Sign in to apply')}
              </LocalizedLink>
            </p>
          ) : live ? (
            <p>
              {t('verein.already', 'You already have a membership.')}{' '}
              <LocalizedLink to="/settings/membership" className="font-bold">
                {t('verein.manage', 'Manage it in your settings')}
              </LocalizedLink>
            </p>
          ) : (
            <Card>
              <CardContent className="flex flex-col gap-6 p-6">
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-15 font-bold">
                    {t('verein.category', 'Category')}
                  </legend>
                  {(['aktiv', 'foerder'] as const).map((k) => (
                    <label key={k} className="flex min-h-11 items-center gap-2">
                      <input
                        type="radio"
                        name="kategorie"
                        value={k}
                        checked={kategorie === k}
                        onChange={() => setKategorie(k)}
                      />
                      {k === 'aktiv'
                        ? t('verein.aktiv', 'Active member')
                        : t('verein.foerder', 'Supporting member')}
                    </label>
                  ))}
                </fieldset>

                {kategorie === 'foerder' && (
                  <div>
                    <Label htmlFor="verein-org">
                      {t(
                        'verein.orgName',
                        'Organisation (optional, if you join as a legal person)',
                      )}
                    </Label>
                    <Input
                      id="verein-org"
                      maxLength={200}
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                )}

                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-15 font-bold">
                    {t('verein.fee', 'Annual fee')}
                  </legend>
                  {(['standard', 'reduziert', 'erlassen'] as const).map((m) => (
                    <label key={m} className="flex min-h-11 items-center gap-2">
                      <input
                        type="radio"
                        name="beitrag_modus"
                        value={m}
                        checked={modus === m}
                        onChange={() => setModus(m)}
                      />
                      {m === 'standard'
                        ? t('verein.feeStandard', 'Standard fee')
                        : m === 'reduziert'
                          ? t('verein.feeReduced', 'Reduced fee')
                          : t('verein.feeWaived', 'Request a waiver (the board decides)')}
                    </label>
                  ))}
                </fieldset>

                <label className="flex items-start gap-2">
                  <Checkbox
                    checked={consent}
                    onCheckedChange={(v) => setConsent(v === true)}
                    aria-describedby="verein-consent-hint"
                  />
                  <span>
                    {t('verein.consent', 'The association may name me as a member.')}
                    <span id="verein-consent-hint" className="block text-13 text-muted-foreground">
                      {t(
                        'verein.consentHint',
                        'Optional. Without it your membership stays confidential.',
                      )}
                    </span>
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-4">
                  <Button onClick={submit} disabled={apply.isPending || fee === null}>
                    {fee === 0
                      ? t('verein.submitWaiver', 'Send application')
                      : t('verein.submit', 'Apply and pay {{fee}} / year', {
                          fee: fee === null ? '' : formatChf(fee),
                        })}
                  </Button>
                  <p className="text-13 text-muted-foreground">
                    {t(
                      'verein.decisionHint',
                      'Membership starts with your first payment. The board can revoke a new admission within 30 days without giving reasons; you then get the fee back in full. You can resign at any time with effect at the end of the fiscal year.',
                    )}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </section>
      </div>
    </PageContainer>
  );
}
