import { createElement } from 'react';
import { MapPin } from '@/components/icons';
import { CityCodeBadges } from '@/components/admin/CityCodeBadges';
import { cityCodesFromRow } from '@/lib/cityCodes';
import { countLink } from './countLink';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { venueContentType } from './venue';
import { eventContentType } from './event';

export const cityFields: FieldConfig[] = [
  {
    name: 'name',
    label: 'City Name',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
  },
  { name: 'slug', label: 'Slug', type: 'text', group: 'basic' },
  // Plain text: the city page and its translations render it as text, so a
  // rich-text editor would put its HTML tags on the page.
  { name: 'description', label: 'Description', type: 'textarea', group: 'basic', colSpan: 2 },
  { name: 'region_name', label: 'Region', type: 'text', group: 'basic' },
  // Part of the city's identity key (99991791233840), so it is not editable
  // here: changing it can collide with a same-name twin. The region backfill
  // owns it.
  {
    name: 'region_code',
    label: 'Region Code',
    type: 'text',
    group: 'basic',
    readOnly: true,
    helpText: 'ISO 3166-2, e.g. US-ME. Set by the region backfill; empty means not resolved yet.',
  },
  // Picker, not a stored value: `cities` has `country_id` only, no `country`
  // text column. See the `virtual` note on queer_villages.city.
  {
    name: 'country',
    label: 'Country',
    type: 'country_autocomplete',
    group: 'basic',
    virtual: true,
    relatedFields: { country_id: 'country_id' },
  },
  { name: 'population', label: 'Population', type: 'number', group: 'details', sortable: true },
  { name: 'is_capital', label: 'Capital City', type: 'boolean', group: 'details' },
  {
    name: 'is_regional_capital',
    label: 'Regional Capital',
    type: 'boolean',
    group: 'details',
    helpText:
      'Capital of a first-level subdivision (Bundesland, state, région). Independent of Capital City — a city-state is both. Kept in step by the Wikidata P1376 backfill; editing it here wins until that runs again.',
  },
  {
    name: 'capital_of_region',
    label: 'Capital Of',
    type: 'text',
    group: 'details',
    helpText: 'The subdivision this city is the capital of. Not the same as Region.',
  },
  { name: 'is_major_city', label: 'Major City', type: 'boolean', group: 'details' },
  { name: 'latitude', label: 'Latitude', type: 'number', group: 'location', min: -90, max: 90 },
  { name: 'longitude', label: 'Longitude', type: 'number', group: 'location', min: -180, max: 180 },
  { name: 'timezone', label: 'Timezone', type: 'text', group: 'location' },
  { name: 'elevation_m', label: 'Elevation (m)', type: 'number', group: 'details' },
  { name: 'climate_type', label: 'Climate', type: 'text', group: 'details' },
  { name: 'area_km2', label: 'Area (km²)', type: 'number', group: 'details' },
  { name: 'local_language', label: 'Local Language', type: 'text', group: 'details' },
  { name: 'official_website', label: 'Official Website', type: 'url', group: 'details' },
  // Flight-search target (Aviasales destinationIata), NOT "the city's airport":
  // Aachen's is DUS. The public page states local_airport_codes or "No".
  {
    name: 'major_airport_code',
    label: 'Booking airport (flight search)',
    type: 'text',
    group: 'details',
  },
  { name: 'best_time_to_visit', label: 'Best Time to Visit', type: 'text', group: 'details' },
  { name: 'local_customs', label: 'Local Customs', type: 'textarea', group: 'details' },
  {
    name: 'cost_of_living',
    label: 'Cost of Living',
    type: 'json',
    group: 'details',
    helpText: 'Cost of living data',
  },
  {
    name: 'transportation_info',
    label: 'Transportation',
    type: 'json',
    group: 'details',
    helpText: 'Transportation details',
  },
  {
    name: 'demographics',
    label: 'Demographics',
    type: 'json',
    group: 'details',
    helpText: 'City demographics',
  },
  { name: 'postal_codes', label: 'Postal Codes', type: 'tags', group: 'details' },
  { name: 'area_codes', label: 'Area Codes', type: 'tags', group: 'details' },
  {
    name: 'airport_codes',
    label: 'Linked airports (same country)',
    type: 'tags',
    group: 'details',
  },
  // Derived by run_city_airport_link: the same set as airport_codes, split by
  // whether the airport sits IN the city. Read-only — editing them here would be
  // overwritten by the nightly sweep. The public "Nearest airports" list is NOT
  // these: it is computed live, across borders, by city_nearest_airports().
  {
    name: 'local_airport_codes',
    label: 'Airports in this city',
    type: 'tags',
    group: 'details',
    readOnly: true,
  },
  {
    name: 'nearest_airport_codes',
    label: 'Linked airports outside city',
    type: 'tags',
    group: 'details',
    readOnly: true,
  },
  {
    name: 'nearest_airport_km',
    label: 'Linked airport distance (km)',
    type: 'number',
    group: 'details',
    readOnly: true,
  },
  { name: 'sister_cities', label: 'Sister Cities', type: 'tags', group: 'details' },
  { name: 'notable_landmarks', label: 'Notable Landmarks', type: 'tags', group: 'details' },
  { name: 'economy_sectors', label: 'Economy Sectors', type: 'tags', group: 'details' },
  { name: 'universities', label: 'Universities', type: 'tags', group: 'details' },
  {
    name: 'lgbt_friendly_rating',
    label: 'LGBTQ+ Friendly Rating',
    type: 'number',
    group: 'lgbtq',
    min: 0,
    max: 10,
  },
  { name: 'image_url', label: 'City Image', type: 'image', group: 'media' },
  { name: 'curated_image_url', label: 'Curated Image', type: 'image', group: 'media' },
  { name: 'country_id', label: 'Country Reference', type: 'text', group: 'external', hidden: true },
  // ISO codes beside the name: since 99991791233840 a country can hold two
  // same-name cities in different regions, so the name alone is ambiguous.
  {
    name: 'city_codes',
    label: 'Country / Region',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    listRender: (row) => createElement(CityCodeBadges, cityCodesFromRow(row)),
  },
  {
    name: 'country_name',
    label: 'Country',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    essentialInList: true,
    listRender: (row) => {
      const c = row.countries as { name?: string } | null | undefined;
      return c?.name ?? null;
    },
  },
  {
    name: 'equality_score',
    label: 'Equality Score',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    essentialInList: true,
    listRender: (row) => {
      const c = row.countries as { equality_score?: number } | null | undefined;
      return c?.equality_score != null ? String(c.equality_score) : null;
    },
  },
  {
    name: 'venue_count',
    label: 'Venues',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    listRender: (row) => countLink(row, 'venues', 'venues', 'city_id'),
  },
  {
    name: 'event_count',
    label: 'Events',
    type: 'text',
    group: 'external',
    hidden: true,
    virtual: true,
    listColumn: true,
    listRender: (row) => countLink(row, 'events', 'events', 'city_id'),
  },
];

