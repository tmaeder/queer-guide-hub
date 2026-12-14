import { ReviewImage } from '@/components/admin/review-workspace/ReviewMedia';
import { isImageUrl } from './imageUrl';
import { LinkPreview } from './LinkPreview';
import { FieldRenderer } from '@/components/cms/fields/FieldRenderer';
import { StructuredValueView } from '@/components/cms/fields/structured/StructuredValueView';
import { RenderedContent } from '@/components/cms/fields/RenderedContent';
import {
  contentKind,
  normalizeStructured,
} from '@/components/cms/fields/structured/structuredValue';
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Save } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { GovernanceLocationField, GovernanceTagsField } from './GovernanceFieldControls';
import { fieldControlKind } from './governanceFieldControlUtils';
import { GovernanceTaxonomySelectField } from './GovernanceTaxonomySelectField';

const PRIORITY_FIELDS = [
  'name',
  'title',
  'description',
  'content',
  'category',
  'address',
  'city',
  'country',
  'website',
  'url',
  'phone',
  'email',
  'tags',
  'opening_hours',
  'accessibility',
];

const TECHNICAL_FIELDS = new Set([
  'id',
  'source_id',
  'sourceid',
  'entity_id',
  'entityid',
  'entity_type',
  'entitytype',
  'source_name',
  'sourcename',
  'created_at',
  'updated_at',
  'metadata',
]);

/**
 * Entity types that have geography, so a missing `location` is a GAP rather
 * than an absence. Singular, matching `fieldControlKind`'s own normalisation.
 */
const GEO_BEARING_ENTITIES = new Set(['venue', 'event', 'stay', 'hotel', 'organization']);

/**
 * Entries for the editor, with an empty `location` synthesized when a
 * geo-bearing row has none.
 *
 * WHY. The filter below drops every null/undefined/empty entry, so a field a
 * row does NOT have is not rendered as missing — it is simply absent, and there
 * is no "missing field" affordance anywhere in the panel. For geography that
 * compounded: `GovernanceLocationField` already has Postal code, Timezone,
 * Latitude and Longitude inputs and a map, but it renders only when a non-empty
 * `location` object survives the filter. So the rows a reviewer most needed to
 * complete — the ones queued BECAUSE their location is empty — were the exact
 * rows that offered no location control at all, and the reviewer had no way to
 * add one.
 *
 * An empty object is enough: `{}` is truthy and non-array, which is what the
 * render gate tests, and `update_staging_review_fields` merges with `||` so a
 * brand-new key is already accepted by the write path. The gap was purely
 * client-side.
 */
function withExpectedLocation(
  data: Record<string, unknown>,
  entityType: string | undefined,
): [string, unknown][] {
  const entries = Object.entries(data);
  const normalized = entityType?.replace(/s$/, '').toLowerCase();
  if (!normalized || !GEO_BEARING_ENTITIES.has(normalized)) return entries;

  const existing = data.location;
  const hasUsableLocation =
    existing !== null &&
    existing !== undefined &&
    typeof existing === 'object' &&
    !Array.isArray(existing) &&
    Object.keys(existing as Record<string, unknown>).length > 0;
  if (hasUsableLocation) return entries;

  // Replace rather than append, so a row carrying `location: null` or
  // `location: {}` does not end up with the key twice.
  return [...entries.filter(([key]) => key !== 'location'), ['location', {}]];
}

function humanizeField(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (letter) => letter.toUpperCase());
}

function safeHttpUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function displayString(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) ? new Date(value) : null;
  if (date && !Number.isNaN(date.getTime())) {
    return date.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(value.includes('T') ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }
  return value;
}

