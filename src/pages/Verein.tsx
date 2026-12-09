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
import NotFound from '@/pages/NotFound';

/** /verein — join the Queer Guide association (Art. 4 of the statutes). */
export default function Verein() {
  if (!ASSOCIATION_MEMBERSHIP_ENABLED) return <NotFound />;
  return <VereinPage />;
}

function VereinPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const settings = useAssociationSettings();
  const mine = useMyMembership(!!user);
  const apply = useApplyForMembership();

  const [kategorie, setKategorie] = useState<MembershipKategorie>('aktiv');
  const [modus, setModus] = useState<BeitragModus>('standard');
  const [orgName, setOrgName] = useState('');
  const [consent, setConsent] = useState(false);

  useMeta({ title: t('verein.title', 'Join the association'), noIndex: true });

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
            {t('verein.eyebrow', 'Association')}
          </p>
          <h1 className="mt-2 font-display text-headline leading-tight md:text-display">
            {t('verein.title', 'Join the association')}
          </h1>
          <p className="mt-4 text-body-lg text-muted-foreground">
            {t(
              'verein.intro',
              'Queer Guide is run by an association under Swiss law (Art. 60 ff. ZGB), based in the canton of Zurich. Members carry the platform and, as active members, vote at the general assembly.',
            )}
          </p>
        </header>

        {params.get('status') === 'success' && (
          <p role="status" className="rounded-container bg-card p-6">
            {t(
              'verein.paid',
              'Payment received. Your application is with the board; you will see the decision in your settings.',
            )}
          </p>
        )}

        <section className="flex flex-col gap-4">
          <h2 className="text-title font-bold">{t('verein.categories', 'Categories')}</h2>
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
              'The member register is confidential. No member list is published. Your name is shown only if you consent, and you can withdraw that consent at any time. The payment provider receives your email address only; the payment reads "QG Verein Beitrag".',
            )}
          </p>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-title font-bold">{t('verein.applyTitle', 'Apply')}</h2>
          {!user ? (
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
                      'The board decides on admission. You can resign at any time with effect at the end of the fiscal year.',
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
