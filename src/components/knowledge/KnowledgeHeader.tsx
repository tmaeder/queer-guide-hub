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
}

/** The glossary, people directory, history timeline and rights index share one URL-backed workspace. */
export function KnowledgeHeader({
  section,
  children,
  title,
  lede,
  compact = Boolean(section && section !== 'terms'),
  intro,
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
      const inset = Math.min(
        window.innerWidth >= 768 ? 56 : 32,
        Math.max(0, (bounds.width - item.width) / 2),
      );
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
      className={cn(compact ? 'min-w-0 flex-1' : 'mt-6 border-b border-border-hairline pb-6')}
    >
      <ul
        ref={navigationRef}
        className={cn(
          'm-0 list-none gap-2 p-0',
          compact
            ? 'flex overflow-x-auto scroll-fade-none px-2 md:px-8'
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
                    ? 'whitespace-nowrap rounded-element px-2 md:px-4'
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
                      active ? 'text-background' : 'text-muted-foreground',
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
      className={cn('knowledge-header pb-0 md:pb-0', compact && 'pt-4 md:pt-6')}
    >
      {compact && (
        <div className="mb-4 flex min-w-0 items-center rounded-panel bg-card p-2">
          <LocalizedLink
            to="/tags"
            className="inline-flex min-h-11 min-w-11 shrink-0 justify-center items-center gap-2 border-e border-border-hairline px-2 text-13 font-bold md:px-4 md:text-15"
          >
            <TransitIcon name="arrow-right" size={16} className="rotate-180 rtl:rotate-0" />
            <span className="sr-only sm:not-sr-only">{t('knowledge.title', 'Knowledge')}</span>
          </LocalizedLink>
          {navigation}
        </div>
      )}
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
      {!compact && navigation}
      {children && <div className="mt-6">{children}</div>}
    </PageContainer>
  );
}