export function StructuredValue({
  value: original,
  depth = 0,
  field,
}: {
  value: unknown;
  depth?: number;
  field?: string;
}) {
  const value = normalizeStructured(original);
  if (contentKind(value) === 'unreadable') return <StructuredValueView value={value} />;
  if (contentKind(value) === 'richtext') return <RenderedContent value={value} />;
  if (value === null || value === undefined || value === '') {
    return (
      <span className="text-muted-foreground" aria-label="Not provided">
        —
      </span>
    );
  }
  if (typeof value === 'boolean') return <span>{value ? 'Yes' : 'No'}</span>;
  if (typeof value === 'number') return <span className="tabular-nums">{value}</span>;
  if (typeof value === 'string') {
    const safeUrl = safeHttpUrl(value);
    if (safeUrl && isImageUrl(safeUrl, field)) {
      return (
        <ReviewImage key={safeUrl} src={safeUrl} label={field ? humanizeField(field) : 'Image'} />
      );
    }
    if (safeUrl) {
      return (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 break-all underline decoration-border underline-offset-2 hover:decoration-foreground"
          >
            {value.replace(/^https?:\/\//, '')}
            <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
          </a>
          <LinkPreview url={safeUrl} />
        </span>
      );
    }
    return <span className="whitespace-pre-wrap break-words">{displayString(value)}</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">None</span>;
    return (
      <span className="flex flex-wrap gap-1.5">
        {value.map((entry, index) => (
          <span key={`${String(entry)}-${index}`} className="rounded-badge bg-muted px-2 py-0.5">
            <StructuredValue value={entry} depth={depth + 1} field={field} />
          </span>
        ))}
      </span>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, entry]) => entry !== null && entry !== undefined && entry !== '',
    );
    if (entries.length === 0) return <span className="text-muted-foreground">None</span>;
    return (
      <dl className={`grid min-w-0 gap-x-4 gap-y-2 ${depth === 0 ? 'sm:grid-cols-2' : ''}`}>
        {entries.map(([key, entry]) => (
          <div key={key} className="min-w-0">
            <dt className="text-2xs font-medium text-muted-foreground">{humanizeField(key)}</dt>
            <dd className="mt-0.5 min-w-0 text-13">
              <StructuredValue
                value={entry}
                depth={depth + 1}
                field={['value', 'url', 'src'].includes(key) ? field : key}
              />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span>{String(value)}</span>;
}

function editableValue(value: unknown): value is string | number | boolean | string[] {
  return (
    ['string', 'number', 'boolean'].includes(typeof value) ||
    (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
  );
}

function coerceValue(original: unknown, value: string | boolean): unknown {
  if (typeof original === 'boolean') return Boolean(value);
  if (typeof original === 'number') return value === '' ? null : Number(value);
  if (Array.isArray(original)) {
    return String(value)
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return value;
}

interface StructuredFieldEditorProps {
  data: Record<string, unknown>;
  entityType?: string;
  onSave: (changes: Record<string, unknown>) => Promise<void>;
  onDirtyChange?: (dirtyCount: number) => void;
  saving?: boolean;
  includeEmpty?: boolean;
  heading?: string;
  saveLabel?: string;
  inferLocation?: boolean;
  preserveDraftsOnRefresh?: boolean;
  description?: string;
}

export function StructuredFieldEditor({
  data,
  entityType,
  onSave,
  onDirtyChange,
  saving = false,
  includeEmpty = false,
  heading = 'Review fields',
  saveLabel,
  inferLocation = true,
  preserveDraftsOnRefresh = false,
  description = 'Correct the proposed content before approving.',
}: StructuredFieldEditorProps) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftState, setDraftState] = useState<{
    source: Record<string, unknown>;
    values: Record<string, unknown>;
  }>({
    source: data,
    values: {},
  });
  if (
    draftState.source !== data &&
    (!preserveDraftsOnRefresh || !Object.keys(draftState.values).length)
  )
    setDraftState({ source: data, values: {} });
  const drafts = draftState.source === data || preserveDraftsOnRefresh ? draftState.values : {};

  const entries = useMemo(
    () =>
      (inferLocation ? withExpectedLocation(data, entityType) : Object.entries(data))
        .filter(
          ([key, value]) =>
            !TECHNICAL_FIELDS.has(key.toLowerCase()) &&
            value !== null &&
            value !== undefined &&
            (includeEmpty || value !== ''),
        )
        .sort(([a], [b]) => {
          const ai = PRIORITY_FIELDS.indexOf(a);
          const bi = PRIORITY_FIELDS.indexOf(b);
          if (ai === -1 && bi === -1) return a.localeCompare(b);
          if (ai === -1) return 1;
          if (bi === -1) return -1;
          return ai - bi;
        }),
    [data, entityType, includeEmpty, inferLocation],
  );
  const dirtyCount = Object.keys(drafts).length;

  useEffect(() => {
    onDirtyChange?.(dirtyCount);
  }, [dirtyCount, onDirtyChange]);

  function updateField(key: string, original: unknown, value: string | boolean) {
    const next = coerceValue(original, value);
    updateTypedField(key, original, next);
  }

  function updateTypedField(key: string, original: unknown, next: unknown) {
    setDraftState((current) => {
      const values = { ...current.values };
      if (JSON.stringify(next) === JSON.stringify(original)) delete values[key];
      else values[key] = next;
      return { source: data, values };
    });
  }

  async function saveDrafts() {
    setSaveError(null);
    try {
      await onSave(drafts);
      setDraftState({ source: data, values: {} });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save changes. Try again.');
    }
  }

  return (
    <section aria-labelledby="review-fields-heading" className="border-t border-border">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-muted px-4 py-4">
        <div>
          <h3 id="review-fields-heading" className="text-base font-semibold">
            {heading}
          </h3>
          <p className="mt-1 max-w-prose text-xs text-muted-foreground">{description}</p>
        </div>
        {(dirtyCount > 0 || saveLabel) && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {dirtyCount > 0 && (
              <Button
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  setDraftState({ source: data, values: {} });
                  setSaveError(null);
                }}
              >
                Discard changes
              </Button>
            )}
            <Button size="sm" onClick={saveDrafts} disabled={saving || !dirtyCount}>
              <Save className="mr-1.5 size-3.5" aria-hidden="true" />
              {saving ? 'Saving…' : (saveLabel ?? `Save ${dirtyCount}`)}
            </Button>
          </div>
        )}
      </div>
      {saveError && (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {saveError}
        </p>
      )}
      <fieldset
        disabled={saving}
        aria-label={heading}
        className="grid gap-x-4 gap-y-4 p-4 xl:grid-cols-2"
      >
        {entries.map(([key, original]) => {
          const value = key in drafts ? drafts[key] : original;
          const controlKind = fieldControlKind(entityType, key);
          const isLong =
            ['description', 'bio', 'lgbti_details'].includes(key) ||
            (typeof original === 'string' && (original.length > 100 || original.includes('\n')));
          return (
            <div
              key={key}
              className={`min-w-0 space-y-1 ${isLong || controlKind === 'location' || (typeof original === 'object' && !Array.isArray(original)) ? 'xl:col-span-2' : ''}`}
            >
              <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                {humanizeField(key)}
                {key in drafts && <span className="text-foreground">Edited</span>}
                {isLong && (
                  <span className="ml-auto tabular-nums">
                    {String(value ?? '').trim().length} characters
                  </span>
                )}
              </span>
              {controlKind === 'venue-category' || controlKind === 'event-type' ? (
                <GovernanceTaxonomySelectField
                  kind={controlKind}
                  ariaLabel={humanizeField(key)}
                  value={String(value ?? '')}
                  onChange={(next) => updateTypedField(key, original, next)}
                />
              ) : controlKind === 'tags' && Array.isArray(value) ? (
                <GovernanceTagsField
                  value={value.filter((entry): entry is string => typeof entry === 'string')}
                  onChange={(next) => updateTypedField(key, original, next)}
                />
              ) : controlKind === 'location' &&
                value &&
                typeof value === 'object' &&
                !Array.isArray(value) ? (
                <GovernanceLocationField
                  value={value as Record<string, unknown>}
                  onChange={(next) => updateTypedField(key, original, next)}
                />
              ) : contentKind(value) !== 'text' ? (
                <FieldRenderer
                  field={{
                    group: 'basic',
                    name: key,
                    label: humanizeField(key),
                    type: typeof original === 'string' ? 'text' : 'json',
                  }}
                  value={value}
                  onChange={(next) => updateTypedField(key, original, next)}
                />
              ) : !editableValue(original) ? (
                <div className="rounded-element border border-border bg-muted/20 px-4 py-2 text-13">
                  <StructuredValue value={value} />
                </div>
              ) : typeof original === 'boolean' ? (
                <span className="flex h-10 items-center gap-2 rounded-element border border-border px-4 text-13">
                  <input
                    type="checkbox"
                    aria-label={humanizeField(key)}
                    checked={Boolean(value)}
                    onChange={(event) => updateField(key, original, event.target.checked)}
                  />
                  {value ? 'Yes' : 'No'}
                </span>
              ) : isLong ? (
                <Textarea
                  aria-label={humanizeField(key)}
                  value={Array.isArray(value) ? value.join(', ') : String(value ?? '')}
                  onChange={(event) => updateField(key, original, event.target.value)}
                  className="min-h-32 resize-y text-sm leading-relaxed"
                />
              ) : (
                <Input
                  aria-label={humanizeField(key)}
                  type={
                    typeof original === 'number'
                      ? 'number'
                      : /(?:^|_)(?:url|website)$/.test(key)
                        ? 'url'
                        : key === 'email'
                          ? 'email'
                          : key === 'phone'
                            ? 'tel'
                            : 'text'
                  }
                  value={Array.isArray(value) ? value.join(', ') : String(value ?? '')}
                  onChange={(event) => updateField(key, original, event.target.value)}
                  className="h-10 text-13"
                />
              )}
            </div>
          );
        })}
      </fieldset>
    </section>
  );
}
