import { Building } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { validateVenue } from '@/utils/contentValidation';
import { VENUE_CATEGORY_OPTIONS } from '@/lib/venueCategories';
import { isAdminOnlyClosedVenue } from '@/lib/venueClosureLabel';

const DATE_PRECISION_OPTIONS = [
  { value: 'day', label: 'Day' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
  { value: 'decade', label: 'Decade' },
];

export const venueFields: FieldConfig[] = [
  // Basic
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
  { name: 'slug', label: 'Slug', type: 'text', group: 'basic' },
  { name: 'description', label: 'Description', type: 'richtext', group: 'basic', colSpan: 2 },
  {
    name: 'category',
    label: 'Category',
    type: 'select',
    required: true,
    group: 'basic',
    filterable: true,
    // Was a hand-maintained list offering beach / cruise_club / bookstore, none of which
    // venues_category_check allows — picking one failed the save outright — while
    // omitting event-venue, which is legal and in use. Organisation is a role
    // on the parent identity, rather than a physical-location category.
    options: VENUE_CATEGORY_OPTIONS,
  },
  {
    name: 'accommodation_type',
    label: 'Accommodation Type',
    type: 'select',
    group: 'basic',
    options: [
      { value: 'hotel', label: 'Hotel' },
      { value: 'hostel', label: 'Hostel' },
      { value: 'bnb', label: 'B&B' },
      { value: 'apartment', label: 'Apartment' },
      { value: 'resort', label: 'Resort' },
      { value: 'guesthouse', label: 'Guesthouse' },
      { value: 'villa', label: 'Villa' },
      { value: 'campground', label: 'Campground' },
    ],
  },
  // Location
  {
    name: 'address',
    label: 'Address',
    type: 'location',
    group: 'location',
    resolverType: 'address',
    relatedFields: {
      city: 'city',
      state: 'state',
      country: 'country',
      postal_code: 'postal_code',
      latitude: 'latitude',
      longitude: 'longitude',
      city_id: 'city_id',
      country_id: 'country_id',
      queer_village_id: 'queer_village_id',
      street: 'street',
      house_number: 'house_number',
    },
  },
  // Structured parts of the address. Shown on the venue page in the country's
  // own order (src/lib/addressFormat.ts); empty street = the free text above is
  // shown instead. Picking an address suggestion fills street + number.
  { name: 'street', label: 'Street', type: 'text', group: 'location', maxLength: 200 },
  { name: 'house_number', label: 'House number', type: 'text', group: 'location', maxLength: 32 },
  {
    name: 'address_extra',
    label: 'Address supplement',
    type: 'text',
    group: 'location',
    maxLength: 200,
    placeholder: 'Floor, unit, courtyard',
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
    label: 'State/Province',
    type: 'subdivision_select',
    group: 'location',
    relatedFields: { country_id: 'country_id' },
  },
  { name: 'postal_code', label: 'Postal Code', type: 'text', group: 'location' },
  { name: 'timezone', label: 'Timezone', type: 'text', group: 'location', readOnly: true },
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
    name: 'phone',
    label: 'Phone',
    type: 'phone',
    group: 'details',
    helpText:
      'Saved as +<country code><number> without spaces, e.g. +493012345678. A national number is converted using the country.',
  },
  { name: 'email', label: 'Email', type: 'email', group: 'details' },
  { name: 'website', label: 'Website', type: 'url', group: 'details' },
  {
    name: 'social_links',
    label: 'Social links',
    type: 'social_links',
    group: 'details',
    colSpan: 2,
  },
  { name: 'instagram', label: 'Instagram', type: 'text', group: 'details', placeholder: '@handle' },
  {
    // A number, NOT a select, because venues.price_range is an integer column.
    // SelectField emits strings and nothing coerces on save, so string options
    // built a z.enum that rejected the number Postgres returns — the same
    // defect that made redirects unsavable. hotels.price_range was already
    // correct; this matches it.
    name: 'price_range',
    label: 'Price Range (1-4)',
    type: 'number',
    group: 'details',
    min: 1,
    max: 4,
    helpText: '1 = budget, 2 = mid-range, 3 = upscale, 4 = fine dining.',
  },
  {
    name: 'hours',
    label: 'Opening Hours',
    type: 'json',
    group: 'details',
    helpText: 'Opening and closing time per day',
  },
  { name: 'amenities', label: 'Amenities', type: 'tags', group: 'details' },
  { name: 'services', label: 'Services', type: 'tags', group: 'details' },
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'details' },
  { name: 'accessibility_attributes', label: 'Accessibility', type: 'tags', group: 'details' },
  { name: 'target_groups', label: 'Target Groups', type: 'tags', group: 'details' },
  {
    name: 'audience',
    label: 'Audience',
    type: 'multiselect',
    group: 'details',
    helpText: 'Optional. Who the venue is for. Leave empty if unsure.',
    options: [
      { value: 'women', label: 'Women' },
      { value: 'men', label: 'Men' },
      { value: 'trans', label: 'Trans people' },
      { value: 'nonbinary', label: 'Nonbinary people' },
      { value: 'queer_youth', label: 'Queer youth' },
      { value: 'seniors', label: 'Seniors' },
      { value: 'bipoc', label: 'BIPOC' },
      { value: 'everyone', label: 'Everyone' },
    ],
  },
  {
    name: 'languages',
    label: 'Languages',
    type: 'tags',
    group: 'details',
    helpText: 'Optional. Languages spoken, as lowercase 2-letter ISO 639-1 codes (en, de, es).',
  },
  { name: 'accessibility_notes', label: 'Accessibility Notes', type: 'textarea', group: 'details' },
  { name: 'booking_url', label: 'Booking URL', type: 'url', group: 'details' },
  { name: 'venue_subtype', label: 'Venue Subtype', type: 'text', group: 'details' },
  { name: 'is_organizer', label: 'Is Organizer', type: 'boolean', group: 'details' },
  {
    name: 'organizer_handles',
    label: 'Organizer Handles',
    type: 'json',
    group: 'details',
    helpText: 'Social handles for organizer venues',
  },
  { name: 'content_language', label: 'Content Language', type: 'text', group: 'details' },
  // Media
  { name: 'images', label: 'Images', type: 'images', group: 'media' },
  { name: 'logo_url', label: 'Logo', type: 'image', group: 'media' },
  // Settings
  // The legacy `venues.featured` column was dropped in PR #312; the toggle kept writing
  // to it and did nothing. `is_featured` is the column every other entity uses.
  { name: 'is_featured', label: 'Featured', type: 'boolean', group: 'settings' },
  {
    name: 'verification_source',
    label: 'Verification Source',
    type: 'text',
    group: 'settings',
    helpText: 'Required before marking a venue verified (for example: owner, editor visit).',
  },
  {
    name: 'verification_evidence',
    label: 'Verification Evidence',
    type: 'json',
    group: 'settings',
    helpText: 'Evidence and citations supporting verification. Required before verification.',
  },
  { name: 'verified', label: 'Verified', type: 'boolean', group: 'settings' },
  {
    name: 'verified_at',
    label: 'Verified At',
    type: 'datetime',
    group: 'settings',
    readOnly: true,
  },
  { name: 'star_rating', label: 'Star Rating', type: 'number', group: 'settings', min: 1, max: 5 },
  {
    name: 'closure_status',
    label: 'Closure status',
    type: 'select',
    group: 'settings',
    filterable: true,
    // Vocabulary: public.location_closure_statuses (FK).
    options: [
      { value: 'open', label: 'Open' },
      { value: 'unknown', label: 'Unknown' },
      { value: 'presumed_closed', label: 'Presumed closed' },
      { value: 'temporarily_closed', label: 'Temporarily closed' },
      { value: 'permanently_closed', label: 'Permanently closed' },
      { value: 'relocated', label: 'Relocated' },
      { value: 'renamed', label: 'Renamed' },
      { value: 'demolished', label: 'Demolished' },
    ],
    helpText:
      'Permanently closed, relocated, renamed and demolished venues are kept as history and shown in the CMS only.',
  },
  { name: 'opened_on', label: 'Opened on', type: 'date', group: 'settings' },
  {
    name: 'opened_on_precision',
    label: 'Opened: how exact',
    type: 'select',
    group: 'settings',
    options: DATE_PRECISION_OPTIONS,
    helpText:
      'Required with an opening date. If only the year is known, enter 1 January and pick Year.',
  },
  { name: 'closed_on', label: 'Closed on', type: 'date', group: 'settings' },
  {
    name: 'closed_on_precision',
    label: 'Closed: how exact',
    type: 'select',
    group: 'settings',
    options: DATE_PRECISION_OPTIONS,
    helpText: 'Required with a closing date.',
  },
  {
    name: 'closure_source',
    label: 'Closure source',
    type: 'text',
    group: 'settings',
    helpText: 'Link to the report of the closure.',
  },
  {
    name: 'closed_at',
    label: 'Marked closed at',
    type: 'datetime',
    group: 'settings',
    readOnly: true,
    helpText: 'When this record was marked closed. Set from the closure status.',
  },
  // External (read-only)
  {
    name: 'foursquare_id',
    label: 'Foursquare ID',
    type: 'text',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'foursquare_rating',
    label: 'Foursquare Rating',
    type: 'number',
    group: 'external',
    readOnly: true,
  },
  { name: 'data_source', label: 'Data Source', type: 'text', group: 'external', readOnly: true },
  {
    name: 'tripadvisor_id',
    label: 'TripAdvisor ID',
    type: 'text',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'tripadvisor_rating',
    label: 'TripAdvisor Rating',
    type: 'number',
    group: 'external',
    readOnly: true,
  },
  {
    name: 'tripadvisor_review_count',
    label: 'TripAdvisor Reviews',
    type: 'number',
    group: 'external',
    readOnly: true,
  },
  { name: 'tomtom_id', label: 'TomTom ID', type: 'text', group: 'external', readOnly: true },
  {
    name: 'tomtom_rating',
    label: 'TomTom Rating',
    type: 'number',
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
    // Setting "No" in the open-items spreadsheet is how a row is marked done.
    importable: true,
    filterable: true,
    listColumn: true,
    essentialInList: true,
  },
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

