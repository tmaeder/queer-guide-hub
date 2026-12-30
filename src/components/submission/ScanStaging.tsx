/**
 * ScanStaging — the pages a user has added, grouped into flyers, before and
 * while they are scanned.
 *
 * A flyer is a group of pages read in ONE scan, so the back side's address and
 * the front side's date end up in the same item instead of two half-items.
 * Each page uploads as soon as it is added; the tile shows that, so by the time
 * the user presses Scan the slow part is usually done.
 */

import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { TrackLoader } from '@/components/transit/TrackLoader';
import {
  AlertCircle,
  Camera,
  Check,
  FileText,
  Layers,
  Plus,
  RotateCcw,
  Upload,
  WifiOff,
  X,
} from '@/components/icons';
import { MAX_PAGES_PER_SCAN } from '@/lib/fileExtractors';
import type { ConnectionState, GroupProgress, ScanGroup, ScanPage } from '@/hooks/useFlyerScan';

// ── Connection banner ─────────────────────────────────────────────────

export function ConnectionNotice({ connection }: { connection: ConnectionState }) {
  const { t } = useTranslation();
  if (connection === 'ok') return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-2 rounded-element bg-muted px-4 py-2 text-xs"
    >
      {connection === 'offline' ? (
        <WifiOff size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      ) : (
        <RotateCcw size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      )}
      <span>
        {connection === 'offline'
          ? t(
              'contribute.scan.offline',
              "You're offline. The scan carries on when you're back online.",
            )
          : t('contribute.scan.retrying', 'Connection interrupted. Trying again…')}
      </span>
    </div>
  );
}

// ── Page tile ─────────────────────────────────────────────────────────

