import { Users } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { validatePersonality } from '@/utils/contentValidation';

export const personalityFields: FieldConfig[] = [
  {
    name: 'name',
    label: 'Name',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
    maxLength: 255,
  },
  {
    name: 'slug',
    label: 'Slug',
    type: 'text',
    group: 'basic',
    helpText:
      'URL path segment (/personalities/<slug>). Auto-generated from the name on create; only change to fix a wrong or misleading URL.',
  },
  {
    name: 'pronouns',
    label: 'Pronouns',
    type: 'text',
    group: 'basic',
    placeholder: 'e.g. she/her',
  },
  {
    name: 'description',
    label: 'Short description',
    type: 'textarea',
    group: 'basic',
    colSpan: 2,
    helpText:
      'English summary, 120–240 characters for publication. Explain who this is; keep biography separate. Verify field-specific source evidence before publishing.',
  },
  {
    name: 'bio',
    label: 'Biography',
    type: 'richtext',
    group: 'basic',
    colSpan: 2,
    helpText:
      'The life story. Do not repeat the short description or restate the community connection; that has its own tab.',
  },
  {
    name: 'profession',
    label: 'Profession',
    type: 'profession_autocomplete',
    group: 'details',
    searchable: true,
    helpText:
      'The main paid or professional occupation, e.g. "Drag performer", "Politician", "Novelist".',
  },
  {
    name: 'roles',
    label: 'Activities and roles',
    type: 'roles_autocomplete',
    group: 'details',
    colSpan: 2,
    helpText:
      'What else they are known for, e.g. "Activist", "Community organiser", "Pageant winner". A novelist who campaigns for trans rights: Profession "Novelist", Activity "Activist".',
  },
  // Life facts tab is a two-column grid filled row by row, so this order puts
  // Birth Place directly under Birth Date and Death Place under Death Date.
  { name: 'birth_date', label: 'Birth date', type: 'date', group: 'location' },
  { name: 'death_date', label: 'Death date', type: 'date', group: 'location' },
  {
    name: 'birth_place',
    label: 'Birth Place',
    type: 'text',
    group: 'location',
    resolverType: 'birthplace',
    relatedFields: { city_id: 'city_id', country_id: 'country_id' },
    placeholder: 'City, Country',
  },
  {
    name: 'death_place',
    label: 'Death Place',
    type: 'text',
    group: 'location',
    placeholder: 'City, Country',
  },
  {
    name: 'cause_of_death',
    label: 'Cause of Death',
    type: 'select',
    group: 'location',
    options: [
      { value: 'natural', label: 'Natural causes' },
      { value: 'illness', label: 'Illness' },
      { value: 'hiv_aids', label: 'HIV/AIDS' },
      { value: 'suicide', label: 'Suicide' },
      { value: 'homicide', label: 'Homicide / violent death' },
      { value: 'accident', label: 'Accident' },
      { value: 'overdose', label: 'Overdose' },
      { value: 'execution', label: 'Execution' },
      { value: 'unknown', label: 'Unknown' },
      { value: 'other', label: 'Other' },
    ],
  },
  { name: 'is_living', label: 'Living', type: 'boolean', group: 'location' },
  {
    name: 'nationality',
    label: 'Nationality',
    type: 'text',
    group: 'location',
    resolverType: 'nationality',
    relatedFields: { country_id: 'country_id' },
  },
  { name: 'website_url', label: 'Website', type: 'url', group: 'details' },
  {
    name: 'social_links',
    label: 'Social links',
    type: 'social_links',
    personalityMedia: true,
    group: 'details',
    colSpan: 2,
  },
  { name: 'fields', label: 'Fields and disciplines', type: 'json', group: 'details' },
  { name: 'achievements', label: 'Achievements', type: 'json', group: 'details' },
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'details' },
  { name: 'profile_url', label: 'Profile URL', type: 'url', group: 'details' },
  {
    name: 'wikidata_qid',
    label: 'Wikidata ID',
    type: 'text',
    group: 'lgbtq',
    placeholder: 'Q12345',
    helpText: 'Identifies the exact person on Wikidata. Check it is not a namesake before saving.',
  },
  // LGBTQ
  {
    name: 'lgbti_connection',
    label: 'LGBTQ+ connection',
    type: 'select',
    group: 'lgbtq',
    colSpan: 2,
    options: [
      { value: 'community_member', label: 'Community member' },
      { value: 'activist', label: 'Activist' },
      { value: 'ally', label: 'Ally' },
      { value: 'representation', label: 'Representation' },
    ],
    helpText:
      'Choose the documented connection category. Explain it below; do not infer sexuality or gender.',
  },
  {
    name: 'lgbti_details',
    label: 'LGBTIQ connection explanation',
    type: 'textarea',
    group: 'lgbtq',
    colSpan: 2,
    helpText:
      'At least 80 characters in English explaining the documented community connection. Add field-specific verified source evidence before publication; do not infer sexuality or gender. Translations belong in the translation editor.',
  },
  // Media
  { name: 'image_url', label: 'Portrait', type: 'image', group: 'media' },
  // Settings
  { name: 'is_featured', label: 'Featured', type: 'boolean', group: 'settings' },
  { name: 'is_adult', label: 'Adult Content', type: 'boolean', group: 'settings' },
  {
    name: 'verification_status',
    label: 'Verification',
    type: 'select',
    group: 'settings',
    helpText:
      'Whether the facts and community connection have been checked against sources. Does not publish anything.',
    options: [
      { value: 'pending', label: 'Pending' },
      { value: 'verified', label: 'Verified' },
      { value: 'rejected', label: 'Rejected' },
    ],
  },
  {
    name: 'visibility',
    label: 'Visibility',
    type: 'select',
    group: 'settings',
    helpText: 'Who can see the public profile page.',
    options: [
      { value: 'public', label: 'Public' },
      { value: 'private', label: 'Private' },
      { value: 'restricted', label: 'Restricted' },
    ],
  },
  // External
  {
    name: 'sanctions_status',
    label: 'Sanctions Status',
    type: 'text',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'regulatory_notes',
    label: 'Regulatory Notes',
    type: 'textarea',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'lgbti_relevance_score',
    label: 'LGBTQ+ Relevance',
    type: 'number',
    group: 'external',
    readOnly: true,
    min: 0,
    max: 1,
  },
  {
    name: 'quality_score',
    label: 'Quality Score',
    type: 'number',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'needs_attention',
    label: 'Needs Attention',
    type: 'boolean',
    group: 'external',
    readOnly: true,
    filterable: true,
    listColumn: true,
    essentialInList: true,
  },
  // Hidden FKs
  { name: 'city_id', label: 'City Reference', type: 'text', group: 'external', hidden: true },
  { name: 'country_id', label: 'Country Reference', type: 'text', group: 'external', hidden: true },
];

