/**
 * SEOPanel — how this record appears in search results.
 *
 * This panel used to edit `meta_title` / `meta_description` / `canonical_url`
 * on the `cms_content_metadata` sidecar, written per keystroke. Nothing public
 * reads those columns (the crawler head in functions/_lib and the SPA's
 * useMeta read the ROW), so text typed here never reached a page, and on a
 * record without a sidecar the panel was disabled with "Save the item first"
 * — on pages that had been saved for months. CMS Pages then showed a second,
 * working SEO editor in its SEO tab, backed by different storage.
 *
 * Now there is one source of truth: the row's own SEO fields, edited in the
 * form and saved by the header Save. This panel previews the EFFECTIVE values
 * (meta title, else title; meta description, else the type's summary field)
 * from the unsaved form state, and jumps to the tab that owns them.
 */
import { useMemo } from 'react';
import { Search } from '@/components/icons';
import { Button } from '@/components/ui/button';
import type { ContentTypeConfig, FieldGroup } from '@/types/cms';
import { effectiveSeo } from '@/lib/cms/effectiveSeo';
import { cn } from '@/lib/utils';

const META_TITLE_MAX = 60;
const META_DESCRIPTION_MAX = 160;

interface SEOPanelProps {
  config: ContentTypeConfig;
  data: Record<string, unknown>;
  /** Switch the form to a tab; used to send editors to the SEO fields. */
  onJumpToGroup?: (group: FieldGroup) => void;
}

export function SEOPanel({ config, data, onJumpToGroup }: SEOPanelProps) {
  const seo = useMemo(() => effectiveSeo(config, data), [config, data]);
  const titleOver = seo.title.length > META_TITLE_MAX;
  const descOver = seo.description.length > META_DESCRIPTION_MAX;
  const shownTitle =
    seo.title.length > META_TITLE_MAX ? `${seo.title.slice(0, META_TITLE_MAX - 1)}…` : seo.title;
  const shownDesc =
    seo.description.length > META_DESCRIPTION_MAX
      ? `${seo.description.slice(0, META_DESCRIPTION_MAX - 1)}…`
      : seo.description;

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Title from</dt>
        <dd className={cn('font-medium', titleOver && 'text-destructive')}>
          {seo.titleSource} · {seo.title.length}/{META_TITLE_MAX}
        </dd>
        <dt className="text-muted-foreground">Description from</dt>
        <dd className={cn('font-medium', descOver && 'text-destructive')}>
          {seo.description
            ? `${seo.descriptionSource} · ${seo.description.length}/${META_DESCRIPTION_MAX}`
            : 'Nothing yet'}
        </dd>
      </dl>

      <div>
        <div className="flex items-center gap-1.5 mb-2">
          <Search size={14} className="text-muted-foreground" aria-hidden />
          <span className="text-xs font-semibold text-muted-foreground">Search result preview</span>
        </div>
        {/* A facsimile of a Google result, not a surface of this design system:
            the white page and Arial are the point. Its frame is the edge of the
            simulated artifact, so the de-caging rule does not apply here. */}
        <div
          className="rounded-element border border-border bg-white p-4"
          data-testid="seo-preview"
        >
          <p
            className="text-base font-medium leading-snug overflow-hidden text-ellipsis whitespace-nowrap text-muted-foreground"
            style={{ fontFamily: 'Arial, sans-serif' }}
          >
            {shownTitle || 'No title yet'}
          </p>
          <span
            className="block mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap text-13 text-foreground"
            style={{ fontFamily: 'Arial, sans-serif' }}
          >
            {seo.url || 'No public page'}
          </span>
          <span
            className="mt-1 block text-13 leading-snug text-muted-foreground"
            style={{ fontFamily: 'Arial, sans-serif' }}
          >
            {shownDesc || 'Add a description to control the search snippet.'}
          </span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Preview uses the unsaved form. Changes go live with Save.
        </p>
      </div>

      {seo.editGroup && onJumpToGroup && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="normal-case"
          onClick={() => onJumpToGroup(seo.editGroup!)}
        >
          Edit search title & description
        </Button>
      )}
    </div>
  );
}
