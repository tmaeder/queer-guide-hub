import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ArrowRight, Store } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { HubModuleHeader } from '@/components/hub/HubModuleHeader';
import { SavedSearchesList } from '@/components/hub/SavedSearchesList';
import { SavedTab, type SavedItemType, type SavedLayout } from '@/components/profile/tabs/SavedTab';
import { useNewsSavedSearches } from '@/hooks/useNewsSavedSearches';

const TYPE_FROM_QUERY: Record<string, SavedItemType> = {
  all: 'all',
  places: 'venue',
  events: 'event',
  shop: 'marketplace',
  stories: 'news',
  searches: 'searches',
};

const QUERY_FROM_TYPE: Record<SavedItemType, string> = {
  all: 'all',
  venue: 'places',
  event: 'events',
  marketplace: 'shop',
  news: 'stories',
  searches: 'searches',
};

function storedLayout(): SavedLayout {
  try {
    return localStorage.getItem('qg:hub:saved:layout') === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export function SavedModule() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { searches } = useNewsSavedSearches();
  const activeType = TYPE_FROM_QUERY[searchParams.get('type') ?? 'all'] ?? 'all';
  const layoutParam = searchParams.get('layout');
  const layout: SavedLayout =
    layoutParam === 'grid' || layoutParam === 'list' ? layoutParam : storedLayout();

  const setType = (type: SavedItemType) => {
    setSearchParams((previous) => {
      const queryValue = QUERY_FROM_TYPE[type];
      if (queryValue === 'all') previous.delete('type');
      else previous.set('type', queryValue);
      return previous;
    });
  };

  const setLayout = (next: SavedLayout) => {
    try {
      localStorage.setItem('qg:hub:saved:layout', next);
    } catch {
      // URL state remains authoritative when storage is unavailable.
    }
    setSearchParams(
      (previous) => {
        previous.set('layout', next);
        return previous;
      },
      { replace: true },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <HubModuleHeader
        title={t('hub.modules.saved', { defaultValue: 'Saved' })}
        description={t('hub.saved.description', {
          defaultValue: 'Places, events, products, stories and searches you kept.',
        })}
      />
      <SavedTab
        activeType={activeType}
        layout={layout}
        onTypeChange={setType}
        onLayoutChange={setLayout}
        searchCount={searches.length}
        searchesContent={<SavedSearchesList />}
      />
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
