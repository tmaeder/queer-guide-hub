import { createElement } from 'react';
import { Milestone } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { MilestoneLinksPanel } from '@/components/admin/milestones/MilestoneLinksPanel';

// The label says what the reader sees, so nobody has to guess what a stored
// 1007-01-01 turns into on the page (formatMilestoneDate).
const PRECISION_OPTIONS = [
  { value: 'day', label: 'Exact day (shows 14 June 1007)' },
  { value: 'month', label: 'Month (shows June 1007)' },
  { value: 'year', label: 'Year only (shows 1007)' },
];

export const milestoneFields: FieldConfig[] = [
  {
    name: 'title',
    label: 'Title',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
    listColumn: true,
    maxLength: 255,
  },
  { name: 'slug', label: 'Slug', type: 'text', group: 'basic' },
  {
    name: 'what_changed',
    label: 'What changed',
    type: 'textarea',
    group: 'basic',
    colSpan: 2,
    helpText:
      'One or two sentences on what this milestone changed for people. Readers see this first. Leave empty if unknown.',
  },
  {
    name: 'description',
    label: 'Story',
    type: 'textarea',
    group: 'basic',
    colSpan: 2,
    helpText: 'What happened, in plain language. Sources go in the Sources & links tab.',
  },
  {
    name: 'date',
    label: 'Date',
    type: 'date',
    required: true,
    group: 'basic',
    sortable: true,
    listColumn: true,
    helpText:
      'If only the year is known, pick 1 January of that year and set "How precise" to Year only.',
  },
  {
    name: 'date_precision',
    label: 'How precise is the date?',
    type: 'select',
    group: 'basic',
    options: PRECISION_OPTIONS,
    helpText:
      'Controls what readers see. With "Year only" a date of 1 January 1007 displays as 1007.',
  },
  {
    name: 'date_end',
    label: 'End date (optional)',
    type: 'date',
    group: 'basic',
    helpText:
      'Only for something that lasted, e.g. a law in force 1933–1945. Leave empty for a single event.',
  },
  {
    name: 'date_end_precision',
    label: 'How precise is the end date?',
    type: 'select',
    group: 'basic',
    options: PRECISION_OPTIONS,
    helpText: 'Year-only ranges display as 1933–1945.',
    visibleWhen: (values) => Boolean(values.date_end),
  },
  {
    name: 'category',
    label: 'Category',
    type: 'select',
    group: 'details',
    filterable: true,
    listColumn: true,
    options: [
      { value: 'uprising-movement', label: 'Uprising / Movement' },
      { value: 'law-equality', label: 'Law / Equality' },
      { value: 'law-decriminalization', label: 'Law / Decriminalization' },
      { value: 'law-criminalization', label: 'Law / Criminalization' },
      { value: 'depathologization', label: 'Depathologization' },
      { value: 'persecution-destruction', label: 'Persecution / Destruction' },
      { value: 'culture-media', label: 'Culture / Media' },
      { value: 'politics-representation', label: 'Politics / Representation' },
      { value: 'health-aids', label: 'Health / AIDS' },
      { value: 'community-institution', label: 'Community / Institution' },
      { value: 'other', label: 'Other' },
    ],
  },
  {
    name: 'impact',
    label: 'Impact',
    type: 'select',
    group: 'details',
    filterable: true,
    options: [
      { value: 'positive', label: 'Positive / progress' },
      { value: 'neutral', label: 'Neutral' },
      { value: 'negative', label: 'Negative / setback' },
    ],
  },
  {
    name: 'significance',
    label: 'Significance (1–5)',
    type: 'number',
    group: 'details',
    min: 1,
    max: 5,
    sortable: true,
    helpText:
      'Ranks milestones on timelines; 5 is a turning point. Not shown to readers as a score.',
  },
  // Location
  {
    name: 'location',
    label: 'Location (free text)',
    type: 'text',
    group: 'location',
    placeholder: 'Stonewall Inn, Christopher Street',
  },
  { name: 'region', label: 'Region', type: 'text', group: 'location' },
  {
    name: 'city_name',
    label: 'City',
    type: 'city_autocomplete',
    group: 'location',
    // `milestones` has country_name, not country — the old target silently dropped the
    // country every time an admin picked a city.
    relatedFields: { city_id: 'city_id', country_id: 'country_id', country_name: 'country_name' },
  },
  {
    name: 'country_name',
    label: 'Country',
    type: 'country_autocomplete',
    group: 'location',
    relatedFields: { country_id: 'country_id' },
  },
  { name: 'city_id', label: 'City ID', type: 'text', group: 'location', hidden: true },
  { name: 'country_id', label: 'Country ID', type: 'text', group: 'location', hidden: true },
  // Details
  {
    name: 'sources',
    label: 'Sources',
    type: 'link_list',
    group: 'details',
    colSpan: 2,
    helpText: 'Every milestone needs at least one verifiable source.',
  },
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'details' },
  { name: 'image_url', label: 'Image', type: 'image', group: 'media' },
  {
    name: 'image_waiver_reason',
    label: 'Image waiver',
    type: 'textarea',
    group: 'media',
    helpText: 'For Tier A/B only: explain why no suitable licensed historical image exists.',
  },
  {
    name: 'link_requirement',
    label: 'Entity-link applicability',
    type: 'select',
    group: 'details',
    options: [
      { value: 'unknown', label: 'Needs review' },
      { value: 'required', label: 'Named entity link required' },
      { value: 'not_applicable', label: 'No suitable entity' },
    ],
  },
  {
    name: 'geography_exemption_reason',
    label: 'Historical geography exemption',
    type: 'textarea',
    group: 'location',
  },
  // Settings
  {
    name: 'status',
    label: 'Publication',
    type: 'select',
    group: 'settings',
    filterable: true,
    helpText: 'Whether readers can see the milestone. Separate from the fact review below.',
    options: [
      { value: 'draft', label: 'Draft' },
      { value: 'published', label: 'Published' },
      { value: 'archived', label: 'Archived' },
    ],
  },
  {
    name: 'review_status',
    label: 'Fact review',
    type: 'select',
    group: 'settings',
    filterable: true,
    listColumn: true,
    helpText: 'Whether an editor has checked the date and sources. Approving does not publish.',
    options: [
      { value: 'pending', label: 'Pending' },
      { value: 'approved', label: 'Approved' },
      { value: 'rejected', label: 'Rejected' },
    ],
  },
  { name: 'seo_indexable', label: 'SEO indexable', type: 'boolean', group: 'settings' },
  { name: 'is_featured', label: 'Featured', type: 'boolean', group: 'settings', filterable: true },
  // External / computed
  {
    name: 'safety_gated',
    label: 'Safety gated',
    type: 'boolean',
    group: 'external',
    readOnly: true,
    helpText:
      'Derived from the country legal status (criminalizing / death penalty) — recomputed automatically.',
  },
  {
    name: 'completeness_score',
    label: 'Completeness score',
    type: 'number',
    group: 'external',
    readOnly: true,
  },
  { name: 'trust_score', label: 'Trust score', type: 'number', group: 'external', readOnly: true },
  { name: 'quality_tier', label: 'Quality tier', type: 'text', group: 'external', readOnly: true },
  {
    name: 'quality_status',
    label: 'Quality status',
    type: 'text',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'needs_attention',
    label: 'Needs attention',
    type: 'boolean',
    group: 'external',
    readOnly: true,
    filterable: true,
    listColumn: true,
  },
];

