import { useTranslation } from 'react-i18next';
import { SavedTab } from '@/components/profile/tabs/SavedTab';
import { NewsSavedSearchesPanel } from '@/components/news/NewsSavedSearchesPanel';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ArrowRight, Store } from '@/components/icons';

/**
 * Hub Saved module — everything the viewer bookmarked in one place. SavedTab
 * already spans venues, events, marketplace and saved news stories; the News
 * module's saved-search manager folds in below it here (2026-07), so saved
 * searches no longer live on a separate /hub/news surface. (The followed-tags
 * discovery feed moved to the public /news "For You" section.)
 */
export function SavedModule() {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-10">
      <SavedTab />

      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">
          {t('hub.news.savedSearches', { defaultValue: 'Saved searches' })}
        </h2>
        <NewsSavedSearchesPanel />
      </section>

      {/* My listings (places you own or manage) is part of Saved; its tools
          stay on their own page, which claim and invitation links open. */}
      <section className="flex flex-col gap-4">
        <h2 className="text-title font-bold">{t('ownership.title', 'My listings')}</h2>
        <LocalizedLink
          to="/hub/listings"
          className="flex min-h-12 items-center gap-2.5 rounded-element bg-muted px-4 py-2 no-underline transition-colors hover:bg-surface-container-high"
        >
          <Store size={18} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1 text-sm">
            {t(
              'ownership.intro',
              'Manage listings after ownership verification. Open a listing and choose “Claim or manage listing” to request access.',
            )}
          </span>
          <ArrowRight size={16} aria-hidden className="shrink-0" />
        </LocalizedLink>
      </section>
    </div>
  );
}
