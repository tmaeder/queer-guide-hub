type Fetcher = (url: string, options?: RequestInit) => Promise<Response>;
export interface SitemapEntry {
  loc: string;
  lastmod?: string;
}
export type SubmissionState = Record<string, string>;
export function parseSitemap(xml: string): SitemapEntry[];
export function cutoffDate(sinceDays: number, now?: Date): string;
export function selectCandidates(
  entries: SitemapEntry[],
  options: { cutoff: string; state?: SubmissionState; max?: number },
): Array<Required<SitemapEntry>>;
export function pruneState(state: SubmissionState, now?: Date): SubmissionState;
export function run(options: {
  key: string | undefined;
  checkOrigin?: string;
  sinceDays?: number;
  max?: number;
  state?: SubmissionState;
  dryRun?: boolean;
  fetcher?: Fetcher;
  now?: Date;
}): Promise<{
  summary: {
    sitemap_urls: number;
    candidates: number;
    valid: number;
    rejected: Record<string, number>;
    submitted: number;
    batches: number;
    dry_run: boolean;
  };
  receipts: Array<Record<string, unknown>>;
  state: SubmissionState;
}>;