function PageTile({
  page,
  index,
  onRemove,
  onRetry,
  removable,
}: {
  page: ScanPage;
  index: number;
  onRemove: () => void;
  onRetry: () => void;
  removable: boolean;
}) {
  const { t } = useTranslation();
  const label = t('contribute.scan.pageLabel', { n: index + 1, defaultValue: 'Page {{n}}' });
  const busy = page.status === 'preparing' || page.status === 'uploading';

  return (
    <li className="relative h-28 w-20 shrink-0" data-testid="scan-page">
      <div className="relative h-full w-full overflow-hidden rounded-element bg-muted">
        {page.previewUrl ? (
          <img
            src={page.previewUrl}
            alt={`${label}: ${page.fileName}`}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 px-0.5 text-center">
            <FileText size={20} aria-hidden="true" />
            <span className="line-clamp-2 break-all text-3xs text-muted-foreground">
              {page.fileName}
            </span>
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-0.5 bg-background/85 px-0.5.5 py-0.5">
          <span className="text-3xs font-semibold">{label}</span>
          {busy && (
            <TrackLoader size={12} label={t('contribute.scan.pageUploading', 'Uploading')} />
          )}
          {page.status === 'ready' && (
            <Check size={12} aria-label={t('contribute.scan.pageReady', 'Uploaded')} />
          )}
          {page.status === 'failed' && (
            <AlertCircle
              size={12}
              className="text-destructive"
              aria-label={t('contribute.scan.pageFailed', 'Upload failed')}
            />
          )}
        </div>
      </div>
      {page.status === 'failed' && (
        <button
          type="button"
          onClick={onRetry}
          className="absolute inset-x-2 top-1/2 flex -translate-y-1/2 items-center justify-center gap-0.5 rounded-element bg-foreground px-0.5 text-3xs font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw size={10} aria-hidden="true" />
          {t('contribute.scan.retryPage', 'Retry')}
        </button>
      )}
      {removable && (
        // 44px tap target (the site-wide minimum) around a 24px visual dot.
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('contribute.scan.removePage', {
            n: index + 1,
            defaultValue: 'Remove page {{n}}',
          })}
          className="group/remove absolute -right-4 -top-4 flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-background bg-foreground text-background group-focus-visible/remove:ring-2 group-focus-visible/remove:ring-ring">
            <X size={12} aria-hidden="true" />
          </span>
        </button>
      )}
    </li>
  );
}

// ── Staging ───────────────────────────────────────────────────────────

export interface ScanStagingProps {
  groups: ScanGroup[];
  isTouch: boolean;
  restored: boolean;
  onAddPhoto: (groupId?: string) => void;
  onAddFile: (groupId?: string) => void;
  onDropFiles: (files: FileList, groupId?: string) => void;
  onRemovePage: (pageId: string) => void;
  onRetryPage: (pageId: string) => void;
  onMerge: () => void;
  onSplit: (groupId: string) => void;
  onScan: () => void;
  onReset: () => void;
}

export function ScanStaging({
  groups,
  isTouch,
  restored,
  onAddPhoto,
  onAddFile,
  onDropFiles,
  onRemovePage,
  onRetryPage,
  onMerge,
  onSplit,
  onScan,
  onReset,
}: ScanStagingProps) {
  const { t } = useTranslation();
  const pages = groups.flatMap((g) => g.pages);
  const pendingPages = pages.filter((p) => p.status === 'preparing' || p.status === 'uploading');
  const usable = pages.some((p) => p.status !== 'failed');
  const canMerge = groups.length > 1 && pages.length <= MAX_PAGES_PER_SCAN;

  const scanLabel =
    groups.length > 1
      ? t('contribute.scan.scanFlyers', {
          count: groups.length,
          defaultValue: 'Scan {{count}} flyers',
        })
      : pages.length > 1
        ? t('contribute.scan.scanPages', {
            count: pages.length,
            defaultValue: 'Scan flyer ({{count}} pages)',
          })
        : t('contribute.scan.scan', 'Scan');

  return (
    <div className="flex flex-col gap-4">
      {restored && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('contribute.scan.restored', 'Your unfinished scan was restored.')}
        </p>
      )}
      {groups.map((group, gi) => {
        const full = group.pages.length >= MAX_PAGES_PER_SCAN;
        const title =
          groups.length > 1
            ? t('contribute.scan.flyerN', { n: gi + 1, defaultValue: 'Flyer {{n}}' })
            : t('contribute.scan.yourFlyer', 'Your flyer');
        return (
          <section
            key={group.id}
            aria-label={title}
            data-testid="scan-group"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files.length > 0) onDropFiles(e.dataTransfer.files, group.id);
            }}
            className="rounded-container bg-card p-4 shadow-soft"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold">
                {title}
                <span className="font-normal text-muted-foreground">
                  {' · '}
                  {t('contribute.scan.pageCount', {
                    count: group.pages.length,
                    defaultValue: '{{count}} pages',
                  })}
                </span>
              </p>
              {group.pages.length > 1 && (
                <Button variant="ghost" size="sm" onClick={() => onSplit(group.id)}>
                  {t('contribute.scan.separate', 'Separate pages')}
                </Button>
              )}
            </div>
            <ul className="mt-4 flex flex-wrap gap-4">
              {group.pages.map((page, pi) => (
                <PageTile
                  key={page.id}
                  page={page}
                  index={pi}
                  removable
                  onRemove={() => onRemovePage(page.id)}
                  onRetry={() => onRetryPage(page.id)}
                />
              ))}
              {!full && (
                <li className="flex h-28 w-20 shrink-0 flex-col gap-2">
                  {isTouch ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onAddPhoto(group.id)}
                        className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-element bg-foreground text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        <Camera size={16} aria-hidden="true" />
                        <span className="text-3xs font-semibold">
                          {t('contribute.scan.addPagePhoto', 'Add page')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddFile(group.id)}
                        aria-label={t('contribute.scan.addPageFileLabel', 'Add a page from a file')}
                        className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-element bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        <Upload size={16} aria-hidden="true" />
                        <span className="text-3xs font-semibold">
                          {t('contribute.scan.addPageFile', 'From file')}
                        </span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onAddFile(group.id)}
                      className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-element bg-surface-container px-0.5 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <Plus size={18} aria-hidden="true" />
                      <span className="text-3xs font-semibold">
                        {t('contribute.scan.addPage', 'Add page')}
                      </span>
                    </button>
                  )}
                </li>
              )}
            </ul>
            {gi === 0 && group.pages.length === 1 && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t(
                  'contribute.scan.addPageHint',
                  'Has a back side or more pages? Add them here so they are read together.',
                )}
              </p>
            )}
          </section>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => onAddFile()}>
          <Plus size={14} aria-hidden="true" />
          {t('contribute.scan.addFlyer', 'Add another flyer')}
        </Button>
        {canMerge && (
          <Button variant="outline" size="sm" onClick={onMerge}>
            <Layers size={14} aria-hidden="true" />
            {t('contribute.scan.combine', 'Combine into one flyer')}
          </Button>
        )}
      </div>

      <Button size="lg" onClick={onScan} disabled={!usable} className="w-full">
        {scanLabel}
      </Button>
      <p className="text-center text-xs text-muted-foreground" aria-live="polite">
        {pendingPages.length > 0
          ? t('contribute.scan.uploadingPages', {
              count: pendingPages.length,
              defaultValue: 'Uploading {{count}} pages. You can keep adding pages.',
            })
          : t('contribute.scan.readyToScan', 'All pages uploaded.')}
      </p>
      <Button variant="ghost" size="sm" onClick={onReset} className="self-center">
        {t('contribute.scan.startOver', 'Start over')}
      </Button>
    </div>
  );
}

