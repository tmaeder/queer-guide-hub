import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { cn } from '@/lib/utils';

export type TagsSection = 'glossary' | 'interactions' | 'sti-guide';

/**
 * The three sections of /tags. The drug interaction chart and the STI guide
 * keep their own paths (crawler meta, sitemap and inbound links depend on
 * them) but render inside the glossary's shell, under this nav.
 */
export function TagsSectionNav({ active }: { active: TagsSection }) {
  const { t } = useTranslation();
  const items: { id: TagsSection; to: string; label: string }[] = [
    { id: 'glossary', to: '/tags', label: t('tags.sections.glossary', 'Glossary') },
    {
      id: 'interactions',
      to: '/tags/interactions',
      label: t('tags.sections.interactions', 'Drug interactions'),
    },
    { id: 'sti-guide', to: '/tags/sti-guide', label: t('tags.sections.stiGuide', 'STI guide') },
  ];
  return (
    <nav aria-label={t('tags.sections.label', 'Glossary sections')}>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <LocalizedLink
                to={item.to}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-element px-4 text-13 font-bold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  current
                    ? 'bg-foreground text-background'
                    : 'bg-muted text-foreground hover:bg-foreground hover:text-background',
                )}
              >
                {item.label}
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
