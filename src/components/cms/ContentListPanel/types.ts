/**
 * Shared types and pure helpers for ContentListPanel.
 */

import type { ContentTypeConfig } from '@/types/cms';

export interface ListItem {
  id: string;
  title: string;
  description?: string;
  updatedAt?: string;
  contentType: string;
  contentTypeLabel: string;
  contentTypeColor: string;
  status?: string;
  raw?: Record<string, unknown>;
}

export type SortField = string;
export type SortDir = 'asc' | 'desc';

export type DateRange = { from?: string; to?: string };
export type NumberRange = { min?: number; max?: number };
export type FilterValue = string | boolean | DateRange | NumberRange | undefined;
export type FilterState = Record<string, FilterValue>;

/** Views every content type gets. Table is the default and always available. */
export type ContentView = 'table' | 'gallery' | 'board' | 'timeline' | 'calendar';

export interface PersistedState {
  /** Remembered per content type, so a chosen view survives navigation. */
  view?: ContentView;
  /** Board grouping column, remembered alongside the view. */
  groupBy?: string | null;
  /** Column the date views plot against, remembered alongside the view. */
  dateField?: string | null;
  /** Ordered; array order is precedence. */
  sorts?: unknown[];
  /** Ordered list; see the note in useContentListController. */
  filters?: unknown[];
  /** Ordered list of VISIBLE field names. */
  columns?: unknown[];
}

export function loadPersistedState(key: string): PersistedState | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Takes PersistedState so a new remembered key needs one edit, not two. */
export function persistState(key: string, state: PersistedState) {
  try {
    sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    /* sessionStorage unavailable */
  }
}

export function relativeTime(dateStr: string): string {
  const d = new Date(dateStr);
  const now = Date.now();
  const then = d.getTime();
  const diffSec = Math.floor((now - then) / 1000);

  // The absolute date, which is also the tail of the past ladder below.
  const absolute = () => {
    const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString('en-US', opts);
  };

  // A FUTURE timestamp has a negative diff, which the past-relative ladder
  // below reports as 'just now' — so every upcoming event date read as
  // happening right this second. Show the date instead. The 60s tolerance
  // keeps ordinary clock skew in the 'just now' bucket.
  if (diffSec < -60) return absolute();

  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return absolute();
}

/**
 * One database row -> one ListItem. Shared so the list query and the
 * server-grouped board produce identical shapes; they used to diverge because
 * the mapping was written inline in the fetch.
 */
export function toListItem(row: Record<string, unknown>, ct: ContentTypeConfig): ListItem {
  return {
    id: row[ct.primaryKey] as string,
    title: (row[ct.titleField] as string) || '(Untitled)',
    description: ct.descriptionField ? (row[ct.descriptionField] as string | undefined) : undefined,
    updatedAt: row.updated_at as string | undefined,
    contentType: ct.editorContentType ?? ct.id,
    contentTypeLabel: ct.label.singular,
    contentTypeColor: ct.color,
    status: ct.listStatus?.(row) ?? extractStatus(row, ct),
    raw: row,
  };
}

/** Get the status/workflow field value from raw row data. */
export function extractStatus(
  row: Record<string, unknown>,
  _ct?: ContentTypeConfig,
): string | undefined {
  if ('workflow_state' in row && typeof row.workflow_state === 'string') return row.workflow_state;
  if ('status' in row && typeof row.status === 'string') return row.status;
  if ('visibility' in row && typeof row.visibility === 'string') return row.visibility;
  if ('verification_status' in row && typeof row.verification_status === 'string')
    return row.verification_status;
  return undefined;
}

const STATUS_FIELDS = ['workflow_state', 'status', 'visibility', 'verification_status'] as const;

/**
 * Resolve the real writable field behind the generic Status column.
 *
 * A status-like value can be present in a joined/select payload without being
 * part of the content type's editable schema. Requiring both the row value and
 * a registry field prevents the universal Status cell from offering an editor
 * that has nowhere safe to save.
 */
export function resolveStatusField(
  row: Record<string, unknown> | undefined,
  config: ContentTypeConfig | null | undefined,
): string | null {
  if (!row || !config) return null;
  return (
    STATUS_FIELDS.find(
      (name) =>
        Object.prototype.hasOwnProperty.call(row, name) &&
        config.fields.some((field) => field.name === name),
    ) ?? null
  );
}

