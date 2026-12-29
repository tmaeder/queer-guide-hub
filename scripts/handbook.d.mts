export interface HandbookSource {
  file?: string;
  json?: string;
  key?: string;
  dir?: string;
  match?: string;
}
export interface HandbookChange {
  label: string;
  change: 'new' | 'changed' | 'gone';
  was?: string;
}
export function fingerprint(root: string, sources: HandbookSource[]): Record<string, string>;
export function changes(
  reviewed: Record<string, string>,
  current: Record<string, string>,
): HandbookChange[];
export function languageProblems(root: string, page: string): string[];
