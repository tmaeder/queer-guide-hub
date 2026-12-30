import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AlertTriangle, Copy, Database, Images, Trash2, Zap } from '@/components/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useUnifiedMedia, PAGE_SIZE } from '@/hooks/useUnifiedMedia';
import { useMediaMutations } from '@/hooks/useMediaMutations';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import type {
  UnifiedMediaItem,
  ViewMode,
  SortBy,
  SortDir,
  StatusFilter,
  EntityTypeFilter,
  FormatFilter,
  SourceTypeFilter,
  AccessLevelFilter,
  BrandCategoryFilter,
} from './types';
import { MediaToolbar } from './MediaToolbar';
import { MediaGrid } from './MediaGrid';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { MediaUploadZone } from './MediaUploadZone';
import { QuickShareMediaFolder } from './QuickShareMediaFolder';
import { DuplicateFinderPanel } from './DuplicateFinderPanel';
import { StorageBreakdown } from './StorageBreakdown';

export function MediaLibrary() {
  const { isAdmin, loading: rolesLoading } = useAdminRoles();
  const { toast } = useToast();
  const mutations = useMediaMutations();

  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [entityTypeFilter, setEntityTypeFilter] = useState<EntityTypeFilter>('all');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<SourceTypeFilter>('all');
  const [accessFilter, setAccessFilter] = useState<AccessLevelFilter>('all');
  const [brandCategoryFilter, setBrandCategoryFilter] = useState<BrandCategoryFilter>('all');
  const [searchParams, setSearchParams] = useSearchParams();
  const tagFilter = [
    ...new Set(
      searchParams
        .getAll('tag')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const [sortBy, setSortBy] = useState<SortBy>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('library');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data, isLoading, isError, refetch } = useUnifiedMedia({
    page,
    search: debouncedSearch,
    statusFilter,
    entityTypeFilter,
    formatFilter,
    sourceTypeFilter,
    accessFilter,
    brandCategoryFilter,
    tagFilter,
    sortBy,
    sortDir,
    enabled: isAdmin,
  });

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  // Wait for the role fetch before deciding — otherwise the denial flashes on load.
  if (rolesLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <TrackLoader size={32} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <Alert>
        <AlertTriangle size={16} />
        <AlertDescription>Admin access required.</AlertDescription>
      </Alert>
    );
  }

  const toggleItemSelection = (itemId: string) => {
    const next = new Set(selectedItems);
    if (next.has(itemId)) next.delete(itemId);
    else next.add(itemId);
    setSelectedItems(next);
  };

  const handleStar = (item: UnifiedMediaItem) => {
    mutations.toggleStar.mutate(item);
  };

  const handleBulkDelete = () => {
    const toDelete = items.filter((i) => selectedItems.has(i.id) && i.usage_count === 0);
    if (toDelete.length === 0) {
      toast({
        title: 'No deletable items selected',
        description: 'Items in use cannot be deleted.',
        variant: 'destructive',
      });
      return;
    }
    mutations.bulkDelete.mutate(toDelete, {
      onSuccess: () => {
        setSelectedItems(new Set());
        setBulkMode(false);
      },
    });
    setDeleteDialogOpen(false);
  };

  const handleBulkOptimize = async () => {
    toast({ title: 'Optimization started', description: 'Processing pending images...' });
    try {
      const { error } = await supabase.functions.invoke('optimize-images-batch', {
        body: { batch_size: 30 },
      });
      if (error) throw error;
      toast({ title: 'Optimization complete' });
      refetch();
    } catch {
      toast({ title: 'Optimization failed', variant: 'destructive' });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Archetype A (grid view). Title was an <h4 className="text-2xl
        font-bold"> — wrong heading level, off-scale size. The item count is the
        index's count line and rides with the title.

        `max-w-screen-lg mx-auto p-6` is gone: AdminShell's <main> already caps
        and gutters admin content, and this wrapper was imposing a SECOND,
        narrower cap on top of it. */}
      <AdminArchetypeHeader
        title={
          <span className="flex items-center gap-4">
            Media &amp; Assets
            <span className="text-13 font-normal text-muted-foreground">
              {isError
                ? 'Count unavailable'
                : isLoading
                  ? 'Loading…'
                  : totalCount.toLocaleString() + ' items'}
            </span>
          </span>
        }
        actions={
          <>
            {tagFilter.length === 1 && (
              <QuickShareMediaFolder key={tagFilter[0]} tag={tagFilter[0]} />
            )}
            <Button variant="ghost" size="sm" asChild>
              <a href="/brand" target="_blank" rel="noopener noreferrer">
                Brand guidelines
              </a>
            </Button>
            <Button variant="outline" size="sm" onClick={handleBulkOptimize}>
              <Zap size={14} className="mr-1" />
              Optimize All
            </Button>
          </>
        }
      />

      {/* Upload Zone */}
      <MediaUploadZone />

      {/* Tabs: Library / Duplicates / Storage */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="library" className="gap-1.5">
            <Images size={14} aria-hidden />
            Library
          </TabsTrigger>
          <TabsTrigger value="duplicates" className="gap-1.5">
            <Copy size={14} aria-hidden />
            Duplicates
          </TabsTrigger>
          <TabsTrigger value="storage" className="gap-1.5">
            <Database size={14} aria-hidden />
            Storage
          </TabsTrigger>
        </TabsList>

        <TabsContent value="library" className="flex flex-col gap-4 mt-4">
          <MediaToolbar
            search={search}
            onSearchChange={setSearch}
            statusFilter={statusFilter}
            onStatusFilterChange={(v) => {
              setStatusFilter(v);
              setPage(0);
            }}
            entityTypeFilter={entityTypeFilter}
            onEntityTypeFilterChange={(v) => {
              setEntityTypeFilter(v);
              setPage(0);
            }}
            formatFilter={formatFilter}
            onFormatFilterChange={(v) => {
              setFormatFilter(v);
              setPage(0);
            }}
            sourceTypeFilter={sourceTypeFilter}
            onSourceTypeFilterChange={(v) => {
              setSourceTypeFilter(v);
              setPage(0);
            }}
            accessFilter={accessFilter}
            onAccessFilterChange={(v) => {
              setAccessFilter(v);
              setPage(0);
            }}
            brandCategoryFilter={brandCategoryFilter}
            onBrandCategoryFilterChange={(v) => {
              setBrandCategoryFilter(v);
              setPage(0);
            }}
            tagFilter={tagFilter}
            onTagFilterChange={(v) => {
              setSearchParams(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete('tag');
                  v.forEach((tag) => next.append('tag', tag));
                  return next;
                },
                { replace: true },
              );
              setPage(0);
            }}
            sortBy={sortBy}
            onSortByChange={(v) => {
              setSortBy(v);
              setPage(0);
            }}
            sortDir={sortDir}
            onSortDirToggle={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            bulkMode={bulkMode}
            onBulkModeToggle={() => {
              setBulkMode(!bulkMode);
              if (bulkMode) setSelectedItems(new Set());
            }}
            onRefresh={() => refetch()}
          />

          {/* Bulk actions bar */}
          {bulkMode && selectedItems.size > 0 && (
            <div className="flex items-center justify-between p-4 bg-muted">
              <div className="flex items-center gap-4">
                <Checkbox
                  checked={selectedItems.size === items.length && items.length > 0}
                  onCheckedChange={(checked) => {
                    if (checked) setSelectedItems(new Set(items.map((i) => i.id)));
                    else setSelectedItems(new Set());
                  }}
                />
                <span className="text-sm">{selectedItems.size} selected</span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setDeleteDialogOpen(true)}>
                  <Trash2 size={14} className="mr-1" />
                  Delete
                </Button>
              </div>
            </div>
          )}

          {isError ? (
            <div role="alert" className="flex items-center gap-4">
              Could not load media.
              <Button variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <MediaGrid
              loading={isLoading}
              items={items}
              viewMode={viewMode}
              bulkMode={bulkMode}
              selectedItems={selectedItems}
              onToggleSelect={toggleItemSelection}
              onStar={handleStar}
            />
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} of{' '}
                {totalCount.toLocaleString()}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="duplicates" className="mt-4">
          <DuplicateFinderPanel />
        </TabsContent>

        <TabsContent value="storage" className="mt-4">
          <StorageBreakdown />
        </TabsContent>
      </Tabs>

      {/* Bulk delete dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedItems.size} items?</AlertDialogTitle>
            <AlertDialogDescription>
              Items currently in use will be skipped. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default MediaLibrary;