// ── Progress ──────────────────────────────────────────────────────────

export function ScanProgress({
  groups,
  groupProgress,
  connection,
}: {
  groups: ScanGroup[];
  groupProgress: Record<string, GroupProgress>;
  connection: ConnectionState;
}) {
  const { t } = useTranslation();
  const done = groups.filter((g) => groupProgress[g.id] === 'done').length;
  const heading =
    groups.length > 1
      ? t('contribute.scan.readingFlyers', {
          done,
          total: groups.length,
          defaultValue: 'Reading flyers: {{done}} of {{total}} done',
        })
      : t('contribute.scan.analyzing', 'Reading the details…');

  const statusText = (p: GroupProgress | undefined) => {
    switch (p) {
      case 'uploading':
        return t('contribute.scan.stepUploading', 'Uploading');
      case 'analyzing':
        return t('contribute.scan.stepReading', 'Reading');
      case 'done':
        return t('contribute.scan.stepDone', 'Done');
      case 'failed':
        return t('contribute.scan.stepFailed', 'Failed');
      default:
        return t('contribute.scan.stepQueued', 'Waiting');
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft">
      <div className="flex flex-col items-center gap-4">
        <TrackLoader size={32} label={heading} />
        <p className="text-sm font-medium" aria-live="polite">
          {heading}
        </p>
      </div>
      {groups.length > 1 && (
        <ul className="flex flex-col gap-2">
          {groups.map((g, gi) => {
            const progress = groupProgress[g.id];
            const cover = g.pages.find((p) => p.previewUrl)?.previewUrl;
            return (
              <li key={g.id} className="flex items-center gap-4 text-sm">
                <span className="h-10 w-8 shrink-0 overflow-hidden rounded-badge bg-muted">
                  {cover && <img src={cover} alt="" className="h-full w-full object-contain" />}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {t('contribute.scan.flyerN', { n: gi + 1, defaultValue: 'Flyer {{n}}' })}
                  <span className="text-muted-foreground">
                    {' · '}
                    {t('contribute.scan.pageCount', {
                      count: g.pages.length,
                      defaultValue: '{{count}} pages',
                    })}
                  </span>
                </span>
                <span
                  className={`flex items-center gap-0.5 text-xs ${
                    progress === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                  }`}
                >
                  {progress === 'done' && <Check size={12} aria-hidden="true" />}
                  {progress === 'failed' && <AlertCircle size={12} aria-hidden="true" />}
                  {statusText(progress)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <ConnectionNotice connection={connection} />
      <p className="text-center text-xs text-muted-foreground">
        {t(
          'contribute.scan.keepOpenHint',
          'If you switch apps or lose signal, the scan picks up where it left off.',
        )}
      </p>
    </div>
  );
}