export const personalityContentType: ContentTypeConfig = {
  id: 'personalities',
  tableName: 'personalities',
  primaryKey: 'id',
  titleField: 'name',
  descriptionField: 'description',
  imageField: 'image_url',
  icon: Users,
  label: { singular: 'Personality', plural: 'Personalities' },
  color: 'hsl(var(--foreground))',
  fields: personalityFields,
  defaults: {
    is_living: true,
    visibility: 'private',
    verification_status: 'pending',
    is_adult: false,
  },
  validate: validatePersonality,
  fieldGroupOrder: ['basic', 'location', 'details', 'lgbtq', 'media', 'settings', 'external'],
  fieldGroupLabels: {
    basic: 'Identity & biography',
    location: 'Life facts',
    details: 'Work & connections',
    lgbtq: 'Community connection & evidence',
    media: 'Portrait',
    settings: 'Publishing',
    external: 'Data checks',
  },
  translatableFields: ['name', 'profession', 'description', 'bio', 'lgbti_details'],
  commentable: true,
  aiAssist: {
    ops: ['quality_review', 'summarize', 'seo_draft', 'fact_check'],
    // No meta_title/meta_description — personalities has no such columns. SEO
    // overrides for entity types live in the cms_content_metadata sidecar.
    writableFields: ['bio', 'description'],
  },
  admin: {
    qualityRoute: '/admin/quality',
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'personality',
      metaTable: 'personalities',
      metaCols: 'id, quality_score, created_at, is_featured',
      mergePath: 'entities',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'personality',
    archive: { column: 'review_status', value: 'archived', label: 'Archived' },
  },
  publicPath: (row) => (row.slug ? `/personalities/${row.slug}` : null),
};
