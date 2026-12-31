import { createElement } from 'react';
import { Calendar } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { EventProgrammePanel } from '@/components/admin/events/EventProgrammePanel';
import { TourDeparturePanel } from '@/components/admin/events/TourDeparturePanel';
import { CruiseSailingPanel } from '@/components/admin/events/CruiseSailingPanel';
import { validateEvent } from '@/utils/contentValidation';
import { EVENT_TYPE_OPTIONS } from '@/lib/eventTypes';

export const eventFields: FieldConfig[] = [
  {
    name: 'festival_id',
    label: 'Festival brand',
    type: 'select',
    group: 'basic',
    filterable: true,
    dynamicOptions: { table: 'festivals', valueColumn: 'id', labelColumn: 'name' },
    helpText: 'Connect this edition to its recurring festival or Pride.',
  },
  {
    name: 'title',
    label: 'Title',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
    maxLength: 255,
  },
  { name: 'slug', label: 'Slug', type: 'text', group: 'basic' },
  {
    name: 'description',
    label: 'Description',
    type: 'richtext',
    group: 'relationships',
    colSpan: 2,
    helpText:
      'What the event is. Put dates, prices and the address in their own fields too. The page summary reads those, not this text.',
  },
  {
    name: 'edition',
    label: 'Edition',
    type: 'text',
    group: 'basic',
    placeholder: 'e.g. 5th, 2026, Vol. 3',
    maxLength: 100,
  },
  {
    name: 'event_type',
    label: 'Event Type',
    type: 'select',
    required: true,
    group: 'basic',
    filterable: true,
    listColumn: true,
    options: EVENT_TYPE_OPTIONS,
  },
  {
    name: 'start_date',
    label: 'Start Date',
    type: 'datetime',
    eventDateTime: true,
    required: true,
    group: 'basic',
    sortable: true,
    listColumn: true,
  },
  // Not sortable on purpose: null on most single-day events, so a sort here
  // orders mostly by where nulls land rather than by date.
  {
    name: 'end_date',
    label: 'End Date',
    type: 'datetime',
    eventDateTime: true,
    group: 'basic',
    listColumn: true,
  },
  {
    name: 'date_status',
    label: 'Date status',
    type: 'select',
    group: 'basic',
    options: [
      { value: 'confirmed', label: 'Confirmed' },
      { value: 'projected', label: 'Projected (show month only)' },
    ],
    helpText:
      'Projected: the date is a guess from last year’s edition. Readers see “Expected <month>”. Set Confirmed once the organiser publishes the date.',
  },
  {
    name: 'timezone',
    label: 'Timezone',
    type: 'text',
    group: 'basic',
    placeholder: 'e.g. Australia/Melbourne',
    helpText:
      'The city’s time zone name. Start and end dates and times use this zone in the editor and for readers.',
  },
  {
    name: 'status',
    label: 'Event status',
    type: 'select',
    group: 'basic',
    filterable: true,
    helpText:
      'Event status describes the event, not publication. Public pages show this status even for cancelled or unconfirmed dates. Use Public or Archive to manage visibility.',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'cancelled', label: 'Cancelled' },
      { value: 'postponed', label: 'Postponed' },
      { value: 'completed', label: 'Completed' },
      { value: 'unconfirmed', label: 'Unconfirmed' },
    ],
  },
  // Location
  {
    name: 'venue_name',
    label: 'Venue Name',
    type: 'venue_autocomplete',
    group: 'location',
    placeholder: 'Search the directory or type a venue…',
    relatedFields: {
      venue_id: 'venue_id',
      // The venue's street address IS the event's address — `events` has no
      // `venue_address` column, so writing one silently dropped the value.
      venue_address: 'address',
      city: 'city',
      country: 'country',
      city_id: 'city_id',
      country_id: 'country_id',
      latitude: 'latitude',
      longitude: 'longitude',
      postal_code: 'postal_code',
    },
  },
  {
    name: 'address',
    label: 'Address',
    type: 'location',
    group: 'location',
    resolverType: 'address',
    clearCoordinatesOnAddressChange: true,
    helpText:
      'Changing the address clears the previous map pin until the new address is validated.',
    relatedFields: {
      city: 'city',
      state: 'state',
      country: 'country',
      latitude: 'latitude',
      longitude: 'longitude',
      city_id: 'city_id',
      country_id: 'country_id',
      queer_village_id: 'queer_village_id',
    },
  },
  {
    name: 'city',
    label: 'City',
    type: 'city_autocomplete',
    required: true,
    group: 'location',
    filterable: true,
    relatedFields: {
      city_id: 'city_id',
      country_id: 'country_id',
      country: 'country',
    },
  },
  {
    name: 'country',
    label: 'Country',
    type: 'country_autocomplete',
    required: true,
    group: 'location',
    filterable: true,
    relatedFields: {
      country_id: 'country_id',
      city: 'city',
      city_id: 'city_id',
      state: 'state',
    },
  },
  {
    // Only the first-level subdivisions of the chosen country; a stored value
    // not on the list is kept and shown as its own option.
    name: 'state',
    label: 'State',
    type: 'subdivision_select',
    group: 'location',
    relatedFields: { country_id: 'country_id' },
  },
  {
    name: 'latitude',
    label: 'Latitude',
    type: 'number',
    group: 'location',
    hidden: true,
    min: -90,
    max: 90,
  },
  {
    name: 'longitude',
    label: 'Longitude',
    type: 'number',
    group: 'location',
    hidden: true,
    min: -180,
    max: 180,
  },
  // Details
  {
    name: 'ticket_url',
    label: 'Ticket URL',
    type: 'url',
    group: 'details',
    helpText: 'The page where people book or register. Becomes the main button on the event page.',
  },
  {
    name: 'website',
    label: 'Website',
    type: 'url',
    group: 'details',
    helpText: 'Official event page. Leave empty if it is the same page as the ticket link.',
  },
  {
    name: 'price_min',
    label: 'Min Price',
    type: 'number',
    group: 'details',
    min: 0,
    helpText:
      'If the description quotes prices, enter them here as well. Without a price the page says “Check with the organiser”.',
  },
  { name: 'price_max', label: 'Max Price', type: 'number', group: 'details', min: 0 },
  {
    name: 'currency',
    label: 'Currency',
    type: 'text',
    group: 'details',
    readOnly: true,
    helpText: 'Auto-set from country',
  },
  { name: 'is_free', label: 'Free Event', type: 'boolean', group: 'details' },
  {
    name: 'age_restriction',
    label: 'Age Restriction',
    type: 'text',
    group: 'details',
    helpText:
      'One limit for everyone and the whole event: 18+, 21+, all-ages. A condition such as "21+ after 10 pm" is moved to Admission rules.',
  },
  {
    name: 'admission_rules',
    label: 'Admission rules',
    type: 'text',
    group: 'details',
    helpText: 'Optional. Entry requirements, e.g. "Members only", "ID required".',
  },
  {
    name: 'dress_code',
    label: 'Dress code',
    type: 'text',
    group: 'details',
    helpText: 'Optional. e.g. "Leather", "Underwear only".',
  },
  { name: 'max_attendees', label: 'Max Attendees', type: 'number', group: 'details', min: 0 },
  {
    name: 'organizer_name',
    label: 'Organizer',
    type: 'venue_autocomplete',
    group: 'relationships',
    placeholder: 'Search organizers/venues or enter a name…',
    // Selecting an existing venue links it as the event's organizer entity
    // (rendered on the event page); free text stays an unlinked label.
    relatedFields: { venue_id: 'organizer_id' },
    helpText: 'Pick an existing organizer so its website/socials stay maintained in one place.',
  },
  {
    name: 'organizer_id',
    label: 'Organizer Reference',
    type: 'text',
    group: 'external',
    hidden: true,
  },
  {
    name: 'organizer_contact',
    label: 'Organizer Contact',
    type: 'text',
    group: 'relationships',
  },
  { name: 'is_recurring', label: 'Recurring', type: 'boolean', group: 'basic' },
  {
    name: 'recurrence_pattern',
    label: 'Recurrence Pattern',
    type: 'text',
    group: 'basic',
    placeholder: 'e.g. Every first Saturday',
    helpText: 'How often it repeats. Each dated occurrence is still its own event.',
    // Shown when recurring, or when a pattern is already stored.
    visibleWhen: (v) => v.is_recurring === true || Boolean(v.recurrence_pattern),
  },
  {
    name: 'accessibility_attributes',
    label: 'Accessibility',
    type: 'tags',
    group: 'location',
  },
  {
    name: 'accessibility_notes',
    label: 'Accessibility Notes',
    type: 'textarea',
    group: 'location',
    colSpan: 2,
  },
  { name: 'target_groups', label: 'Target Groups', type: 'tags', group: 'relationships' },
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'relationships' },
  // Media
  { name: 'images', label: 'Images', type: 'images', group: 'media' },
  { name: 'logo_url', label: 'Event Logo', type: 'image', group: 'media' },
  // Settings
  { name: 'is_featured', label: 'Featured', type: 'boolean', group: 'settings' },
  { name: 'is_public', label: 'Public', type: 'boolean', group: 'settings' },
  {
    name: 'verification_status',
    label: 'Verification Status',
    type: 'select',
    group: 'settings',
    options: [
      // Existing imported events use the database default; preserve it on unrelated edits.
      { value: 'unverified', label: 'Unverified' },
      { value: 'pending', label: 'Pending' },
      { value: 'verified', label: 'Verified' },
      { value: 'rejected', label: 'Rejected' },
    ],
  },
  // External
  { name: 'data_source', label: 'Data Source', type: 'text', group: 'external', readOnly: true },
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
  },
  // Hidden FKs
  { name: 'venue_id', label: 'Venue Reference', type: 'text', group: 'external', hidden: true },
  { name: 'city_id', label: 'City', type: 'text', group: 'external', hidden: true },
  { name: 'country_id', label: 'Country Reference', type: 'text', group: 'external', hidden: true },
  {
    name: 'queer_village_id',
    label: 'Queer Village',
    type: 'text',
    group: 'external',
    readOnly: true,
  },
];