export type StatusTone = 'live' | 'review' | 'blocked' | 'off' | 'none';

export interface RowStatus {
  tone: StatusTone;
  label: string;
}

const STATUS_TONES: Record<Exclude<StatusTone, 'none'>, readonly string[]> = {
  live: [
    'active',
    'published',
    'public',
    'approved',
    'verified',
    'listed',
    'live',
    'confirmed',
    'reviewed',
  ],
  review: [
    'pending',
    'review',
    'in_review',
    'under_review',
    'needs_review',
    'restricted',
    'postponed',
    'unverified',
    'unconfirmed',
    'new',
    'open',
    'planned',
    'in_progress',
  ],
  blocked: ['rejected', 'cancelled'],
  off: [
    'draft',
    'archived',
    'unlisted',
    'private',
    'hidden',
    'inactive',
    'expired',
    'sold',
    'sold_out',
    'completed',
    'resolved',
    'deprecated',
    'merged',
  ],
};

/**
 * The one status a list row shows. Archived wins over everything, and a row the
 * public cannot see never reads as live. A value nobody has classified gets the
 * neutral `none` mark with its own word, not a false "live".
 */
export function resolveRowStatus(
  status: string | undefined,
  { archivedLabel, hiddenLabel }: { archivedLabel?: string; hiddenLabel?: string } = {},
): RowStatus {
  if (archivedLabel) return { tone: 'off', label: archivedLabel };
  const value = status?.toLowerCase();
  const tones = Object.keys(STATUS_TONES) as (keyof typeof STATUS_TONES)[];
  const tone = (value && tones.find((t) => STATUS_TONES[t].includes(value))) || 'none';
  if (hiddenLabel && (tone === 'live' || tone === 'none')) {
    return { tone: 'off', label: getStatusLabel(hiddenLabel) };
  }
  return { tone, label: getStatusLabel(status) || 'No status' };
}

/**
 * The token expression for a status, WITHOUT the hsl() wrapper, so callers can
 * compose an alpha instead of concatenating one onto a finished colour.
 */
function statusToken(status: string | undefined): { token: string; alpha: number } | null {
  if (!status) return null;
  const s = status.toLowerCase();
  if (['published', 'active', 'public', 'verified'].includes(s))
    return { token: 'var(--foreground)', alpha: 1 };
  if (['draft', 'pending'].includes(s)) return { token: 'var(--muted-foreground)', alpha: 1 };
  if (['review', 'restricted'].includes(s)) return { token: 'var(--foreground)', alpha: 0.55 };
  if (['archived', 'expired', 'sold', 'completed', 'rejected'].includes(s))
    return { token: 'var(--muted-foreground)', alpha: 1 };
  if (['cancelled'].includes(s)) return { token: 'var(--destructive)', alpha: 1 };
  return { token: 'var(--muted-foreground)', alpha: 1 };
}

export function getStatusColor(status: string | undefined): string {
  const t = statusToken(status);
  if (!t) return 'transparent';
  return t.alpha === 1 ? `hsl(${t.token})` : `hsl(${t.token} / ${t.alpha})`;
}

/**
 * Faint background tint for a status badge.
 *
 * Callers used to build this by appending the hex alpha `1A` to
 * `getStatusColor(...)`. That worked while the palette was hex, but the
 * monochrome refactor made these `hsl(var(--x))`, and `hsl(var(--x))1A` is
 * invalid: `var()` defers validation to computed-value time, where the trailing
 * garbage makes the whole declaration drop. Verified in Chromium — it computes
 * to `rgba(0, 0, 0, 0)`, so the tint silently disappeared everywhere.
 */
export function getStatusTint(status: string | undefined): string {
  const t = statusToken(status);
  return t ? `hsl(${t.token} / 0.1)` : 'transparent';
}

/** Same fix for a content type's own colour, which is also `hsl(var(--x))`. */
export function tintOf(color: string | undefined): string {
  if (!color) return 'transparent';
  const m = /^hsl\(\s*(.+?)\s*\)$/.exec(color.trim());
  if (!m) return 'transparent';
  // Drop any existing alpha before adding ours.
  return `hsl(${m[1].split('/')[0].trim()} / 0.1)`;
}

export function getStatusLabel(status: string | undefined): string {
  if (!status) return '';
  return (status.charAt(0).toUpperCase() + status.slice(1)).replace(/_/g, ' ');
}
