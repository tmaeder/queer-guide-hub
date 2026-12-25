import { AdultContentToggle } from '@/components/age-gate/AdultContentToggle';
import { ChevronDown, Flag, LifeBuoy } from '@/components/icons';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n/LanguageSwitcher';
import { CurrencySelector } from '@/components/i18n/CurrencySelector';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { cn } from '@/lib/utils';
import {
  FOOTER_ONLY_DESTINATIONS,
  INTENT_NAV,
  INTENT_TRACK,
  isIntentActive,
} from '@/config/navigation';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { OPEN_COOKIE_PREFERENCES_EVENT } from '@/lib/analyticsConsent';
import { Wordmark } from '@/components/brand/Wordmark';
import { DeferredSection } from '@/components/home/DeferredSection';
import { PAGE_GUTTER } from '@/components/layout/PageContainer';
import './Footer.css';

const legalLinks = [
  {
    href: '/claim-or-register',
    labelKey: 'claimOrRegister.footer',
    fallback: 'Claim or register a listing',
  },
  { href: '/privacy', labelKey: 'footer.privacy', fallback: 'Privacy' },
  { href: '/terms', labelKey: 'footer.terms', fallback: 'Terms' },
  { href: '/legal', labelKey: 'footer.legalLink', fallback: 'Legal' },
  { href: '/accessibility', labelKey: 'header.legal.accessibility', fallback: 'Accessibility' },
  { href: '/about', labelKey: 'footer.about', fallback: 'About' },
  { href: '/verein', labelKey: 'footer.association', fallback: 'Association' },
  { href: '/contact', labelKey: 'footer.contact', fallback: 'Contact' },
  { href: '/blog', labelKey: 'footer.whatsNew', fallback: "What's new" },
  { href: '/email-updates', labelKey: 'footer.emailUpdates', fallback: 'Email updates' },
  { href: '/donate', labelKey: 'footer.supportUs', fallback: 'Support Us' },
];

// Keep the canonical feedback route for general safety concerns.
const REPORT_HREF = '/submit/feedback?category=safety';
const footerLink =
  'inline-flex min-h-11 min-w-11 items-center text-13 md:min-w-0 no-underline underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current';

// Two equal buttons on phones, plain links in the row from md up.
const safetyLink = cn(
  footerLink,
  'justify-center gap-2 rounded-element bg-muted px-2 text-center text-15 font-bold leading-tight md:justify-start md:rounded-none md:bg-transparent md:px-0 md:text-13 md:font-normal',
);
const secondaryLink = cn(
  footerLink,
  'text-muted-foreground hover:text-foreground md:text-background/75 md:hover:text-background',
);

export interface FooterProps {
  variant?: 'full' | 'compact';
}

