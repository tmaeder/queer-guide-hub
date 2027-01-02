import { ContentListPanel } from '@/components/cms/ContentListPanel';
import { exportContentType } from '@/components/cms/ContentListPanel/exportContentList';
import { ExportExcelButton } from '@/components/admin/ExportExcelButton';
import { venueContentType } from '@/config/contentTypes/venue';
import { ContentBullet } from '@/components/cms/ContentBullet';
import { BadgeCheck } from '@/components/icons';
import { WorkspaceHeaderContext } from '@/components/cms/ContentListPanel/workspaceTypes';
import { lazy, Suspense, useState } from 'react';
import { ErrorBoundary, SectionErrorFallback } from '@/components/error/ErrorBoundary';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Navigate, useSearchParams } from 'react-router';

import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
const AffiliatePartnersManager = lazy(() =>
  import('@/components/admin/AffiliatePartnersManager').then((m) => ({
    default: m.AffiliatePartnersManager,
  })),
);
const MerchantsManager = lazy(() =>
  import('@/components/admin/affiliate/MerchantsManager').then((m) => ({
    default: m.MerchantsManager,
  })),
);
const HotelsManager = lazy(() =>
  import('@/components/admin/business/HotelsManager').then((m) => ({ default: m.HotelsManager })),
);
const BrandsManager = lazy(() =>
  import('@/components/admin/business/BrandsManager').then((m) => ({ default: m.BrandsManager })),
);
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
const TABS = ['directory', 'hotels', 'merchants', 'brands', 'partners'] as const;
type Tab = (typeof TABS)[number];

export default function OrganisationsWorkspace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'directory';
  const [count, setCount] = useState<HTMLSpanElement | null>(null);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [editingHotel, setEditingHotel] = useState(false);
  const hotelOpen = tab === 'hotels' && editingHotel;
  const activeId = tab === 'directory' ? 'organizations' : `workspace_${tab}`;
  // Link review moved to the Quality hub, where every review gate lives.
  // Declared below the hooks so hook order stays unconditional.
  if (tabParam === 'review') return <Navigate to="/admin/quality" replace />;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'tab') {
      next.delete('view');
      next.delete('edit');
    }
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => setParam('tab', v === 'directory' ? '' : v)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div hidden={hotelOpen}>
        <AdminArchetypeHeader
          title={tab === 'brands' ? 'Brands' : tab === 'hotels' ? 'Hotels' : 'Organisations'}
          marker={
            tab === 'brands' ? (
              <ContentBullet id="marketplace_brands" size={38} icon={BadgeCheck} />
            ) : tab === 'hotels' ? (
              <ContentBullet id="hotels" size={38} />
            ) : undefined
          }
          count={<span ref={setCount} />}
          actions={<div ref={setActions} />}
        />
        <div>
          <TabsList className="h-auto flex-wrap overflow-visible">
            <TabsTrigger value="directory">Directory</TabsTrigger>
            <TabsTrigger value="hotels">Hotels</TabsTrigger>
            <TabsTrigger value="merchants">Merchants</TabsTrigger>
            <TabsTrigger value="brands">Brands</TabsTrigger>
            <TabsTrigger value="partners">Partners</TabsTrigger>
          </TabsList>
        </div>
      </div>

      <WorkspaceHeaderContext.Provider value={{ activeId, count, actions }}>
        <ErrorBoundary
          key={tab}
          section={'organisations-' + tab}
          fallback={({ onRetry }) => <SectionErrorFallback label={tab} onRetry={onRetry} />}
        >
          <Suspense fallback={<TrackLoader size={24} label="Loading tools" />}>
            <TabsContent value="hotels" className={hotelOpen ? 'mt-0' : undefined}>
              <HotelsManager onEditingChange={setEditingHotel} />
            </TabsContent>

            <TabsContent value="merchants">
              <MerchantsManager />
            </TabsContent>

            <TabsContent value="brands">
              <BrandsManager />
            </TabsContent>

            <TabsContent value="partners">
              <AffiliatePartnersManager embedded />
            </TabsContent>
          </Suspense>
        </ErrorBoundary>
        <TabsContent
          value="directory"
          forceMount
          hidden={tab !== 'directory'}
          className={`${tab === 'directory' ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col`}
        >
          <ContentListPanel
            contentTypeId="organizations"
            workspace
            hideHeader
            tools={<VenueExportButtons />}
          />
        </TabsContent>
      </WorkspaceHeaderContext.Provider>
    </Tabs>
  );
}

/**
 * Venues have no admin list of their own: /admin/venues and
 * /admin/content/venues both land on this directory, whose export covers the
 * `organizations` table only. These export the `venues` table itself, with
 * every column and record, including archived and merged venues.
 */
function VenueExportButtons() {
  return (['Excel', 'CSV'] as const).map((format) => (
    <ExportExcelButton
      key={format}
      format={format}
      label={`Export venues (${format})`}
      onExport={() => exportContentType(venueContentType, [], format)}
    />
  ));
}
