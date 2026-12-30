import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useMeta } from '@/hooks/useMeta';
import { ArrowRight, Check, ListPlus, ShieldCheck } from '@/components/icons';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/i18n/languages';

const photos = {
  owners: {
    id: '34164498',
    alt: 'Two people smiling together behind a café counter.',
    credit: 'Anthony Dalesandro / Pexels',
    source: 'https://www.pexels.com/photo/friendly-cafe-owners-behind-the-counter-34164498/',
    position: 'object-[50%_28%]',
  },
  gathering: {
    id: '8111365',
    alt: 'Friends laughing together while playing a board game.',
    credit: 'Pavel Danilyuk / Pexels',
    source: 'https://www.pexels.com/photo/smiling-friends-playing-board-game-on-table-8111365/',
    position: 'object-[50%_60%]',
  },
} as const;

function RoutePhoto({ kind }: { kind: keyof typeof photos }) {
  const { t } = useTranslation();
  const photo = photos[kind];
  const path = `/images/editorial/pexels-${photo.id}`;
  return (
    <figure>
      <img
        src={`${path}-1600.webp`}
        srcSet={`${path}-800.webp 800w, ${path}-1600.webp 1600w`}
        sizes="(min-width: 1600px) 720px, (min-width: 1024px) 46vw, 94vw"
        width={1600}
        height={1069}
        alt={t(`claimOrRegister.photos.${kind}`, photo.alt)}
        loading="eager"
        decoding="async"
        className={`aspect-[2/1] w-full object-contain ${photo.position}`}
      />
      <figcaption className="px-6 pt-2 text-2xs text-muted-foreground sm:px-8">
        <a
          href={photo.source}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-8 items-center underline underline-offset-4"
        >
          {photo.credit}
        </a>
      </figcaption>
    </figure>
  );
}

function ProcessStep({
  step,
  title,
  children,
}: {
  step: 2 | 3 | 4;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <li className="relative grid grid-cols-[2.5rem_1fr] gap-4 pb-8 last:pb-0">
      {step !== 4 && (
        <svg
          aria-hidden="true"
          viewBox="0 0 40 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 top-12 h-[calc(100%-3rem)] w-10 text-foreground/20"
          fill="none"
        >
          <path
            d="M20 0V16Q20 28 28 28T36 40V60Q36 72 28 72T20 84V100"
            stroke="currentColor"
            strokeWidth="3"
          />
        </svg>
      )}
      <span className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full bg-track-yellow text-base font-bold text-track-ring">
        <span className="sr-only">{t('claimOrRegister.step', 'Step')} </span>
        {step}
      </span>
      <div className="min-w-0 pt-2">
        <h3 className="font-sans text-base font-bold leading-6">{title}</h3>
        <div className="mt-2 space-y-4 text-sm leading-relaxed text-muted-foreground">
          {children}
        </div>
      </div>
    </li>
  );
}

