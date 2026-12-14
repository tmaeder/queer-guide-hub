import { useTranslation } from 'react-i18next';
import { ArrowRight, ListPlus, ShieldCheck } from '@/components/icons';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';

export default function ClaimOrRegister() {
  const { t } = useTranslation();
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
            'Already listed on Queer Guide? Contact us about claiming your listing. Missing from the guide? Submit a new venue, organisation, event or product.',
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
              'If you own or are authorised to represent a listed business or organisation, send an ownership request to the team. Requests are handled through our contact form.',
            )}
          </p>
          <ol className="my-6 list-decimal space-y-4 pl-6 leading-relaxed">
            <li>
              <LocalizedLink to="/search" className="underline underline-offset-4">
                {t('claimOrRegister.find', 'Find your listing')}
              </LocalizedLink>
              {' — '}
              {t('claimOrRegister.findBody', 'search by name and city, then copy its page link.')}
            </li>
            <li>
              {t(
                'claimOrRegister.request',
                'Contact the team using Support. Include the listing link, your name, your role and the official website. Use your business email if you have one, and explain what you want to manage or update.',
              )}
            </li>
            <li>
              {t(
                'claimOrRegister.review',
                'The team reviews your request and replies to the email address you provide. We may ask for more information to confirm your connection to the listing.',
              )}
            </li>
          </ol>
          <Button asChild>
            <LocalizedLink to="/contact?category=support">
              {t('claimOrRegister.claimAction', 'Request ownership')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LocalizedLink>
          </Button>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {t(
              'claimOrRegister.claimNote',
              'Sending a request does not automatically grant ownership or editing access. You can also report an incorrect listing without being its owner.',
            )}
          </p>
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