export const milestoneContentType: ContentTypeConfig = {
  id: 'milestones',
  tableName: 'milestones',
  primaryKey: 'id',
  writeCreatedBy: false,
  titleField: 'title',
  descriptionField: 'description',
  imageField: 'image_url',
  icon: Milestone,
  label: { singular: 'Milestone', plural: 'Milestones' },
  color: 'text-foreground',
  fields: milestoneFields,
  defaults: {
    status: 'draft',
    review_status: 'pending',
    date_precision: 'day',
    impact: 'neutral',
    significance: 3,
    seo_indexable: false,
    sources: [],
    tags: [],
  },
  fieldGroupOrder: ['basic', 'details', 'location', 'media', 'settings', 'external'],
  fieldGroupLabels: {
    basic: 'What happened & when',
    details: 'Sources & links',
    location: 'Place',
    media: 'Image',
    settings: 'Review & publication',
    external: 'Data checks',
  },
  translatableFields: ['title', 'description'],
  aiAssist: {
    ops: ['quality_review', 'summarize', 'auto_tag'],
    writableFields: ['description', 'tags'],
  },
  defaultSort: { field: 'date', dir: 'asc' },
  extraPanels: [
    {
      id: 'links',
      label: 'Linked people, places and events',
      group: 'details',
      description: 'The people, places and events this milestone is about.',
      render: (contentId) => createElement(MilestoneLinksPanel, { milestoneId: contentId }),
    },
  ],
  // Preserves the pre-registry All-content set (milestones were never listed there).
  admin: {
    includeInAllContent: false,
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'milestone',
      metaTable: 'milestones',
      metaCols: 'id, quality_score:completeness_score, trust_score, created_at, is_featured',
      mergePath: 'entities',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'milestone',
    archive: { column: 'status', value: 'archived', label: 'Archived' },
  },
  publicPath: (row) => (row.slug ? `/history/${row.slug}` : null),
};
