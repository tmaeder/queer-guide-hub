import { ShoppingBag } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';

const hasValue = (v: unknown) => v != null && String(v).trim() !== '';
/** Book facts apply to the Books & art department. A value already set stays
 *  visible whatever the department, so no stored data is hidden. */
const isBook = (v: Record<string, unknown>) => v.department === 'books_art';
/** Ticket, membership and donation facts live under Services. */
const isService = (v: Record<string, unknown>) => v.department === 'services';

export const marketplaceFields: FieldConfig[] = [
  {
    name: 'title',
    label: 'Title',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
  },
  { name: 'description', label: 'Description', type: 'richtext', group: 'basic', colSpan: 2 },
  // Brand and seller are different parties: the brand MAKES the product, the
  // seller is the shop the buy button opens (a book's brand is its authors; a
  // retailer sells many brands). The public page names both when they differ.
  {
    name: 'brand',
    label: 'Brand (maker)',
    type: 'text',
    group: 'basic',
    helpText: 'Who makes it, e.g. "TomboyX". For a book, the author.',
  },
  {
    name: 'business_name',
    label: 'Seller',
    type: 'text',
    required: true,
    group: 'basic',
    helpText: 'The shop the buy button opens, e.g. "Otherwild". Can be the same as the brand.',
  },
  { name: 'business_type', label: 'Seller type', type: 'text', group: 'basic' },
  {
    name: 'book_format',
    label: 'Book format',
    type: 'text',
    group: 'basic',
    visibleWhen: (v) => isBook(v) || hasValue(v.book_format),
    helpText: 'Optional. e.g. "Paperback", "Hardcover", "Ebook".',
  },
  {
    name: 'book_language',
    label: 'Book language',
    type: 'text',
    group: 'basic',
    visibleWhen: (v) => isBook(v) || hasValue(v.book_language),
    helpText: 'Optional. Two-letter language code, e.g. "en" for English, "de" for German.',
  },
  {
    name: 'publisher',
    label: 'Publisher',
    type: 'text',
    group: 'basic',
    visibleWhen: (v) => isBook(v) || hasValue(v.publisher),
    helpText: 'Optional.',
  },
  // Classification: the two pickers readers browse by. Browse group is the
  // shelf on /marketplace (e.g. "Tops"); product type narrows it ("T-shirts").
  {
    name: 'subcategory_group',
    label: 'Browse group',
    type: 'select',
    group: 'relationships',
    helpText: 'The shelf this appears on when readers browse the marketplace, e.g. "Tops".',
    dynamicOptions: {
      table: 'taxonomy_terms',
      valueColumn: 'value',
      labelColumn: 'name',
      activeColumn: 'is_active',
      orderBy: 'sort_order',
      filters: { taxonomy: 'marketplace_browse' },
      valuePrefix: 'group:',
      extraColumns: ['id', 'parent_id'],
    },
  },
  {
    name: 'subcategory_fine',
    label: 'Product type',
    type: 'select',
    group: 'relationships',
    helpText:
      'A narrower type inside the browse group, e.g. "T-shirts". Choose a browse group first.',
    dynamicOptions: {
      table: 'taxonomy_terms',
      valueColumn: 'value',
      labelColumn: 'name',
      activeColumn: 'is_active',
      orderBy: 'sort_order',
      filters: { taxonomy: 'marketplace_browse' },
      valuePrefix: 'fine:',
      extraColumns: ['id', 'parent_id'],
    },
  },
  {
    name: 'category',
    label: 'Listing kind',
    type: 'select',
    required: true,
    group: 'basic',
    filterable: true,
    options: [
      { value: 'products', label: 'Product' },
      { value: 'services', label: 'Service' },
    ],
  },
  {
    name: 'subcategory',
    label: 'Feed subcategory',
    type: 'text',
    group: 'external',
    helpText: 'As the merchant feed names it. Shown as "Category" on the listing page.',
  },
  // The level is corrected on its own: changing a category never lowers it.
  {
    name: 'content_rating',
    label: 'Protection level (current)',
    type: 'text',
    group: 'relationships',
    readOnly: true,
    helpText:
      'What readers see today. Changing the category can raise this level but never lowers it.',
  },
  {
    name: 'content_rating_override',
    label: 'Set protection level',
    type: 'select',
    placeholder: 'Automatic',
    group: 'relationships',
    helpText:
      'Optional. Replaces the automatic level, up or down. "Suggestive" and "Safe" are visible to everyone, "Adult" and "Explicit" only behind the 18+ notice.',
    options: [
      { value: 'sfw', label: 'Safe' },
      { value: 'suggestive', label: 'Suggestive' },
      { value: 'adult', label: 'Adult' },
      { value: 'explicit', label: 'Explicit' },
    ],
  },
  {
    name: 'category_id',
    label: 'Legacy editorial category',
    type: 'select',
    group: 'external',
    helpText:
      'An older category list the public site does not read. Use Browse group and Product type instead.',
    dynamicOptions: {
      table: 'marketplace_categories',
      valueColumn: 'id',
      labelColumn: 'name',
      orderBy: 'sort_order',
      activeColumn: 'is_active',
    },
  },
  { name: 'price', label: 'Price', type: 'number', group: 'details', min: 0 },
  {
    name: 'price_type',
    label: 'Price Type',
    type: 'select',
    group: 'details',
    options: [
      { value: 'fixed', label: 'Fixed' },
      { value: 'starting_at', label: 'Starting at' },
      { value: 'negotiable', label: 'Negotiable' },
      { value: 'free', label: 'Free' },
    ],
  },
  { name: 'currency', label: 'Currency', type: 'text', group: 'details' },
  {
    name: 'event_date',
    label: 'Event date',
    type: 'datetime',
    group: 'details',
    visibleWhen: (v) => isService(v) || hasValue(v.event_date),
    helpText: 'Optional, tickets only. Date of the event the ticket is for.',
  },
  {
    name: 'billing_interval',
    label: 'Billing interval',
    type: 'select',
    group: 'details',
    visibleWhen: (v) => isService(v) || hasValue(v.billing_interval),
    helpText: 'Optional, memberships and services only. How often it is billed.',
    options: [
      { value: 'one_time', label: 'One-time' },
      { value: 'week', label: 'Weekly' },
      { value: 'month', label: 'Monthly' },
      { value: 'year', label: 'Yearly' },
    ],
  },
  {
    name: 'recipient',
    label: 'Donation recipient',
    type: 'text',
    group: 'details',
    visibleWhen: (v) => isService(v) || hasValue(v.recipient),
    helpText: 'Optional, donations only. Who the money goes to.',
  },
  { name: 'contact_email', label: 'Contact Email', type: 'email', group: 'details' },
  { name: 'contact_phone', label: 'Contact Phone', type: 'phone', group: 'details' },
  { name: 'website', label: 'Website', type: 'url', group: 'details' },
  {
    name: 'location',
    label: 'Ships from',
    type: 'text',
    group: 'location',
    helpText: 'Where the seller ships from, e.g. "Berlin, Germany".',
  },
  {
    name: 'social_media',
    label: 'Social Media',
    type: 'social_links',
    group: 'details',
    colSpan: 2,
  },
  { name: 'external_url', label: 'Product Page URL', type: 'url', group: 'details' },
  { name: 'availability', label: 'Availability', type: 'text', group: 'details' },
  { name: 'shipping_available', label: 'Shipping Available', type: 'boolean', group: 'details' },
  { name: 'shipping_info', label: 'Shipping Info', type: 'text', group: 'details' },
  { name: 'images', label: 'Images', type: 'images', group: 'media' },
  { name: 'featured', label: 'Featured', type: 'boolean', group: 'settings' },
  { name: 'in_stock', label: 'In Stock', type: 'boolean', group: 'settings' },
  // `verified` and `needs_attention` were declared here but neither column
  // exists on marketplace_listings — `verified` also sat in `defaults` (so every
  // create 400'd) and `needs_attention` was driving a server-side filter and a
  // list column against nothing. Verification state is `last_verified_at`;
  // triage state is `review_status`.
  {
    name: 'last_verified_at',
    label: 'Last Verified',
    type: 'datetime',
    group: 'settings',
    readOnly: true,
    listColumn: true,
    essentialInList: true,
  },
  {
    name: 'lgbti_relevance_score',
    label: 'LGBTQ+ Relevance',
    type: 'number',
    group: 'settings',
    min: 0,
    max: 1,
  },
  {
    name: 'status',
    label: 'Status',
    type: 'select',
    group: 'settings',
    filterable: true,
    options: [
      { value: 'active', label: 'Active' },
      { value: 'inactive', label: 'Inactive' },
      { value: 'sold_out', label: 'Sold out' },
      { value: 'archived', label: 'Archived' },
    ],
  },
];

