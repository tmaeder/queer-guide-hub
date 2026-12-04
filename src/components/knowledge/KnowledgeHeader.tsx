import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PageIntro } from '@/components/layout/PageIntro';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { KNOWLEDGE_SECTIONS, type KnowledgeSectionId } from '@/config/knowledgeSections';
import { cn } from '@/lib/utils';

interface KnowledgeHeaderProps {
  section?: KnowledgeSectionId | 'terms';
  children?: ReactNode;
  title?: string;
  lede?: string;
  compact?: boolean;
  intro?: ReactNode;
  editorial?: boolean;
}

/** The glossary, people directory, history timeline and rights index share one URL-backed workspace. */
export function KnowledgeHeader({
  section,
  children,
  title,
  lede,
  compact = Boolean(section && section !== 'terms'),
  intro,
  editorial = false,
}: KnowledgeHeaderProps) {
  const { t } = useTranslation();
  const navigationRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const list = navigationRef.current;
    if (!compact || !list) return;
    const revealActive = () => {
      const active = list.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const bounds = list.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      // Leave room for the global scroll fade and the keyboard focus outline.
      const inset = window.innerWidth >= 768 ? 56 : 32;
      if (item.right > bounds.right - inset) list.scrollLeft += item.right - bounds.right + inset;
      else if (item.left < bounds.left + inset) list.scrollLeft -= bounds.left + inset - item.left;
    };
    revealActive();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(revealActive);
    observer.observe(list);
    return () => observer.disconnect();
  }, [compact, section]);

  const sections = KNOWLEDGE_SECTIONS.map((item) => ({
    ...item,
    label: t(`knowledge.sections.${item.id}.label`, item.label),
    hint: t(`knowledge.sections.${item.id}.description`, item.description),
  }));

  const navigation = (
    <nav
      aria-label={t('knowledge.navigation', 'Knowledge sections')}
      className={cn(
        'border-b border-border-hairline',
        compact ? 'mb-8 pb-2' : 'mt-6 pb-6',
        editorial && 'mt-4 mb-0',
      )}
    >
      <ul
        ref={navigationRef}
        className={cn(
          'm-0 list-none gap-2 p-0',
          compact
            ? 'flex overflow-x-auto px-8 md:px-14'
            : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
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
                      compact ? 'sr-only' : 'mt-2 block text-13 leading-snug',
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
    <PageContainer
      as="header"
      className={cn('pb-0 md:pb-0', compact && 'pt-4 md:pt-6', editorial && 'pt-0 md:pt-0')}
    >
      {compact && !editorial && (
        <LocalizedLink
          to="/tags"
          className="mb-4 inline-flex min-h-11 items-center text-13 font-bold underline underline-offset-4"
        >
          {t('knowledge.title', 'Knowledge')}
        </LocalizedLink>
      )}
      {compact && !editorial && navigation}
      {intro ?? (
        <PageIntro
          title={title ?? t('knowledge.title', 'Knowledge')}
          lede={
            lede ??
            t(
              'knowledge.lede',
              'Queer identities, relationships, health, culture, people, history and rights.',
            )
          }
        />
      )}
      {(!compact || editorial) && navigation}
      {children && <div className="mt-6">{children}</div>}
    </PageContainer>
  );
}