export const cityContentType: ContentTypeConfig = {
  id: 'cities',
  tableName: 'cities',
  primaryKey: 'id',
  writeCreatedBy: false,
  titleField: 'name',
  descriptionField: 'description',
  imageField: 'image_url',
  icon: MapPin,
  label: { singular: 'City', plural: 'Cities' },
  color: 'hsl(var(--foreground))',
  fields: cityFields,
  // Creation goes through the resolver, not a plain insert.
  //
  // `cities` carries four unique indexes and all four key on the string, so
  // they cannot stop the one duplicate class that still occurs: the same place
  // under a different name. Measured on production 2026-08-25, exact-name, QID
  // and slug duplicate groups are all zero while 196 pairs sit within 2 km of
  // each other in the same country. The resolver additionally probes
  // city_aliases and the Wikidata QID, follows duplicate_of_id to the surviving
  // row, and refuses when two candidates are equally plausible — `cities` holds
  // at most one row per (name, country), so it cannot represent Charleston SC
  // beside Charleston IL and a "best match" would silently pick one.
  //
  // p_actor: 'admin' waives the resolver's evidence bar, which is correct here
  // and only here — a person is looking at the form and can vouch for a city
  // that has no coordinates yet. Automated callers must not pass it.
  createRpc: {
    fn: 'admin_city_resolve_or_create',
    args: (saveData) => ({
      p_name: saveData.name,
      p_country_id: saveData.country_id ?? null,
      p_region_hint: saveData.region_name ?? null,
      p_lat: saveData.latitude ?? null,
      p_lng: saveData.longitude ?? null,
      p_wikidata_qid: saveData.wikidata_qid ?? null,
      p_source_slug: 'admin-cms',
      p_actor: 'admin',
    }),
  },
  listSelect: '*,countries(name,code,equality_score),venues(count),events(count)',
  listCountsAfterPagination: true,
  // The Venues/Events counts link to those lists; count what the lists show.
  listEmbedScopes: [
    { embed: 'venues', type: venueContentType },
    { embed: 'events', type: eventContentType },
  ],
  fieldGroupOrder: ['basic', 'location', 'details', 'lgbtq', 'media', 'external'],
  fieldGroupLabels: {
    basic: 'Identity & country',
    location: 'Map & coordinates',
    details: 'Visitor facts',
    lgbtq: 'Queer context',
    media: 'Images',
    external: 'Data checks',
  },
  translatableFields: ['name', 'description'],
  commentable: true,
  admin: {
    qualityRoute: '/admin/quality',
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'city',
      metaTable: 'cities',
      metaCols: 'id, quality_score:completeness_score, trust_score, created_at',
      mergePath: 'city',
    },
  },
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'city',
    archive: { column: 'shell_status', value: 'ghost', label: 'Not a place' },
  },
  publicPath: (row) => (row.slug ? `/city/${row.slug}` : null),
};
