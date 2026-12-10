import type {
  useFlyerScan,
  AddFilesResult,
  ConnectionState,
  GroupProgress,
  ScanGroup,
} from '@/hooks/useFlyerScan';

export interface StagingControls {
  groups: ScanGroup[];
  groupProgress: Record<string, GroupProgress>;
  connection: ConnectionState;
  /** Flyers that failed while others produced results. */
  failedGroups: number;
  restored: boolean;
  onAddFiles: (files: File[], target?: { groupId?: string }) => AddFilesResult;
  onRemovePage: (pageId: string) => void;
  onRetryPage: (pageId: string) => void;
  onMerge: () => void;
  onSplit: (groupId: string) => void;
  onScan: () => void;
  /** Retry after an error (re-scans; finished flyers are not charged again). */
  onRetry: () => void;
  onBackToStaging: () => void;
}

/** The staging controls of a `useFlyerScan()` instance. */
export function stagingControls(scan: ReturnType<typeof useFlyerScan>): StagingControls {
  return {
    groups: scan.groups,
    groupProgress: scan.groupProgress,
    connection: scan.connection,
    failedGroups: scan.failedGroups,
    restored: scan.restored,
    onAddFiles: scan.addFiles,
    onRemovePage: scan.removePage,
    onRetryPage: scan.retryPage,
    onMerge: scan.mergeGroups,
    onSplit: scan.splitGroup,
    onScan: () => void scan.scanStaged(),
    onRetry: scan.retry,
    onBackToStaging: scan.backToStaging,
  };
}
