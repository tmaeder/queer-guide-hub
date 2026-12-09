import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Ban,
  CalendarCheck,
  Check,
  Globe,
  Handshake,
  Landmark,
  MessagesSquare,
  ShieldCheck,
} from '@/components/icons';
import { EditorialHero } from '@/components/editorial/EditorialHero';
import { ImageTile } from '@/components/editorial/ImageTile';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useMeta } from '@/hooks/useMeta';
import {
  formatChf,
  useApplyForMembership,
  useConfirmMembershipPayment,
  useAssociationSettings,
  useMyMembership,
  useOrganisationSuggestions,
  type BeitragModus,
  type MembershipKategorie,
  type OrganisationSuggestion,
} from '@/hooks/useAssociationMembership';
import { EDITORIAL_IMAGES } from '@/lib/editorialImages';
import { ASSOCIATION_MEMBERSHIP_ENABLED } from '@/lib/featureFlags';
import { cn } from '@/lib/utils';

const IMAGES = EDITORIAL_IMAGES.verein;

/**
 * A visitor without an account fills in the membership form first, then signs up.
 * Their choices wait here (this browser only, one day) so that after sign-up and
 * onboarding they land back on /verein one click away from payment.
 */
const INTENT_KEY = 'qv-membership-intent';
const JOIN_RETURN = '/verein?continue=1#join';
type MembershipIntent = {
  kategorie: MembershipKategorie;
  modus: Exclude<BeitragModus, 'erlassen'>;
  orgName: string;
  /** An existing organisation record the supporting member chose from the suggestions. */
  orgId?: string;
  /** Supporting members: their chosen annual amount in CHF. */
  amountChf?: number;
  consent: boolean;
  at: number;
};
function readIntent(): MembershipIntent | null {
  try {
    const raw = localStorage.getItem(INTENT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as MembershipIntent;
    if (Date.now() - v.at > 86_400_000) return null;
    if (v.kategorie !== 'aktiv' && v.kategorie !== 'foerder') return null;
    if (v.modus !== 'standard' && v.modus !== 'reduziert') return null;
    return v;
  } catch {
    return null;
  }
}
function writeIntent(v: MembershipIntent | null) {
  try {
    if (v) localStorage.setItem(INTENT_KEY, JSON.stringify(v));
    else localStorage.removeItem(INTENT_KEY);
  } catch {
    // storage unavailable: the visitor simply chooses again after sign-up
  }
}

/**
 * /verein — portrait of Verein Querverbindung, the association behind Queer Guide.
 * The portrait is public; the join form (statutes Art. 4) appears only while the
 * membership flag is on.
 */
export default function Verein() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const settings = useAssociationSettings();
  const s = settings.data;

  useMeta({
    title: t('verein.metaTitle', 'Verein Querverbindung — the association behind Queer Guide'),
    description: t(
      'verein.metaDescription',
      'Queer Guide is run by Verein Querverbindung, a non-commercial association under Swiss law based in the canton of Zurich.',
    ),
  });

  const organisation = [
    {
      icon: MessagesSquare,
      image: IMAGES.extras?.[0],
      title: t('verein.orgGvTitle', 'General assembly'),
      text: t(
        'verein.orgGv',
        'The highest body. Active members vote here. It can meet online and decide in writing or electronically.',
      ),
    },
    {
      icon: Landmark,
      image: IMAGES.extras?.[1],
      title: t('verein.orgBoardTitle', 'Board'),
      text: t(
        'verein.orgBoard',
        'Runs the association, can revoke a new admission within 30 days, and keeps the member register.',
      ),
    },
    {
      icon: Handshake,
      image: IMAGES.extras?.[2],
      title: t('verein.orgMoneyTitle', 'Members and donors'),
      text: t(
        'verein.orgMoney',
        'Membership fees and donations fund the platform. No ads, no paywall, no premium tier.',
      ),
    },
  ];

  const reasons = [
    {
      icon: CalendarCheck,
      title: t('verein.why1Title', 'Income we can plan with'),
      text: t(
        'verein.why1',
        'A donation comes when someone thinks of us. A membership fee comes every year, so servers, maps and data can be paid for months ahead.',
      ),
    },
    {
      icon: Ban,
      title: t('verein.why2Title', 'No investors, no ads'),
      text: t(
        'verein.why2',
        'Funded by its members, Queer Guide does not need to sell attention or a seat at the table. Nobody pays to be listed or to steer the roadmap.',
      ),
    },
    {
      icon: Globe,
      title: t('verein.why3Title', 'Free for everyone else'),
      text: t(
        'verein.why3',
        'Your fee keeps venues, events, and rights and safety information free — including for people in countries where being out is dangerous and paying is not an option.',
      ),
    },
    {
      icon: MessagesSquare,
      title: t('verein.why4Title', 'A say in where it goes'),
      text: t(
        'verein.why4',
        "Active members vote at the general assembly, the association's highest body. The platform answers to the people who use it.",
      ),
    },
  ];

  return (
    <PageContainer>
      <div className="flex flex-col gap-16 md:gap-24">
        <EditorialHero
          eyebrow={t('verein.eyebrow', 'The association behind Queer Guide')}
          title="Verein Querverbindung"
          subtitle={t(
            'verein.intro',
            'Queer Guide is run by Verein Querverbindung, an association under Swiss law (Art. 60 ff. ZGB) based in the canton of Zurich. The association carries the platform and is responsible for running it.',
          )}
          image={IMAGES.hero}
          imagePosition="cover"
          height="lg"
        >
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {[
              t('verein.factLegal', 'Association, Art. 60 ff. ZGB'),
              t('verein.factSeat', 'Seat: canton of Zurich'),
              t('verein.factNonprofit', 'Non-commercial'),
            ].map((fact) => (
              <li
                key={fact}
                className="rounded-badge bg-white/15 px-2 py-1 text-13 font-bold text-white"
              >
                {fact}
              </li>
            ))}
          </ul>
        </EditorialHero>

        {params.get('status') === 'success' && (
          <PaymentReturn sessionId={params.get('session_id')} />
        )}

        <section className="flex flex-col gap-8">
          <h2 className="font-display text-headline md:text-display">
            {t('verein.orgTitle', 'How it is organised')}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {organisation.map((item) =>
              item.image ? (
                <ImageTile
                  key={item.title}
                  image={item.image}
                  Icon={item.icon}
                  title={item.title}
                  description={item.text}
                />
              ) : (
                <div key={item.title} className="rounded-container bg-card p-6 md:p-8">
                  <p className="font-bold text-body-lg">{item.title}</p>
                  <p className="mt-2 text-15 text-muted-foreground">{item.text}</p>
                </div>
              ),
            )}
          </div>
        </section>

        <section className="flex flex-col gap-8">
          <div>
            <h2 className="font-display text-headline md:text-display">
              {t('verein.whyJoinTitle', 'Why your membership matters')}
            </h2>
            <p className="mt-4 max-w-prose text-body-lg leading-[1.6] text-muted-foreground">
              {t(
                'verein.whyJoinIntro',
                'Queer Guide is free to use and stays that way. That only works if the people who rely on it also carry it.',
              )}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {reasons.map((r) => (
              <div key={r.title} className="flex gap-4 rounded-container bg-card p-6 md:p-8">
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-full border border-track-ring bg-track-pink text-track-ring"
                >
                  <r.icon size={18} />
                </span>
                <div>
                  <p className="font-bold text-body-lg">{r.title}</p>
                  <p className="mt-2 text-15 leading-[1.6] text-muted-foreground">{r.text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-8">
          <h2 className="font-display text-headline md:text-display">
            {t('verein.categories', 'Membership')}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <CategoryCard
              title={t('verein.aktiv', 'Active member')}
              fee={s ? formatChf(s.fee_aktiv_cents) : null}
              perYear={t('verein.perYear', 'per year')}
              points={[
                t('verein.aktivWho', 'For natural persons'),
                t('verein.aktivVote', 'Votes at the general assembly'),
              ]}
            />
            <CategoryCard
              title={t('verein.foerder', 'Supporting member')}
              prefix={t('verein.from', 'from')}
              fee={s ? formatChf(s.fee_foerder_cents) : null}
              perYear={t('verein.perYear', 'per year')}
              points={[
                t('verein.foerderWho', 'For natural and legal persons'),
                t('verein.foerderVote', 'No voting right'),
              ]}
            />
          </div>
          {s && (
            <p className="text-15 text-muted-foreground">
              {t(
                'verein.reducedNote',
                'Active members on a low income pay a reduced fee of {{fee}} per year. Supporting members choose their own amount.',
                { fee: formatChf(s.fee_reduziert_cents) },
              )}
            </p>
          )}

          <ol className="m-0 grid list-none gap-4 p-0 md:grid-cols-3">
            {[
              t(
                'verein.step1',
                'Choose your membership, create your account (or sign in) and pay the first annual fee. With the payment you are a member.',
              ),
              t(
                'verein.step2',
                'Within 30 days the board can revoke a new admission without giving reasons. You then get the fee back in full.',
              ),
              t(
                'verein.step3',
                'You can resign at any time. The membership ends with the fiscal year.',
              ),
            ].map((text, i) => (
              <li key={text} className="flex gap-4 rounded-container bg-card p-6">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full border border-track-ring bg-track-yellow text-13 font-bold text-track-ring"
                >
                  {i + 1}
                </span>
                <p className="text-15">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="flex flex-col gap-8">
          <h2 className="font-display text-headline md:text-display">
            {t('verein.privacyTitle', 'Privacy')}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-4 rounded-container bg-card p-6 md:p-8">
              <p className="flex items-center gap-2 font-bold text-body-lg">
                <ShieldCheck size={20} aria-hidden="true" />
                {t('verein.privacyCardTitle', 'Your membership stays private')}
              </p>
              <ul className="m-0 flex list-none flex-col gap-4 p-0">
                {[
                  t(
                    'verein.privacy1',
                    'The member register is confidential. No member list is published.',
                  ),
                  t(
                    'verein.privacy2',
                    'Your name is shown only if you consent, and you can withdraw that consent at any time.',
                  ),
                  t(
                    'verein.privacy3',
                    'The payment provider receives your email address only — no name, no category.',
                  ),
                ].map((text) => (
                  <li key={text} className="flex gap-2 text-15">
                    <Check size={16} aria-hidden="true" className="mt-1 shrink-0" />
                    {text}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-4 rounded-container bg-card p-6 md:p-8">
              <p className="font-bold text-body-lg">
                {t('verein.whyTitle', 'Why a separate name')}
              </p>
              <p className="text-15 text-muted-foreground">
                {t(
                  'verein.why',
                  'Queer Guide is the brand; the association carries a neutral name so that a bank or card statement never outs anyone.',
                )}
              </p>
              <StatementPreview
                caption={t('verein.statementCaption', 'What your bank statement shows')}
              />
            </div>
          </div>
        </section>

        <JoinSection fee={s} />
      </div>
    </PageContainer>
  );
}

function StatementPreview({ caption }: { caption: string }) {
  const rows: [string, string, string, boolean][] = [
    ['12.03.', 'COOP ZUERICH', '-23.40', false],
    ['14.03.', 'QUERVERBINDUNG BEITRAG', '-50.00', true],
    ['15.03.', 'SBB CFF FFS', '-8.80', false],
  ];
  return (
    <figure className="m-0 mt-auto flex flex-col gap-2">
      <div
        aria-hidden="true"
        className="grid grid-cols-[auto_1fr_auto] gap-x-4 rounded-element bg-background px-4 py-2 font-mono text-13"
      >
        {rows.map(([date, text, amount, mine]) => (
          <div
            key={date}
            className={cn(
              'col-span-3 grid grid-cols-subgrid py-2',
              mine ? 'font-bold text-foreground' : 'text-muted-foreground',
            )}
          >
            <span>{date}</span>
            <span>{text}</span>
            <span className="text-right">{amount}</span>
          </div>
        ))}
      </div>
      <figcaption className="text-13 text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

function CategoryCard({
  title,
  prefix,
  fee,
  perYear,
  points,
}: {
  title: string;
  /** Small word before the amount, e.g. "from". */
  prefix?: string;
  fee: string | null;
  perYear: string;
  points: string[];
}) {
  return (
    <div className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft md:p-8">
      <p className="text-title font-bold">{title}</p>
      {fee && (
        <p>
          {prefix && <span className="text-15 text-muted-foreground">{prefix} </span>}
          <span className="font-display text-display">{fee}</span>{' '}
          <span className="text-15 text-muted-foreground">{perYear}</span>
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {points.map((p) => (
          <li key={p} className="flex items-center gap-2 text-15">
            <Check size={16} aria-hidden="true" />
            {p}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A radio option drawn as a selectable tile; the native input keeps keyboard and AT behaviour. */
function OptionTile({
  name,
  value,
  checked,
  onChange,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-2 rounded-element border border-input px-4 py-2 text-15',
        'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
        checked && 'border-foreground bg-foreground text-background',
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="sr-only"
      />
      {checked && <Check size={16} aria-hidden="true" />}
      {children}
    </label>
  );
}

function JoinSection({
  fee: settings,
}: {
  fee: ReturnType<typeof useAssociationSettings>['data'];
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const [params] = useSearchParams();
  const mine = useMyMembership(ASSOCIATION_MEMBERSHIP_ENABLED && !!user);
  const apply = useApplyForMembership();
  const [intent] = useState(readIntent);
  const [kategorie, setKategorie] = useState<MembershipKategorie>(intent?.kategorie ?? 'aktiv');
  // Every membership is tied to an account and a paid fee: no waiver option online.
  const [modus, setModus] = useState<Exclude<BeitragModus, 'erlassen'>>(
    intent?.modus ?? 'standard',
  );
  const [orgName, setOrgName] = useState(intent?.orgName ?? '');
  const [orgId, setOrgId] = useState<string | null>(intent?.orgId ?? null);
  const [consent, setConsent] = useState(intent?.consent ?? false);
  // Supporting members choose their amount (whole francs, at least the minimum).
  const [amountChf, setAmountChf] = useState<string>(
    intent?.amountChf ? String(intent.amountChf) : '',
  );
  const resumed = !!user && !!intent && params.get('continue') === '1';

  const s = settings;
  const minSupportChf = s ? s.fee_foerder_cents / 100 : null;
  const chosenChf = Number(amountChf);
  const supportValid =
    kategorie !== 'foerder' ||
    amountChf === '' ||
    (Number.isInteger(chosenChf) &&
      minSupportChf !== null &&
      chosenChf >= minSupportChf &&
      chosenChf <= 10000);
  const fee = !s
    ? null
    : kategorie === 'foerder'
      ? amountChf !== '' && supportValid
        ? chosenChf * 100
        : s.fee_foerder_cents
      : modus === 'reduziert'
        ? s.fee_reduziert_cents
        : s.fee_aktiv_cents;
  const intentNow = (): MembershipIntent => ({
    kategorie,
    modus: kategorie === 'foerder' ? 'standard' : modus,
    orgName,
    orgId: kategorie === 'foerder' ? (orgId ?? undefined) : undefined,
    consent,
    amountChf: kategorie === 'foerder' && fee ? fee / 100 : undefined,
    at: Date.now(),
  });
  const live = mine.data && ['pending', 'active', 'lapsed'].includes(mine.data.status);

  const submit = async () => {
    if (!user) {
      // Account first: keep the choices, go through sign-up, come back here to pay.
      writeIntent(intentNow());
      navigate(`/auth?mode=signup&redirect=${encodeURIComponent(JOIN_RETURN)}`);
      return;
    }
    try {
      const res = await apply.mutateAsync({
        kategorie,
        beitrag_modus: kategorie === 'foerder' ? 'standard' : modus,
        amount_cents: kategorie === 'foerder' && fee ? fee : undefined,
        organization_id: kategorie === 'foerder' && orgId ? orgId : undefined,
        organisation_name: kategorie === 'foerder' && orgName.trim() ? orgName.trim() : undefined,
        consent_public_name: consent,
      });
      if (!res.url) throw new Error('no checkout');
      writeIntent(null);
      window.location.href = res.url;
    } catch {
      toast.error(t('verein.error', 'Something went wrong. Please try again.'));
    }
  };

  return (
    <section id="join" className="flex flex-col gap-8 scroll-mt-24">
      <h2 className="font-display text-headline md:text-display">
        {t('verein.applyTitle', 'Join')}
      </h2>
      {!ASSOCIATION_MEMBERSHIP_ENABLED ? (
        <div className="flex flex-col items-start gap-4 rounded-container bg-card p-6 md:p-10">
          <p className="max-w-prose text-body-lg">
            {t(
              'verein.joinSoon',
              'Online membership opens soon. You join with your Queer Guide account and pay the annual fee online.',
            )}
          </p>
          {!user && (
            <Button asChild>
              <LocalizedLink to="/auth?mode=signup&redirect=%2Fverein%23join">
                {t('verein.createAccount', 'Create your account')}
              </LocalizedLink>
            </Button>
          )}
        </div>
      ) : live ? (
        <div className="flex flex-col items-start gap-4 rounded-container bg-card p-6 md:p-10">
          <p className="text-body-lg">{t('verein.already', 'You already have a membership.')}</p>
          <Button asChild variant="outline">
            <LocalizedLink to="/settings/membership">
              {t('verein.manage', 'Manage it in your settings')}
            </LocalizedLink>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {resumed && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-container bg-card p-4 text-15"
            >
              <Check size={16} aria-hidden="true" className="mt-1 shrink-0" />
              {t(
                'verein.resumed',
                'Your account is ready. Check your choices and continue to payment.',
              )}
            </p>
          )}
          <div className="grid gap-8 rounded-container bg-card p-6 shadow-soft md:p-10 lg:grid-cols-[1fr_minmax(0,20rem)]">
            <div className="flex flex-col gap-8">
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-2 text-15 font-bold">
                  {t('verein.category', 'Category')}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {(['aktiv', 'foerder'] as const).map((k) => (
                    <OptionTile
                      key={k}
                      name="kategorie"
                      value={k}
                      checked={kategorie === k}
                      onChange={() => setKategorie(k)}
                    >
                      {k === 'aktiv'
                        ? t('verein.aktiv', 'Active member')
                        : t('verein.foerder', 'Supporting member')}
                    </OptionTile>
                  ))}
                </div>
              </fieldset>

              {kategorie === 'foerder' && (
                <OrganisationField
                  name={orgName}
                  linkedId={orgId}
                  onType={(v) => {
                    setOrgName(v);
                    setOrgId(null);
                  }}
                  onPick={(o) => {
                    setOrgName(o.title);
                    setOrgId(o.id);
                  }}
                />
              )}

              {kategorie === 'foerder' ? (
                <div className="max-w-form">
                  <Label htmlFor="verein-amount" className="text-15 font-bold">
                    {t('verein.amountLabel', 'Your annual amount (CHF)')}
                  </Label>
                  <Input
                    id="verein-amount"
                    type="number"
                    inputMode="numeric"
                    min={minSupportChf ?? undefined}
                    max={10000}
                    step={1}
                    placeholder={minSupportChf ? String(minSupportChf) : undefined}
                    value={amountChf}
                    onChange={(e) => setAmountChf(e.target.value)}
                    aria-invalid={!supportValid}
                    aria-describedby="verein-amount-hint"
                    className="mt-1"
                  />
                  <p
                    id="verein-amount-hint"
                    className={cn(
                      'mt-1 text-13',
                      supportValid ? 'text-muted-foreground' : 'text-destructive',
                    )}
                  >
                    {t(
                      'verein.amountHint',
                      'At least {{min}}, in whole francs. Any amount above is welcome.',
                      {
                        min: minSupportChf ? formatChf(minSupportChf * 100) : '',
                      },
                    )}
                  </p>
                </div>
              ) : (
                <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                  <legend className="mb-2 text-15 font-bold">
                    {t('verein.fee', 'Annual fee')}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {(['standard', 'reduziert'] as const).map((m) => (
                      <OptionTile
                        key={m}
                        name="beitrag_modus"
                        value={m}
                        checked={modus === m}
                        onChange={() => setModus(m)}
                      >
                        {m === 'standard'
                          ? t('verein.feeStandard', 'Standard fee')
                          : t('verein.feeReduced', 'Reduced fee')}
                      </OptionTile>
                    ))}
                  </div>
                </fieldset>
              )}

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
            </div>

            <aside className="flex flex-col gap-4 rounded-container bg-background p-6">
              <p className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
                {t('verein.summary', 'Your membership')}
              </p>
              <p className="font-display text-display">{fee === null ? '—' : formatChf(fee)}</p>
              <p className="text-13 text-muted-foreground">
                {t('verein.payHint', 'Per year. Card or other methods offered at checkout.')}
              </p>
              <Button
                onClick={submit}
                disabled={apply.isPending || !fee || !supportValid}
                className="h-auto min-h-11 w-full whitespace-normal py-2 text-center"
              >
                {user
                  ? t('verein.submitPay', 'Apply and pay')
                  : t('verein.submitSignup', 'Create account and continue to payment')}
              </Button>
              {!user && (
                <p className="text-13 text-muted-foreground">
                  {t('verein.haveAccount', 'Already have an account?')}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      writeIntent(intentNow());
                      navigate(`/auth?redirect=${encodeURIComponent(JOIN_RETURN)}`);
                    }}
                    className="min-h-0 font-bold text-foreground underline underline-offset-4"
                  >
                    {t('verein.signInInstead', 'Sign in')}
                  </button>
                </p>
              )}
            </aside>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Organisation name with suggestions from the organisations already on Queer Guide.
 * Picking one links the membership to that record; free text stays possible for an
 * organisation that is not listed yet.
 */
function OrganisationField({
  name,
  linkedId,
  onType,
  onPick,
}: {
  name: string;
  linkedId: string | null;
  onType: (value: string) => void;
  onPick: (org: OrganisationSuggestion) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { data: suggestions = [] } = useOrganisationSuggestions(linkedId ? '' : name);
  const showList = open && !linkedId && name.trim().length >= 2 && suggestions.length > 0;

  return (
    <div className="relative max-w-form">
      <Label htmlFor="verein-org">
        {t('verein.orgName', 'Organisation (optional, if you join as a legal person)')}
      </Label>
      <Input
        id="verein-org"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls="verein-org-list"
        autoComplete="off"
        maxLength={200}
        value={name}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className="mt-1"
      />
      {linkedId ? (
        <p className="mt-1 flex items-center gap-2 text-13 text-muted-foreground">
          <Check size={14} aria-hidden="true" />
          {t('verein.orgLinked', 'Linked to the organisation on Queer Guide')}
        </p>
      ) : (
        name.trim().length >= 2 && (
          <p className="mt-1 text-13 text-muted-foreground">
            {t('verein.orgHint', 'Pick your organisation if it is listed, or keep typing.')}
          </p>
        )
      )}
      {showList && (
        <ul
          id="verein-org-list"
          role="listbox"
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-element bg-card p-1 shadow-soft-lg"
        >
          {suggestions.map((o) => (
            <li key={o.id} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(o);
                  setOpen(false);
                }}
                className="flex min-h-11 w-full items-center justify-between gap-4 rounded-element px-4 py-2 text-left text-15 hover:bg-surface-container-high focus-visible:bg-surface-container-high focus-visible:outline-none"
              >
                <span className="font-bold">{o.title}</span>
                <span className="text-13 text-muted-foreground">
                  {[o.city, o.country].filter(Boolean).join(', ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Back from Stripe checkout. The payment is confirmed with Stripe directly, so the
 * member is admitted even if the webhook is slow or missing.
 */
function PaymentReturn({ sessionId }: { sessionId: string | null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const confirm = useConfirmMembershipPayment();
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current || !user || !sessionId) return;
    asked.current = true;
    confirm.mutate(sessionId);
  }, [user, sessionId, confirm]);

  const admitted = confirm.data?.status === 'active';
  const waiting = confirm.isPending || (!confirm.data && !confirm.isError);

  return (
    <p
      role="status"
      className="flex items-start gap-4 rounded-container bg-card p-6 text-body-lg shadow-soft"
    >
      <Check size={20} aria-hidden="true" className="mt-1 shrink-0" />
      {admitted
        ? t(
            'verein.paid',
            'Payment received. You are a member of Verein Querverbindung. The board can revoke a new admission within 30 days; the fee is then refunded in full.',
          )
        : waiting
          ? t('verein.confirming', 'Payment received. Confirming your membership…')
          : t(
              'verein.confirmLater',
              'Payment received. Your membership will show in your settings once Stripe confirms it.',
            )}
    </p>
  );
}
