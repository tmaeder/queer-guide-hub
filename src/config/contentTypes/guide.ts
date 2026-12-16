import { createElement } from 'react';
import { BookOpen } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { GuidePicksPanel } from '@/components/admin/guides/GuidePicksPanel';
import { GuideSectionsPanel } from '@/components/admin/guides/GuideSectionsPanel';
import { GuideQuestPanel } from '@/components/admin/guides/GuideQuestPanel';

/**
 * Unified Guides content type — one family for editorial guides (tiered
 * picks), short lists (/places rails) and community quests. Relational
 * structure (picks, sections, quest participation) lives in extraPanels;
 * quest lifecycle is derived from the publish window (starts_at/ends_at),
 * not a status value.
 */

const ENTITY_TYPE_OPTIONS = [
  { value: 'venue', label: 'Venues' },
  { value: 'organization', label: 'Organisations' },
  { value: 'event', label: 'Events' },
  { value: 'marketplace', label: 'Marketplace listings' },
  { value: 'city', label: 'Cities' },
  { value: 'country', label: 'Countries' },
  { value: 'queer_village', label: 'Queer villages' },
];

export const guideFields: FieldConfig[] = [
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
  {
    name: 'slug',
    label: 'Web address',
    type: 'text',
    group: 'basic',
    helpText: 'The end of the page address, e.g. berlin-saunas for /guides/berlin-saunas.',
  },
  {
    name: 'format',
    label: 'Format',
    type: 'select',
    required: true,
    group: 'basic',
    filterable: true,
    listColumn: true,
    options: [
      { value: 'guide', label: 'Guide: ranked recommendations with reasons' },
      { value: 'list', label: 'List: a short selection of places or things' },
      { value: 'quest', label: 'Quest: a community challenge with a time window' },
    ],
  },
  {
    name: 'dek',
    label: 'Promise',
    type: 'textarea',
    group: 'basic',
    colSpan: 2,
    helpText: 'One line under the title saying who this is for and what they get.',
  },
  {
    name: 'category',
    label: 'Category',
    type: 'text',
    group: 'basic',
    filterable: true,
    helpText:
      'A short topic word readers see above the title, e.g. bar, pride or underwear. For a quest, its theme.',
  },
  {
    name: 'primary_entity_type',
    label: 'What the picks are',
    type: 'select',
    group: 'basic',
    filterable: true,
    options: ENTITY_TYPE_OPTIONS,
    helpText:
      'Used to file the guide on the guides page. Event guides are flagged for a re-check sooner because dates go stale. Leave empty when the picks are mixed.',
  },
  // Details
  {
    name: 'intro_md',
    label: 'Intro',
    type: 'textarea',
    group: 'details',
    colSpan: 2,
    helpText:
      'The opening text. Separate paragraphs with a blank line. For a quest, the challenge brief. Mention each limitation once, where it changes what a reader should do.',
  },
  {
    name: 'starts_at',
    label: 'Runs from',
    type: 'date',
    group: 'details',
    helpText:
      'For a quest or a time-limited list. A quest shows as scheduled before this date, live until the end date, then completed.',
  },
  { name: 'ends_at', label: 'Runs until', type: 'date', group: 'details' },
  { name: 'audience_tags', label: 'Audience tags', type: 'unified_tag', group: 'details' },
  {
    name: 'city_id',
    label: 'City',
    type: 'text',
    group: 'details',
    helpText:
      "Only for a guide about one city: paste that city's ID from its admin page. The guide then appears on the city page, and needs sign-in when the city's country criminalises queer people.",
  },
  {
    name: 'selection_method',
    label: 'How we selected these',
    type: 'textarea',
    group: 'details',
    colSpan: 2,
    helpText:
      'Optional. Who this is for, how picks were researched, and the limits of the comparison. Do not imply hands-on testing without evidence.',
  },
  {
    name: 'last_verified_at',
    label: 'Sources last checked',
    type: 'date',
    group: 'details',
    helpText:
      'Optional. Record when sources were checked. Older or missing dates do not block publication.',
  },
  // Media
  { name: 'hero_image_path', label: 'Hero image', type: 'image', group: 'media' },
  // Settings
  {
    name: 'status',
    label: 'Status',
    type: 'select',
    group: 'settings',
    filterable: true,
    listColumn: true,
    options: [
      { value: 'draft', label: 'Draft' },
      { value: 'review', label: 'In review' },
      { value: 'published', label: 'Published' },
      { value: 'archived', label: 'Archived' },
    ],
  },
  { name: 'is_featured', label: 'Featured', type: 'boolean', group: 'settings', filterable: true },
  {
    name: 'reading_time_min',
    label: 'Reading time (minutes)',
    type: 'number',
    group: 'settings',
    min: 1,
    max: 120,
  },
  // External / computed
  {
    name: 'pick_count',
    label: 'Picks',
    type: 'number',
    group: 'external',
    readOnly: true,
    listColumn: true,
  },
  {
    name: 'safety_gated',
    label: 'Sign-in required',
    type: 'boolean',
    group: 'external',
    readOnly: true,
    helpText:
      'Set automatically when the guide’s city is in a country that criminalises queer people. Only signed-in readers can open it.',
  },
  {
    name: 'review_due_at',
    label: 'Re-check due',
    type: 'date',
    group: 'external',
    readOnly: true,
    helpText: 'When the picks should next be checked. Set automatically.',
  },
  {
    name: 'published_at',
    label: 'First published',
    type: 'date',
    group: 'external',
    readOnly: true,
  },
];

export const guideContentType: ContentTypeConfig = {
  id: 'guides',
  tableName: 'guides',
  primaryKey: 'id',
  writeCreatedBy: false,
  titleField: 'title',
  descriptionField: 'dek',
  imageField: 'hero_image_path',
  icon: BookOpen,
  label: { singular: 'Guide', plural: 'Guides' },
  color: 'text-foreground',
  fields: guideFields,
  defaults: {
    format: 'guide',
    status: 'draft',
    audience_tags: [],
    is_featured: false,
  },
  // Picks are the guide's main composition task, so they get a tab of their
  // own next to the writing rather than an accordion below the form.
  fieldGroupOrder: ['basic', 'details', 'relationships', 'media', 'settings', 'external'],
  fieldGroupLabels: {
    basic: 'Title & promise',
    details: 'Writing',
    relationships: 'Picks',
    media: 'Image',
    settings: 'Publishing',
    external: 'Automatic',
  },
  translatableFields: ['title', 'dek', 'intro_md'],
  aiAssist: {
    ops: ['quality_review', 'summarize'],
    writableFields: ['dek', 'intro_md'],
  },
  defaultSort: { field: 'published_at', dir: 'desc' },
  extraPanels: [
    {
      id: 'picks',
      label: 'Picks',
      group: 'relationships',
      description: 'The places, events or things this guide recommends, in reading order.',
      render: (contentId, onChanged) =>
        createElement(GuidePicksPanel, { guideId: contentId, onChanged }),
    },
    {
      id: 'sections',
      label: 'Sections',
      group: 'details',
      description: 'Extra passages and callout boxes shown after the introduction.',
      render: (contentId, onChanged) =>
        createElement(GuideSectionsPanel, { guideId: contentId, onChanged }),
    },
    {
      id: 'quest',
      label: 'Quest',
      render: (contentId) => createElement(GuideQuestPanel, { guideId: contentId }),
    },
  ],
  admin: {
    includeInAllContent: false,
  },
  lifecycle: { type: 'guide', archive: { column: 'status', value: 'archived', label: 'Archived' } },
  publicPath: (row) => (row.slug ? `/guides/${row.slug}` : null),
};
