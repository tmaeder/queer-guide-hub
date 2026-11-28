import type { ContentTypeConfig, FieldGroup } from '@/types/cms';
import { livePath } from '@/lib/cmsLinks';

/** The values a search result will actually show for this record. */
const plain = (v: unknown): string =>
  typeof v === 'string'
    ? v
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

export interface EffectiveSeo {
  title: string;
  titleSource: string;
  description: string;
  descriptionSource: string;
  url: string;
  /** The field group that holds editable SEO fields, if the type has one. */
  editGroup: FieldGroup | null;
}

export function effectiveSeo(
  config: ContentTypeConfig,
  data: Record<string, unknown>,
): EffectiveSeo {
  const fieldByName = new Map(config.fields.map((f) => [f.name, f]));
  const metaTitle = fieldByName.has('meta_title') ? plain(data.meta_title) : '';
  const metaDesc = fieldByName.has('meta_description') ? plain(data.meta_description) : '';
  const title = metaTitle || plain(data[config.titleField]);
  const descField = config.descriptionField;
  const description = metaDesc || (descField ? plain(data[descField]) : '');
  const canonical = fieldByName.has('canonical_url') ? plain(data.canonical_url) : '';
  const path = livePath(config.id, data);
  const seoField =
    fieldByName.get('meta_title') ?? fieldByName.get('meta_description') ?? undefined;
  return {
    title,
    titleSource: metaTitle ? 'Meta title' : (fieldByName.get(config.titleField)?.label ?? 'Title'),
    description,
    descriptionSource: metaDesc
      ? 'Meta description'
      : descField
        ? (fieldByName.get(descField)?.label ?? descField)
        : 'none',
    url: canonical || (path ? `https://queer.guide${path}` : ''),
    editGroup: seoField && !seoField.hidden ? seoField.group : null,
  };
}
