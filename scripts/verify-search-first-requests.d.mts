export interface FirstRequestCase {
  path: string;
  body: { query: string; types?: string[]; [key: string]: unknown };
  field: string;
  deadline: number;
}
export interface FirstRequestResult {
  path: string;
  query: string;
  status?: number;
  count?: number;
  passed: boolean;
  error?: string;
  ms: number;
}
export const FIRST_REQUEST_CASES: FirstRequestCase[];
export function verifyFirstRequests(
  baseUrl: string,
  request?: typeof fetch,
  cases?: FirstRequestCase[],
): Promise<{
  checkedAt: string;
  baseUrl: string;
  retries: 0;
  results: FirstRequestResult[];
  passed: boolean;
}>;
