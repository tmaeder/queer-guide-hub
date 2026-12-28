import { createElement } from 'react';
import { Tag } from '@/components/icons';
import { TagAliasesSection } from '@/components/admin/TagAliasesSection';
import { TagEditorialSourcesSection } from '@/components/admin/TagEditorialSourcesSection';
import { TagLegalSourcesSection } from '@/components/admin/TagLegalSourcesSection';
import { TagMedicalCodesSection } from '@/components/admin/TagMedicalCodesSection';
import { TagPhotoEditor } from '@/components/admin/TagPhotoEditor';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';

export const tagFields: FieldConfig[] = [
  {
    name: 'name',
    label: 'Tag Name',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
  },
  {
    name: 'slug',
    label: 'Web address',
    type: 'text',
    readOnly: true,
    group: 'basic',
    helpText: 'The end of the page address, /tags/<this>. It does not change when the name does.',
  },
  // Where each of the three texts appears, checked against the readers:
  // description → TagDetail lead + meta, crawler summary (functions/_lib/detail.ts);
  // short_description → glossary cards (tagPreviewText), hover/definition card
  // (TagDefinitionCard), homepage glossary band (FromTheGlossary);
  // long_description → the page body (#about) and the crawler <article>.
  {
    name: 'description',
    label: 'Definition',
    type: 'textarea',
    group: 'basic',
    colSpan: 2,
    helpText:
      'The opening definition on the term’s page, and the summary search engines show. One or two plain sentences.',
  },
  {
    name: 'short_description',
    label: 'One-line summary',
    type: 'text',
    group: 'basic',
    helpText:
      'Shown on glossary cards, in the pop-up when a reader hovers a linked term, and on the homepage glossary band. When empty, those use the definition.',
  },
  {
    name: 'long_description',
    label: 'Full entry',
    type: 'richtext',
    group: 'basic',
    colSpan: 2,
    helpText:
      'The body of the term’s page under “Read the full entry”: history, usage, safety detail. Optional.',
  },
  {
    name: 'category',
    label: 'Topic',
    type: 'text',
    group: 'relationships',
    filterable: true,
    helpText: 'The glossary topic this term is filed under on /tags.',
  },
  {
    name: 'status',
    label: 'Status',
    type: 'select',
    group: 'relationships',
    filterable: true,
    options: [
      { value: 'active', label: 'Active' },
      { value: 'deprecated', label: 'Deprecated' },
      { value: 'merged', label: 'Merged' },
    ],
  },
  {
    name: 'usage_count',
    label: 'Times used',
    type: 'number',
    group: 'details',
    readOnly: true,
    sortable: true,
  },
  { name: 'wikipedia_url', label: 'Wikipedia article', type: 'url', group: 'external' },
  {
    name: 'wikidata_id',
    label: 'Wikidata item',
    type: 'text',
    group: 'external',
    placeholder: 'Q12345',
    helpText:
      'Only when the Wikidata item is this exact concept. Diagnostic codes below are read from it every week.',
  },
  {
    name: 'is_sensitive',
    label: 'Sensitive',
    type: 'boolean',
    group: 'details',
    helpText: 'Hides the term from signed-out readers until it has been reviewed.',
  },
  { name: 'sensitive_topics', label: 'Sensitive topics', type: 'tags', group: 'details' },
  {
    name: 'confidence_score',
    label: 'Confidence',
    type: 'number',
    group: 'details',
    readOnly: true,
    min: 0,
    max: 1,
  },
  {
    name: 'verification_status',
    label: 'Verification',
    type: 'select',
    group: 'details',
    options: [
      { value: 'unverified', label: 'Unverified' },
      { value: 'auto', label: 'Automatic' },
      { value: 'reviewed', label: 'Reviewed' },
      { value: 'locked', label: 'Locked' },
    ],
  },
  // No image fields: the photo lives in the Photo tab (extra panel below),
  // which writes through `tag_image_admin_set`. That RPC attributes the change
  // and goes through `enforce_tag_image_contract` (licence, credit, alt text);
  // plain form fields would do neither.
];

export const unifiedTagsContentType: ContentTypeConfig = {
  id: 'unified_tags',
  tableName: 'unified_tags',
  primaryKey: 'id',
  titleField: 'name',
  descriptionField: 'description',
  icon: Tag,
  label: { singular: 'Tag', plural: 'Tags' },
  color: 'hsl(var(--foreground))',
  fields: tagFields,
  // unified_tags has no created_by column; provenance lives in CMS metadata.
  writeCreatedBy: false,
  // New vocabulary is usable for classification without publishing an article
  // or claiming a reviewed entity redirect. publication_role has no DB default.
  defaults: { status: 'active', publication_role: 'utility', seo_indexable: false },
  fieldGroupOrder: ['basic', 'media', 'relationships', 'external', 'details'],
  fieldGroupLabels: {
    basic: 'Meaning',
    media: 'Photo',
    relationships: 'Topic & aliases',
    external: 'References',
    details: 'Sensitivity & review',
  },
  translatableFields: ['name', 'description', 'short_description', 'long_description'],
  // Record tools share the canonical CMS editor; collection tools live in the Tags workspace.
  extraPanels: [
    {
      id: 'photo',
      label: 'Photo',
      group: 'media',
      description: 'The photo shown on the glossary page. Needs alt text, a licence and a credit.',
      render: (contentId: string) => createElement(TagPhotoEditor, { tagId: contentId }),
    },
    {
      id: 'editorial-sources',
      label: 'Editorial and medical sources',
      group: 'external',
      description:
        'What the entry is based on. Each source names the sentences it supports and is checked by a person.',
      render: (contentId: string) =>
        createElement(TagEditorialSourcesSection, { tagId: contentId }),
    },
    {
      id: 'legal-sources',
      label: 'Legal sources',
      group: 'external',
      description:
        'Only for a term that is itself a law, treaty or court ruling. Leave empty for everything else.',
      render: (contentId: string) => createElement(TagLegalSourcesSection, { tagId: contentId }),
    },
    {
      id: 'aliases',
      label: 'Aliases',
      group: 'relationships',
      description: 'Other spellings and names that should lead readers to this term.',
      render: (contentId: string) => createElement(TagAliasesSection, { tagId: contentId }),
    },
    {
      id: 'medical-codes',
      label: 'Diagnostic codes',
      group: 'external',
      description:
        'Read-only. Clinical codes copied weekly from the Wikidata item; most terms have none.',
      render: (contentId: string) => createElement(TagMedicalCodesSection, { tagId: contentId }),
    },
  ],
  // The route param is named `tagName`, but TagDetail lowercases it and
  // `fetchTagWithCategories` resolves it against `slug` (name is only a
  // fallback for old links), so the canonical URL is the slug. A non-active
  // tag has no page at all — that query filters `status = 'active'`.
  publicPath: (row) =>
    row.slug && row.status === 'active'
      ? `/tags/${encodeURIComponent(String(row.slug).toLowerCase())}`
      : null,
};
