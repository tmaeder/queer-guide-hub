type Fetcher = (url: string, options?: RequestInit) => Promise<Response>;
export function isSubmittableUrl(value: string): boolean;
export function submissionUrls(values: unknown): string[];
export function checkPublicPage(url: string, fetcher?: Fetcher, checkOrigin?: string): Promise<void>;
export function submitIndexNow(
  values: unknown,
  key: string | undefined,
  fetcher?: Fetcher,
  options?: { checkOrigin?: string; skipPageChecks?: boolean },
): Promise<{
  submitted_at: string;
  http_status: number;
  urls: number;
  ownership_verified: boolean;
  accepted: boolean;
  indexing_confirmed: boolean;
  key_validation_pending: boolean;
}>;
