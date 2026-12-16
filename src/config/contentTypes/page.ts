import { FileText } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';

export const pageFields: FieldConfig[] = [
  {
    name: 'title',
    label: 'Title',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
  },
  { name: 'slug', label: 'Slug', type: 'text', required: true, group: 'basic' },
  { name: 'subtitle', label: 'Subtitle', type: 'text', group: 'basic' },
  {
    name: 'excerpt',
    label: 'Excerpt',
    type: 'textarea',
    group: 'basic',
    helpText: 'Short summary for listings',
  },
  {
    name: 'body_html',
    label: 'Main Text',
    type: 'richtext',
    group: 'basic',
    colSpan: 2,
  },
  {
    name: 'page_type',
    label: 'Page Type',
    type: 'select',
    required: true,
    group: 'basic',
    filterable: true,
    helpText:
      'Only changes how this page is labelled. Recommendation guides with picks, sections or quests are a separate content type: Content → Guides.',
    options: [
      { value: 'page', label: 'Static page' },
      { value: 'blog_post', label: 'Blog post' },
      { value: 'guide', label: 'How-to article' },
      { value: 'resource', label: 'Resource' },
    ],
  },
  { name: 'category', label: 'Category', type: 'text', group: 'basic', filterable: true },
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'basic' },
  { name: 'body_html', label: 'Body', type: 'richtext', group: 'basic', colSpan: 2 },
  {
    name: 'body_json',
    label: 'Structured page data',
    type: 'json',
    group: 'basic',
    colSpan: 2,
    helpText: 'Page-specific data, including hotline entries on the help page.',
  },
  // SEO
  {
    name: 'meta_title',
    label: 'Search title',
    type: 'text',
    group: 'seo',
    maxLength: 70,
    helpText: 'Shown in search results and browser tabs. Leave empty to use the title.',
  },
  {
    name: 'meta_description',
    label: 'Search description',
    type: 'textarea',
    group: 'seo',
    maxLength: 160,
    helpText: 'Shown under the title in search results. Leave empty to use the excerpt.',
  },
  { name: 'canonical_url', label: 'Canonical URL', type: 'url', group: 'seo' },
  { name: 'og_image_url', label: 'OG Image URL', type: 'url', group: 'seo' },
  // Media
  { name: 'cover_image_url', label: 'Cover Image', type: 'image', group: 'media' },
  { name: 'cover_image_alt', label: 'Cover Image Alt Text', type: 'text', group: 'media' },
];

export const cmsPagesContentType: ContentTypeConfig = {
  id: 'cms_pages',
  tableName: 'cms_pages',
  primaryKey: 'id',
  titleField: 'title',
  descriptionField: 'excerpt',
  imageField: 'cover_image_url',
  icon: FileText,
  label: { singular: 'Page', plural: 'Pages' },
  color: 'hsl(var(--foreground))',
  fields: pageFields,
  hasRichText: true,
  defaults: { page_type: 'blog_post', workflow_state: 'draft', visibility_level: 'private' },
  fieldGroupOrder: ['basic', 'seo', 'media'],
  fieldGroupLabels: { basic: 'Content', seo: 'Search & sharing', media: 'Cover image' },
  translatableFields: [
    'title',
    'subtitle',
    'excerpt',
    'body_html',
    'meta_title',
    'meta_description',
  ],
  commentable: true,
  aiAssist: {
    ops: ['summarize', 'seo_draft', 'auto_tag'],
    writableFields: ['excerpt', 'meta_title', 'meta_description', 'tags'],
  },
  // CMS pages render at the bare slug path (/about, /terms, …).
  publicPath: (row) => (row.slug ? `/${row.slug}` : null),
};