export function Footer({ variant = 'full' }: FooterProps = {}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const currentYear = new Date().getFullYear();
  const localePath = pathname.replace(/^\/(?:[a-z]{2}\/)?/, '/');

  if (variant === 'compact') {
    return (
      <footer data-site-footer className="mt-auto py-4 md:py-8">
        <div className={cn('island-capped rounded-panel bg-card py-4', PAGE_GUTTER)}>
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-0 md:gap-y-2">
            <LocalizedLink to="/" className={footerLink}>
              <Wordmark className="text-title text-foreground" />
            </LocalizedLink>
            <nav
              aria-label={t('footer.essentials', 'Footer essentials')}
              className="flex flex-wrap items-center gap-x-6 text-foreground"
            >
              <LocalizedLink to={REPORT_HREF} className={footerLink}>
                {t('footer.report', 'Report')}
              </LocalizedLink>
              <LocalizedLink to="/help" className={footerLink}>
                {t('footer.hotlines', 'Hotlines')}
              </LocalizedLink>
              <LocalizedLink to="/privacy" className={footerLink}>
                {t('footer.privacy', 'Privacy')}
              </LocalizedLink>
              <LocalizedLink to="/terms" className={footerLink}>
                {t('footer.terms', 'Terms')}
              </LocalizedLink>
            </nav>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer data-site-footer className="mt-auto py-4 md:py-8">
      {/* Keep the landmark and its space present. Mount the full navigation and
          settings when the reader reaches the footer, rather than during the
          route's first render. Without IntersectionObserver it mounts at once. */}
      <DeferredSection
        rootMargin="0px"
        fallback={<div aria-hidden="true" className="h-52 md:h-48" />}
      >
        {/* Phones: a quiet paper card without the destination row. The dock and
            its Browse sheet already carry every section there, and a second ink
            island right above the ink dock read as a duplicate menu. */}
        <div
          className={cn(
            'island-capped rounded-panel bg-card pb-1 pt-4 text-foreground md:bg-foreground md:pb-4 md:pt-4 md:text-background',
            PAGE_GUTTER,
          )}
        >
          <nav aria-label="Footer navigation" className="hidden md:flex md:flex-wrap md:gap-x-6">
            {[...INTENT_NAV, ...FOOTER_ONLY_DESTINATIONS].map((intent) => (
              <LocalizedLink
                key={intent.to}
                to={intent.to}
                data-track={INTENT_TRACK[intent.id]}
                aria-current={isIntentActive(intent, localePath) ? 'page' : undefined}
                className={cn(
                  footerLink,
                  'footer-destination gap-4 font-bold leading-snug text-background md:text-title aria-[current=page]:underline',
                )}
              >
                <span
                  aria-hidden="true"
                  className="footer-destination-icon inline-flex h-7 w-7 shrink-0 items-center justify-center"
                >
                  <intent.icon size={24} />
                </span>
                <span>{t(intent.labelKey, intent.fallback)}</span>
              </LocalizedLink>
            ))}
          </nav>
          <div className="flex flex-wrap items-start gap-x-4 md:mt-2 md:gap-x-6">
            {/* Safety leads on phones, as two buttons. */}
            <div className="mb-1 grid basis-full grid-cols-2 gap-2 md:contents">
              <LocalizedLink to={REPORT_HREF} className={safetyLink}>
                <Flag
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 max-[359px]:hidden md:hidden"
                />
                {t('footer.report', 'Report')}
              </LocalizedLink>
              <LocalizedLink to="/help" className={safetyLink}>
                <LifeBuoy
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 max-[359px]:hidden md:hidden"
                />
                {t('footer.crisisSupport', 'Crisis support')}
              </LocalizedLink>
            </div>
            <LocalizedLink to="/privacy" className={footerLink}>
              {t('footer.privacy', 'Privacy')}
            </LocalizedLink>
            <LocalizedLink to="/terms" className={footerLink}>
              {t('footer.terms', 'Terms')}
            </LocalizedLink>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent(OPEN_COOKIE_PREFERENCES_EVENT))}
              className={cn(footerLink, 'text-start text-foreground md:text-background')}
            >
              {t('footer.cookiePreferences', 'Cookie preferences')}
            </button>
            <details className="group min-w-0 max-w-full open:basis-full">
              <summary
                className={cn(
                  footerLink,
                  'flex w-fit cursor-pointer gap-1 md:gap-2 text-muted-foreground md:text-background/75',
                )}
              >
                <span className="md:hidden">{t('common.more', 'More')}</span>
                <span className="hidden md:inline">
                  {t('footer.siteInformation', 'Site information')}
                </span>
                <ChevronDown aria-hidden className="shrink-0 group-open:rotate-180" />
              </summary>
              <nav
                aria-label={t('footer.siteInformation', 'Site information')}
                className="grid grid-cols-2 gap-x-4 pb-2 md:flex md:flex-wrap md:gap-x-6"
              >
                {legalLinks
                  .filter((link) => link.href !== '/privacy' && link.href !== '/terms')
                  .map((link) => (
                    <LocalizedLink
                      key={link.href}
                      to={link.href}
                      aria-current={localePath === link.href ? 'page' : undefined}
                      className={secondaryLink}
                    >
                      {t(link.labelKey, link.fallback)}
                    </LocalizedLink>
                  ))}
                <a href="/docs" className={secondaryLink}>
                  {t('footer.apiDocs', 'API & agents')}
                </a>
                <LocalizedLink
                  to="/technical"
                  aria-current={localePath === '/technical' ? 'page' : undefined}
                  className={secondaryLink}
                >
                  {t('footer.technical', 'Technical pages')}
                </LocalizedLink>
              </nav>
            </details>
          </div>
          <div className="flex flex-col gap-0 md:mt-2 md:flex-row md:items-center md:justify-between md:gap-x-8">
            <div className="-mx-1 flex flex-wrap items-center justify-between sm:justify-start sm:gap-2 [&_button]:!px-1 sm:[&_button]:!px-2 [&_button]:min-h-11 [&_button]:min-w-11 md:[&_button]:text-background [&_button:hover]:underline">
              <LanguageSwitcher />
              <CurrencySelector />
              <ThemeToggle />
              <AdultContentToggle />
            </div>
            {/* The sticky header already shows the wordmark on phones. */}
            <LocalizedLink
              to="/"
              className={cn(footerLink, 'hidden text-background hover:no-underline md:inline-flex')}
            >
              <Wordmark className="text-title text-background" />
            </LocalizedLink>
          </div>
        </div>
        {/* Copyright sits on the page ground, below the ink island, at the
            island's own inset so it lines up with the text inside it. */}
        <p className={cn('island-capped py-2 text-2xs md:py-4 text-muted-foreground', PAGE_GUTTER)}>
          &copy; {currentYear} Queer Guide
        </p>
      </DeferredSection>
    </footer>
  );
}
