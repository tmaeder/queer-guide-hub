import { createElement } from 'react';
import { Building2 } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { ORG_ROLE_LABELS } from '@/lib/organizationRoles';
import { OrganizationLocationCell, OrganizationWebsiteCell } from './organizationListCells';

/** The slice the venue counts count: not merged away, not archived. */
export const VENUE_LIVE_SCOPE = {
  merge: { column: 'duplicate_of_id' },
  lifecycle: { archive: { column: 'review_status', value: 'archived' } },
};

export const organizationFields: FieldConfig[] = [
  {
    name: 'name',
    label: 'Name',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
  },
  { name: 'legal_name', label: 'Legal name', type: 'text', group: 'basic' },
  {
    name: 'roles',
    label: 'Roles',
    type: 'multiselect',
    required: true,
    group: 'basic',
    filterable: true,
    listColumn: true,
    helpText:
      'What this organisation does here. Each role adds its own section to the public page.',
    options: Object.entries(ORG_ROLE_LABELS).map(([value, label]) => ({ value, label })),
  },
  {
    name: 'slug',
    label: 'Web address',
    type: 'text',
    group: 'basic',
    searchable: true,
    helpText: 'The last part of the page URL, e.g. "centro-gis" → /organizations/centro-gis.',
  },
  { name: 'description', label: 'Description', type: 'richtext', group: 'basic', colSpan: 2 },
  {
    name: 'editorial_hook',
    label: 'Editorial hook',
    type: 'textarea',
    group: 'basic',
    colSpan: 2,
    helpText: 'Optional. One line on why a reader should care, shown on cards.',
  },
  { name: 'website', label: 'Website', type: 'url', group: 'details' },
  { name: 'email', label: 'Email', type: 'email', group: 'details' },
  { name: 'phone', label: 'Phone', type: 'phone', group: 'details' },
  {
    name: 'eligibility',
    label: 'Eligibility',
    type: 'textarea',
    group: 'details',
    helpText: 'Optional. Who the service is for, e.g. "Trans people under 25".',
  },
  {
    name: 'cost',
    label: 'Cost',
    type: 'text',
    group: 'details',
    helpText: 'Optional. e.g. "Free", "Sliding scale".',
  },
  { name: 'social', label: 'Social links', type: 'social_links', group: 'details', colSpan: 2 },
  { name: 'target_groups', label: 'Target groups', type: 'tags', group: 'details' },
  {
    name: '_locations',
    label: 'Locations',
    type: 'organisation_locations',
    virtual: true,
    group: 'location',
    colSpan: 2,
  },
  {
    name: '_relationships',
    label: 'Relationships',
    type: 'organisation_relationships',
    virtual: true,
    group: 'relationships',
    colSpan: 2,
  },
  {
    name: 'website_domain',
    label: 'Website domain',
    type: 'text',
    group: 'details',
    searchable: true,
    helpText:
      'The bare domain, e.g. "example.org". Used to recognise venues, hotels and shops on the same website as this organisation.',
  },
  // List-only columns, fed by `listSelect`'s cities/countries embeds.
  {
    name: 'location',
    label: 'Location',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    listRender: (row) => createElement(OrganizationLocationCell, { row }),
  },
  {
    name: 'website_link',
    label: 'Web',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    listRender: (row) => createElement(OrganizationWebsiteCell, { row }),
  },
  {
    name: 'status',
    label: 'Publication status',
    type: 'select',
    group: 'settings',
    filterable: true,
    options: ['active', 'draft', 'archived'].map((value) => ({ value, label: value })),
  },
  { name: 'founded_at', label: 'Founded', type: 'date', group: 'settings' },
  { name: 'dissolved_at', label: 'Dissolved', type: 'date', group: 'settings' },
  { name: 'is_defunct', label: 'No longer operating', type: 'boolean', group: 'settings' },
  {
    name: 'claim_status',
    label: 'Claim status',
    type: 'select',
    group: 'external',
    readOnly: true,
    filterable: true,
    listColumn: true,
    options: ['unclaimed', 'pending', 'claimed'].map((value) => ({ value, label: value })),
  },
  {
    name: 'completeness_score',
    label: 'Quality score',
    type: 'number',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'trust_score',
    label: 'Trust score',
    type: 'number',
    group: 'external',
    readOnly: true,
    listColumn: true,
    sortable: true,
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
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'details' },
  { name: 'cover_image_url', label: 'Cover image', type: 'image', group: 'media' },
  { name: 'images', label: 'Images', type: 'images', group: 'media' },
  { name: 'logo_url', label: 'Logo', type: 'image', group: 'media' },
  // Deep-link filters: organisations with a live venue in a place.
  ...(
    [
      ['venue_city_id', 'Venue city', 'city_id'],
      ['venue_country_id', 'Venue country', 'country_id'],
      ['venue_village_id', 'Venue queer village', 'queer_village_id'],
    ] as const
  ).map(([name, label, column]): FieldConfig => ({
    name,
    label,
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    embeddedFilter: {
      table: 'venues',
      fk: 'venues_organization_id_fkey',
      column,
      // Must equal venueContentType's merge + lifecycle.archive (tested).
      scope: VENUE_LIVE_SCOPE,
    },
  })),
];

export const organizationContentType: ContentTypeConfig = {
  id: 'organizations',
  tableName: 'organizations',
  editorRpc: { load: 'cms_organisation_read', save: 'cms_organisation_save' },
  defaults: {
    roles: [],
    status: 'draft',
    social: {},
    images: [],
    tags: [],
    target_groups: [],
    is_defunct: false,
    _locations: [],
  },
  validate: (data) => {
    const errors = [];
    if (!Array.isArray(data.roles) || data.roles.length === 0)
      errors.push({
        field: 'roles',
        message: 'Choose at least one role.',
        severity: 'error' as const,
      });
    if (data.dissolved_at && !data.is_defunct)
      errors.push({
        field: 'is_defunct',
        message: 'A dissolved organisation must be marked as no longer operating.',
        severity: 'error' as const,
      });
    if (data.founded_at && data.dissolved_at && String(data.dissolved_at) < String(data.founded_at))
      errors.push({
        field: 'dissolved_at',
        message: 'Dissolution cannot precede founding.',
        severity: 'error' as const,
      });
    return { isValid: errors.length === 0, errors, warnings: [] };
  },
  primaryKey: 'id',
  writeCreatedBy: false,
  titleField: 'name',
  listSearchFields: ['name', 'website_domain', 'slug'],
  listSelect: '*,cities(name,region_code),countries(code)',
  descriptionField: 'description',
  imageField: 'logo_url',
  icon: Building2,
  label: { singular: 'Organisation', plural: 'Organisations' },
  color: 'hsl(var(--foreground))',
  fields: organizationFields,
  fieldGroupLabels: {
    basic: 'Identity & roles',
    location: 'Locations',
    relationships: 'Related organisations',
    details: 'Contact & services',
    media: 'Images',
    settings: 'Status',
    external: 'Quality & claim',
  },
  fieldGroupOrder: [
    'basic',
    'location',
    'relationships',
    'details',
    'media',
    'settings',
    'external',
  ],
  admin: {
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'organization',
      metaTable: 'organizations',
      metaCols: 'id, quality_score:completeness_score, trust_score, created_at',
      mergePath: 'entities',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'organization',
    archive: { column: 'status', value: 'archived', label: 'Archived' },
  },
  publicPath: (row) => (row.slug ? `/organizations/${row.slug}` : null),
};