export default function ClaimOrRegister() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  const language = pathname.split('/')[1] ?? DEFAULT_LOCALE;
  const localePrefix =
    isSupportedLocale(language) && language !== DEFAULT_LOCALE ? `/${language}` : '';
  const returnToGuide = `${pathname}#your-route`;
  const signIn = `/auth?${new URLSearchParams({ redirect: returnToGuide })}`;
  const signUp = `/auth?${new URLSearchParams({ mode: 'signup', redirect: returnToGuide })}`;
  const actionPath = (destination: string) =>
    user
      ? `${localePrefix}${destination}`
      : `/auth?${new URLSearchParams({ redirect: `${localePrefix}${destination}` })}`;
  const linkClass = 'inline-flex min-h-11 items-center gap-2 underline underline-offset-4';

  useMeta({
    title: t('claimOrRegister.metaTitle', 'Claim Ownership or Register a Listing | Queer Guide'),
    description: t(
      'claimOrRegister.metaDescription',
      'Learn how to request ownership of an existing listing or submit a new venue, organisation, event or product to Queer Guide for review.',
    ),
    canonicalPath: '/claim-or-register',
  });

  return (
    <PageContainer className="rounded-panel bg-background">
      <header className="mb-8 max-w-4xl space-y-4">
        <h1 className="text-balance font-display text-headline md:text-display">
          {t('claimOrRegister.title', 'Claim ownership or register something new')}
        </h1>
        <p className="max-w-3xl text-base leading-relaxed text-muted-foreground">
          {t(
            'claimOrRegister.intro',
            'Already listed on Queer Guide? Verify your connection to claim and manage your listing. Missing from the guide? Submit a new venue, organisation, event or product.',
          )}
        </p>
      </header>

      <section
        aria-labelledby="member-title"
        className="relative rounded-panel bg-track-yellow/15 p-6 shadow-soft sm:p-8"
      >
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-4">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-foreground text-xl font-bold text-background transition-colors duration-fast"
            >
              {user ? <Check className="h-6 w-6" /> : '1'}
            </span>
            <div className="max-w-xl">
              <h2 id="member-title" className="font-sans text-title font-bold">
                {user
                  ? t('claimOrRegister.accountReady', 'Your member account is ready')
                  : t('claimOrRegister.accountStart', 'First, your member account')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-foreground/80">
                {user
                  ? t(
                      'claimOrRegister.accountReadyBody',
                      'You’re signed in. Choose a route below and keep your submissions and verified listings together.',
                    )
                  : t(
                      'claimOrRegister.accountBody',
                      'Join Queer Guide or sign in before you start. One account keeps your submissions and verified listings together.',
                    )}
              </p>
            </div>
          </div>
          {loading ? (
            <p role="status" className="text-sm">
              {t('claimOrRegister.checkingAccount', 'Checking your account…')}
            </p>
          ) : user ? (
            <Button asChild className="shrink-0">
              <a href="#your-route">
                {t('claimOrRegister.chooseRoute', 'Choose your route')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </Button>
          ) : (
            <div className="flex shrink-0 flex-wrap items-center gap-4">
              <Button asChild>
                <Link to={signUp}>
                  {t('claimOrRegister.join', 'Join Queer Guide')}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <Link to={signIn} className={`${linkClass} font-semibold`}>
                {t('claimOrRegister.signInAction', 'Sign in')}
              </Link>
            </div>
          )}
        </div>
      </section>

      <svg
        aria-hidden="true"
        viewBox="0 0 1000 64"
        preserveAspectRatio="none"
        className="hidden h-16 w-full text-foreground/25 lg:block"
        fill="none"
      >
        <path
          d="M500 0V12Q500 32 480 32H270Q250 32 250 52V64M500 12Q500 32 520 32H730Q750 32 750 52V64"
          stroke="currentColor"
          strokeWidth="4"
        />
      </svg>

      <div
        id="your-route"
        tabIndex={-1}
        className="mt-6 grid scroll-mt-32 items-start gap-6 lg:mt-0 lg:grid-cols-2"
      >
        <section
          aria-labelledby="claim-title"
          className="overflow-hidden rounded-panel bg-card shadow-soft"
        >
          <RoutePhoto kind="owners" />
          <div className="p-6 pt-4 sm:p-8 sm:pt-4">
            <h2 id="claim-title" className="flex items-center gap-4 font-sans text-title font-bold">
              <ShieldCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
              {t('claimOrRegister.claimTitle', 'Claim an existing listing')}
            </h2>
            <p className="mt-4 max-w-prose text-sm leading-relaxed text-muted-foreground">
              {t(
                'claimOrRegister.claimIntro',
                'Owners and authorised representatives can request access to existing venues, organisations, events, accommodation and marketplace listings.',
              )}
            </p>
            <ol start={2} role="list" className="my-8 list-none">
              <ProcessStep
                step={2}
                title={t('claimOrRegister.findStep', 'Find your place on the map')}
              >
                <p>
                  <LocalizedLink to="/search" className="underline underline-offset-4">
                    {t('claimOrRegister.find', 'Find your listing')}
                  </LocalizedLink>
                  {' — '}
                  {t(
                    'claimOrRegister.findProcess',
                    'search by name and city, open its page, then choose “Claim or manage listing”.',
                  )}
                </p>
              </ProcessStep>
              <ProcessStep step={3} title={t('claimOrRegister.verifyStep', 'Show your connection')}>
                <p>
                  {t(
                    'claimOrRegister.verifyProcess',
                    'Use an available email-domain, emailed-link or website-code option. Available methods depend on the listing.',
                  )}
                </p>
                <p>
                  {t(
                    'claimOrRegister.evidence',
                    'If those options do not work for you, provide an official evidence URL and explain your role in the claim form, then choose “Request verification”. An admin reviews this evidence before granting editing access.',
                  )}
                </p>
              </ProcessStep>
              <ProcessStep
                step={4}
                title={t('claimOrRegister.manageStep', 'Make the details yours')}
              >
                <p>
                  {t(
                    'claimOrRegister.claimNote',
                    'Some claims need admin review even after an email or website check. Track your claim in My listings; once verified, use Edit listing to update its details.',
                  )}
                </p>
              </ProcessStep>
            </ol>
            <Button asChild className="group">
              <Link to={actionPath('/search')}>
                {user
                  ? t('claimOrRegister.claimAction', 'Find a listing to claim')
                  : t('claimOrRegister.signInClaim', 'Sign in to claim a listing')}
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-fast group-hover:translate-x-1 motion-reduce:transform-none"
                  aria-hidden="true"
                />
              </Link>
            </Button>
            <div className="mt-4 flex flex-wrap gap-x-6">
              <Link to={actionPath('/hub/listings')} className={linkClass}>
                {t('claimOrRegister.myListings', 'My listings')}
              </Link>
              <LocalizedLink to="/contact?category=support" className={linkClass}>
                {t('claimOrRegister.claimHelp', 'Get help with a claim')}
              </LocalizedLink>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="register-title"
          className="overflow-hidden rounded-panel bg-card shadow-soft"
        >
          <RoutePhoto kind="gathering" />
          <div className="p-6 pt-4 sm:p-8 sm:pt-4">
            <h2
              id="register-title"
              className="flex items-center gap-4 font-sans text-title font-bold"
            >
              <ListPlus className="h-6 w-6 shrink-0" aria-hidden="true" />
              {t('claimOrRegister.registerTitle', 'Register something new')}
            </h2>
            <p className="mt-4 max-w-prose text-sm leading-relaxed text-muted-foreground">
              {t(
                'claimOrRegister.registerIntro',
                'A new space, a gathering or something you make. Help people find it by adding its details to the guide.',
              )}
            </p>
            <ol start={2} role="list" className="my-8 list-none">
              <ProcessStep
                step={2}
                title={t('claimOrRegister.chooseTypeStep', 'Choose what you’re adding')}
              >
                <p>
                  {t(
                    'claimOrRegister.checkFirst',
                    'Search the guide first to avoid creating a duplicate listing.',
                  )}
                </p>
                <nav
                  aria-label={t('claimOrRegister.types', 'New listing types')}
                  className="grid grid-cols-1 sm:grid-cols-2"
                >
                  <Link to={actionPath('/submit/venue')} className={linkClass}>
                    {t('claimOrRegister.venue', 'Venue or accommodation')}
                  </Link>
                  <Link to={actionPath('/submit/organization')} className={linkClass}>
                    {t('claimOrRegister.organization', 'Organisation')}
                  </Link>
                  <Link to={actionPath('/submit/event')} className={linkClass}>
                    {t('claimOrRegister.event', 'Event')}
                  </Link>
                  <Link to={actionPath('/submit/product')} className={linkClass}>
                    {t('claimOrRegister.product', 'Product or service')}
                  </Link>
                </nav>
              </ProcessStep>
              <ProcessStep
                step={3}
                title={t('claimOrRegister.detailsStep', 'Add the useful details')}
              >
                <p>
                  {t(
                    'claimOrRegister.details',
                    'Choose a submission type and complete the form. Include the name, description, location and official contact details. For events, add dates and a ticket or website link where available.',
                  )}
                </p>
              </ProcessStep>
              <ProcessStep step={4} title={t('claimOrRegister.reviewStep', 'Send it for review')}>
                <p>
                  {t(
                    'claimOrRegister.submit',
                    'Review your details and submit them for moderation. Submission does not mean immediate publication or ownership verification.',
                  )}
                </p>
              </ProcessStep>
            </ol>
            <Button asChild className="group">
              <Link to={actionPath('/submit')}>
                {user
                  ? t('claimOrRegister.registerAction', 'Add something new')
                  : t('claimOrRegister.signInRegister', 'Sign in to add something new')}
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-fast group-hover:translate-x-1 motion-reduce:transform-none"
                  aria-hidden="true"
                />
              </Link>
            </Button>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              {t(
                'claimOrRegister.registerNote',
                'You can contribute a listing even if you are not its owner. Only include information you have permission to share.',
              )}
            </p>
          </div>
        </section>
      </div>
    </PageContainer>
  );
}