export const venueContentType: ContentTypeConfig = {
  id: 'venues',
  tableName: 'venues',
  primaryKey: 'id',
  titleField: 'name',
  descriptionField: 'description',
  imageField: 'images',
  icon: Building,
  label: { singular: 'Venue', plural: 'Venues' },
  color: 'hsl(var(--foreground))',
  fieldGroupLabels: {
    basic: 'Identity',
    location: 'Address & map',
    details: 'Contact & hours',
    media: 'Images',
    settings: 'Status & verification',
    external: 'Imported data',
  },
  fields: venueFields,
  // Has to follow the field above to `is_featured` — `defaults` goes into every
  // CREATE payload, so the name dropped in PR #312 400'd the whole insert.
  defaults: { is_featured: false, verified: false },
  validate: validateVenue,
  fieldGroupOrder: ['basic', 'location', 'details', 'media', 'settings', 'external'],
  translatableFields: ['name', 'description', 'accessibility_notes'],
  commentable: true,
  aiAssist: {
    ops: ['quality_review', 'summarize', 'seo_draft', 'auto_tag', 'fact_check'],
    // No meta_title/meta_description — venues has no such columns. SEO
    // overrides for entity types live in the cms_content_metadata sidecar.
    writableFields: ['description', 'tags'],
  },
  admin: {
    qualityRoute: '/admin/quality',
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'venue',
      metaTable: 'venues',
      metaCols: 'id, quality_score, trust_score, images, created_at, is_featured',
      mergePath: 'venue',
      // Deliberately no autoMergeRpc. run_venue_fuzzy_automerge was retired in
      // 20330101100300: it merged on the same broken 150 m geo gate as the old
      // sweep arm and, unlike run_dedup_truth_sweep, never read
      // dedup_review_queue — so the button could merge a pair a human had
      // explicitly rejected. Venues are swept nightly server-side instead.
      fuzzyRpc: 'find_fuzzy_duplicate_clusters',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'venue',
    archive: { column: 'review_status', value: 'archived', label: 'Archived' },
  },
  publicPath: (row) => (row.slug && !isAdminOnlyClosedVenue(row) ? `/venues/${row.slug}` : null),
};
