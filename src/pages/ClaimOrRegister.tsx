import { useTranslation } from 'react-i18next';
import { useMeta } from '@/hooks/useMeta';
import { ArrowRight, ListPlus, ShieldCheck } from '@/components/icons';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';

export default function ClaimOrRegister() {
  const { t } = useTranslation();
  useMeta({
    title: t('claimOrRegister.metaTitle', 'Claim Ownership or Register a Listing | Queer Guide'),
    description: t(
      'claimOrRegister.metaDescription',
      'Learn how to request ownership of an existing listing or submit a new venue, organisation, event or product to Queer Guide for review.',
    ),
    canonicalPath: '/claim-or-register',
  });
  const linkClass = 'inline-flex min-h-11 items-center gap-2 underline underline-offset-4';

  return (
    <PageContainer>
      <header className="mb-8 max-w-3xl space-y-4">
        <p className="text-sm font-semibold text-muted-foreground">
          {t('claimOrRegister.eyebrow', 'For owners, organisers and contributors')}
        </p>
        <h1 className="font-display text-headline md:text-display">
          {t('claimOrRegister.title', 'Claim ownership or register something new')}
        </h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          {t(
            'claimOrRegister.intro',
            'Already listed on Queer Guide? Verify your connection to claim and manage your listing. Missing from the guide? Submit a new venue, organisation, event or product.',
          )}
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="claim-title"
          className="rounded-panel bg-card p-6 shadow-soft sm:p-8"
        >
          <ShieldCheck className="mb-4 h-8 w-8" aria-hidden="true" />
          <h2 id="claim-title" className="text-title font-bold">
            {t('claimOrRegister.claimTitle', 'Claim an existing listing')}
          </h2>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            {t(
              'claimOrRegister.claimIntro',
              'Owners and authorised representatives can request access to existing venues, organisations, events, accommodation and marketplace listings.',
            )}
          </p>
          <ol className="my-6 list-decimal space-y-4 pl-6 leading-relaxed">
            <li>
              <LocalizedLink to="/search" className="underline underline-offset-4">
                {t('claimOrRegister.find', 'Find your listing')}
              </LocalizedLink>
              {' — '}
              {t('claimOrRegister.findBody', 'search by name and city, then open its page.')}
            </li>
            <li>
              {t(
                'claimOrRegister.request',
                'Choose “Claim or manage listing” on the listing page. Sign in or create an account when prompted.',
              )}
            </li>
            <li>
              {t(
                'claimOrRegister.review',
                'Choose an available verification method. Use a matching business email domain, request a link to the email on the listing, or place a verification code on the listing’s website. Available options depend on the listing.',
              )}
            </li>
            <li>
              {t(
                'claimOrRegister.evidence',
                'If those options do not work for you, provide an official evidence URL and explain your role in the claim form, then choose “Request verification”. An admin reviews this evidence before granting editing access.',
              )}
            </li>
          </ol>
          <Button asChild>
            <LocalizedLink to="/search">
              {t('claimOrRegister.claimAction', 'Find a listing to claim')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LocalizedLink>
          </Button>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {t(
              'claimOrRegister.claimNote',
              'Some claims need admin review even after an email or website check. Track your claim in My listings; once verified, use Edit listing to update its details.',
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-x-6">
            <LocalizedLink to="/hub/listings" className={linkClass}>
              {t('claimOrRegister.myListings', 'My listings')}
            </LocalizedLink>
            <LocalizedLink to="/contact?category=support" className={linkClass}>
              {t('claimOrRegister.claimHelp', 'Get help with a claim')}
            </LocalizedLink>
          </div>
        </section>

        <section
          aria-labelledby="register-title"
          className="rounded-panel bg-card p-6 shadow-soft sm:p-8"
        >
          <ListPlus className="mb-4 h-8 w-8" aria-hidden="true" />
          <h2 id="register-title" className="text-title font-bold">
            {t('claimOrRegister.registerTitle', 'Register something new')}
          </h2>
          <ol className="my-6 list-decimal space-y-4 pl-6 leading-relaxed">
            <li>
              {t(
                'claimOrRegister.checkFirst',
                'Search the guide first to avoid creating a duplicate listing.',
              )}
            </li>
            <li>
              <LocalizedLink to="/auth" className="underline underline-offset-4">
                {t('claimOrRegister.signIn', 'Sign in or create an account')}
              </LocalizedLink>
              {' — '}
              {t(
                'claimOrRegister.signInBody',
                'an account is required to submit directory content.',
              )}
            </li>
            <li>
              {t(
                'claimOrRegister.details',
                'Choose a submission type and complete the form. Include the name, description, location and official contact details. For events, add dates and a ticket or website link where available.',
              )}
            </li>
            <li>
              {t(
                'claimOrRegister.submit',
                'Review your details and submit them for moderation. Submission does not mean immediate publication or ownership verification.',
              )}
            </li>
          </ol>
          <nav
            aria-label={t('claimOrRegister.types', 'New listing types')}
            className="mb-6 grid grid-cols-1 sm:grid-cols-2"
          >
            <LocalizedLink to="/submit/venue" className={linkClass}>
              {t('claimOrRegister.venue', 'Venue or accommodation')}
            </LocalizedLink>
            <LocalizedLink to="/submit/organization" className={linkClass}>
              {t('claimOrRegister.organization', 'Organisation')}
            </LocalizedLink>
            <LocalizedLink to="/submit/event" className={linkClass}>
              {t('claimOrRegister.event', 'Event')}
            </LocalizedLink>
            <LocalizedLink to="/submit/product" className={linkClass}>
              {t('claimOrRegister.product', 'Product or service')}
            </LocalizedLink>
          </nav>
          <Button asChild>
            <LocalizedLink to="/submit">
              {t('claimOrRegister.registerAction', 'Add something new')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LocalizedLink>
          </Button>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {t(
              'claimOrRegister.registerNote',
              'You can contribute a listing even if you are not its owner. Only include information you have permission to share.',
            )}
          </p>
        </section>
      </div>
    </PageContainer>
  );
}
