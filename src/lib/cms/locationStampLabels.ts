import type { StampGroup, StampMethod } from '@/hooks/useLocationStamp';

export const STAMP_GROUP_LABEL: Record<StampGroup, string> = {
  identity: 'Identity',
  place: 'Place',
  contact: 'Contact',
  status: 'Open or closed',
};

export const STAMP_METHOD_LABEL: Record<StampMethod, string> = {
  website: 'Official website',
  phone: 'Phone call',
  email: 'Email',
  on_site: 'On site',
  other: 'Other',
};

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  category: 'Category',
  address: 'Address',
  postal_code: 'Postal code',
  city_id: 'City',
  country_id: 'Country',
  latitude: 'Latitude',
  longitude: 'Longitude',
  phone: 'Phone',
  email: 'Email',
  website: 'Website',
  instagram: 'Instagram',
  closure_status: 'Status',
  duplicate_of_id: 'Merged into another location',
};

export const stampFieldLabel = (field: string) => FIELD_LABEL[field] ?? field;

/** An empty field is a checked value too, so it is named rather than left blank. */
export const stampValueText = (value: unknown) =>
  value === null || value === undefined || value === '' ? 'Empty' : String(value);