export const eventContentType: ContentTypeConfig = {
  id: 'events',
  tableName: 'events',
  primaryKey: 'id',
  titleField: 'title',
  descriptionField: 'description',
  imageField: 'images',
  icon: Calendar,
  label: { singular: 'Event', plural: 'Events' },
  color: 'hsl(var(--foreground))',
  fields: eventFields,
  defaults: {
    is_featured: false,
    is_free: false,
    is_public: false,
    status: 'active',
    verification_status: 'pending',
  },
  validate: validateEvent,
  defaultSort: { field: 'start_date', dir: 'desc' },
  // Task order: what and when (with its programme), where, entry, then the
  // longer editorial text. The generic "Basic Info" / "Details" hid all of it.
  fieldGroupOrder: [
    'basic',
    'location',
    'details',
    'relationships',
    'media',
    'settings',
    'external',
  ],
  fieldGroupLabels: {
    media: 'Images',
    external: 'Data checks',
    basic: 'When & programme',
    location: 'Where',
    details: 'Entry',
    relationships: 'About & audience',
    settings: 'Visibility & review',
  },
  translatableFields: ['title', 'description', 'accessibility_notes'],
  commentable: true,
  aiAssist: {
    ops: ['quality_review', 'summarize', 'seo_draft', 'auto_tag'],
    // No meta_title/meta_description — events has no such columns. SEO
    // overrides for entity types live in the cms_content_metadata sidecar.
    writableFields: ['description', 'tags'],
  },
  admin: {
    qualityRoute: '/admin/content/event-quality',
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'event',
      metaTable: 'events',
      metaCols: 'id, quality_score, created_at, is_featured',
      mergePath: 'entities',
      fuzzyRpc: 'find_event_fuzzy_duplicate_clusters',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'event',
    archive: { column: 'review_status', value: 'archived', label: 'Archived' },
  },
  publicPath: (row) =>
    row.slug && row.is_public !== false && row.review_status !== 'archived' && !row.duplicate_of_id
      ? `/events/${row.slug}`
      : null,
  // `parent_event_id` is deliberately NOT a field: attaching a child is a search over
  // other events, not a uuid an editor types. It lives in a panel, the same extension
  // point guide picks and sections use.
  extraPanels: [
    {
      id: 'programme',
      label: 'Programme',
      group: 'basic',
      description:
        'The day-by-day events of a festival or multi-part event. Attach existing events as parts of this one.',
      render: (contentId: string) => createElement(EventProgrammePanel, { eventId: contentId }),
    },
    {
      id: 'tour',
      label: 'Trip / tour details',
      group: 'location',
      description:
        'Operator, full package dates, destinations, audience, price and booking status.',
      visibleWhen: (values) => ['tour', 'cruise', 'pride'].includes(String(values.event_type)),
      render: (contentId: string) => createElement(TourDeparturePanel, { eventId: contentId }),
    },
    {
      id: 'cruise',
      label: 'Cruise details',
      group: 'location',
      description:
        'Ship, operator and the day-by-day itinerary. The event itself is the departure: its city is the departure port.',
      visibleWhen: (values) => values.event_type === 'cruise',
      render: (contentId: string) => createElement(CruiseSailingPanel, { eventId: contentId }),
    },
  ],
};

export const eventCollectionContentTypes: Record<string, ContentTypeConfig> = Object.fromEntries(
  [
    { id: 'tours', singular: 'Tour', plural: 'Tours', type: 'tour', scope: 'event_type.eq.tour' },
    {
      id: 'retreats',
      singular: 'Retreat',
      plural: 'Retreats',
      type: 'retreat',
      scope: 'event_type.eq.retreat',
    },
    {
      id: 'cruises',
      singular: 'Cruise',
      plural: 'Cruises',
      type: 'cruise',
      scope: 'event_type.eq.cruise',
    },
    {
      id: 'festival_events',
      singular: 'Festival edition',
      plural: 'Festival editions',
      type: 'festival',
      scope: 'event_type.in.(festival,pride),festival_id.not.is.null',
    },
  ].map((collection) => [
    collection.id,
    {
      ...eventContentType,
      id: collection.id,
      editorContentType: 'events',
      label: { singular: collection.singular, plural: collection.plural },
      listScope: collection.scope,
      defaults: { ...eventContentType.defaults, event_type: collection.type },
      admin: { ...eventContentType.admin, includeInAllContent: false },
    },
  ]),
);
