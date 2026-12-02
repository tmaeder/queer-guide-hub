import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PageIntro } from '@/components/layout/PageIntro';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import type { TransitIconName } from '@/components/transit/transitIconPaths';
import { cn } from '@/lib/utils';

interface KnowledgeHeaderProps {
  section:
    'terms' | 'health' | 'sex-relationships' | 'personalities' | 'history' | 'rights' | 'days';
  children?: ReactNode;
  title?: string;
  lede?: string;
  compact?: boolean;
  intro?: ReactNode;
}

/** The glossary, people directory, history timeline and rights index share one URL-backed workspace. */
export function KnowledgeHeader({
  section,
  children,
  title,
  lede,
  compact = false,
  intro,
}: KnowledgeHeaderProps) {
  const { t } = useTranslation();
  const sections: readonly {
    id: KnowledgeHeaderProps['section'];
    to: string;
    icon: TransitIconName;
    label: string;
    hint: string;
  }[] = [
    {
      id: 'terms',
      to: '/tags',
      icon: 'library',
      label: t('knowledge.terms', 'Terms'),
      hint: t('knowledge.termsHint', 'The words we use, defined'),
    },
    {
      id: 'sex-relationships',
      to: '/tags/sex-relationships',
      icon: 'consent',
      label: t('knowledge.sexRelationships', 'Sex & relationships'),
      hint: t('knowledge.sexRelationshipsHint', 'Well-being, intimacy and play'),
    },
    {
      id: 'health',
      to: '/tags/health',
      icon: 'health',
      label: t('knowledge.health', 'Health'),
      hint: t('knowledge.healthHint', 'Guides, charts and care'),
    },
    {
      id: 'personalities',
      to: '/personalities',
      icon: 'profile',
      label: t('knowledge.personalities', 'Personalities'),
      hint: t('knowledge.personalitiesHint', 'People who shaped queer life'),
    },
    {
      id: 'history',
      to: '/history',
      icon: 'hours',
      label: t('knowledge.history', 'History'),
      hint: t('knowledge.historyHint', 'Milestones, year by year'),
    },
    {
      id: 'days',
      to: '/days',
      icon: 'events',
      label: t('knowledge.days', 'Awareness days'),
      hint: t('knowledge.daysHint', 'Dates, meaning and ways to take part'),
    },
    // /rights folded into Knowledge (2026-11-01). The page keeps its own
    // composite layout; this tab is how the glossary reaches it.
    {
      id: 'rights',
      to: '/tags/rights-by-country',
      icon: 'march',
      label: t('knowledge.rights', 'Rights by country'),
      hint: t('knowledge.rightsHint', 'What the law says, by country'),
    },
  ];

  const navigation = (
    <nav
      aria-label={t('knowledge.navigation', 'Knowledge sections')}
      className={cn('border-b border-border-hairline', compact ? 'mb-8 pb-2' : 'mt-6 pb-6')}
    >
      <ul
        className={cn(
          'm-0 list-none gap-2 p-0',
          compact ? 'flex overflow-x-auto' : 'grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7',
        )}
      >
        {sections.map((item) => {
          const active = section === item.id;
          const hintId = `knowledge-tab-hint-${item.id}`;
          return (
            <li key={item.id} className={compact ? 'shrink-0' : 'min-w-0'}>
              <LocalizedLink
                to={item.to}
                aria-current={active ? 'page' : undefined}
                aria-describedby={hintId}
                className={cn(
                  'group flex h-full min-h-11 items-center gap-2 py-2 no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
                  compact
                    ? 'whitespace-nowrap rounded-element px-4'
                    : 'rounded-container px-2 sm:gap-4 sm:px-4 sm:py-4',
                  active
                    ? 'bg-foreground text-background'
                    : compact
                      ? 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      : 'bg-card text-foreground shadow-soft hover:bg-surface-container',
                )}
              >
                {compact ? (
                  <TransitIcon name={item.icon} size={16} />
                ) : (
                  <span
                    aria-hidden
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10',
                      active ? 'bg-background text-foreground' : 'bg-surface-container',
                    )}
                  >
                    <TransitIcon name={item.icon} size={20} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-13 font-bold leading-tight sm:text-15">
                    {item.label}
                  </span>
                  <span
                    id={hintId}
                    aria-hidden="true"
                    className={cn(
                      compact ? 'sr-only' : 'mt-0.5 hidden text-13 leading-snug sm:line-clamp-1',
                      active ? 'text-background/75' : 'text-muted-foreground',
                    )}
                  >
                    {item.hint}
                  </span>
                </span>
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  return (
    <PageContainer as="header" className={cn('pb-0 md:pb-0', compact && 'pt-4 md:pt-6')}>
      {compact && navigation}
      {intro ?? (
        <PageIntro
          title={title ?? t('knowledge.title', 'Knowledge')}
          lede={
            lede ??
            t(
              'knowledge.lede',
              'The words we use, the people who shaped queer life, and the history behind both.',
            )
          }
        />
      )}
      {!compact && navigation}
      {children && <div className="mt-6">{children}</div>}
    </PageContainer>
  );
}