export const marketplaceContentType: ContentTypeConfig = {
  id: 'marketplace_listings',
  tableName: 'marketplace_listings',
  listSearchRpc: 'admin_search_marketplace_listings',
  primaryKey: 'id',
  titleField: 'title',
  descriptionField: 'description',
  imageField: 'images',
  icon: ShoppingBag,
  label: { singular: 'Listing', plural: 'Marketplace Listings' },
  color: 'hsl(var(--foreground))',
  fields: marketplaceFields,
  defaults: {
    status: 'inactive',
    featured: false,
    in_stock: true,
    shipping_available: false,
    currency: 'USD',
    price_type: 'fixed',
  },
  fieldGroupOrder: [
    'basic',
    'details',
    'relationships',
    'location',
    'media',
    'external',
    'settings',
  ],
  fieldGroupLabels: {
    basic: 'Product',
    details: 'Price & contact',
    relationships: 'Classification',
    location: 'Ships from',
    media: 'Photos',
    external: 'Imported data',
    settings: 'Status',
  },
  admin: {
    qualityRoute: '/admin/quality',
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'marketplace',
      metaTable: 'marketplace_listings',
      metaCols: 'id, quality_score, created_at',
      mergePath: 'entities',
      fuzzyRpc: 'find_marketplace_fuzzy_duplicate_clusters',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'marketplace',
    archive: { column: 'status', value: 'inactive', label: 'Inactive' },
  },
  publicPath: (row) => (row.slug ? `/marketplace/${row.slug}` : null),
};
