import { nullableRpc } from '@/integrations/supabase/nullable-rpc';
import { useCallback, useState } from 'react';
import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';
import {
  LocationAutocomplete,
  type AddressComponents,
} from '@/components/ui/location-autocomplete';
import { useAddressResolver } from '@/hooks/useAddressResolver';
import { Check } from '@/components/icons';
import { toast } from 'sonner';
import {
  hotelLocationPatch,
  hotelLocationSnapshot,
  validPropertyPoint,
} from '@/lib/cms/hotelLocation';

/**
 * Location field for the 'location' type.
 * Renders a plain text address input with autocomplete suggestions.
 * When an address is selected:
 * - The address text is stored in this field
 * - Latitude/longitude are auto-populated (hidden fields)
 * - City, state, country, postal code are auto-populated
 * - city_id and country_id are auto-linked via edge function resolver
 */
export function LocationField({
  field,
  value,
  onChange,
  error,
  disabled,
  setFields,
  allValues,
}: FieldProps) {
  const { resolveAddress } = useAddressResolver();
  const [resolved, setResolved] = useState(false);

  const handleAddressChange = useCallback(
    async (
      address: string,
      coordinates?: { lat: number; lng: number },
      components?: AddressComponents,
    ) => {
      // Hotel updates are atomic: a selected property and its validated point
      // must reach the editor together. Other location fields retain their existing behavior.
      const propertyAddress =
        !!field.requirePropertyAddress && !!setFields && !!field.relatedFields;
      if (!propertyAddress) onChange(address);
      setResolved(false);

      if (!setFields || !field.relatedFields) return;

      const updates: Record<string, unknown> = {};
      const map = field.relatedFields;
      if (propertyAddress) {
        updates[field.name] = address;
        if (coordinates && !validPropertyPoint(coordinates.lat, coordinates.lng))
          coordinates = undefined;
      }

      // Structured street + number. A picked suggestion sets both (null when the
      // suggestion has none, so an old number cannot survive under a new
      // street); typed free text clears them, because they would no longer
      // describe the address in the field. address_extra is left alone: it is
      // typed by hand and not part of any suggestion.
      if (map.street) updates[map.street] = components?.street ?? null;
      if (map.house_number) updates[map.house_number] = components?.housenumber ?? null;

      // Auto-fill text fields from structured address components
      if (components) {
        if (map.city && components.city) updates[map.city] = components.city;
        if (map.state && components.state) updates[map.state] = components.state;
        if (map.country && components.country) updates[map.country] = components.country;
        if (map.postal_code && components.postcode) updates[map.postal_code] = components.postcode;
      }

      // Auto-populate lat/lng from coordinates. For opted-in address fields,
      // manually changing an address without a newly validated position must
      // not leave directions pointing to the previous place.
      if (coordinates) {
        const latField = map.latitude || 'latitude';
        const lngField = map.longitude || 'longitude';
        updates[latField] = coordinates.lat;
        updates[lngField] = coordinates.lng;
      } else if (
        field.clearCoordinatesOnAddressChange &&
        map.latitude &&
        map.longitude &&
        address.trim() !== String(value ?? '').trim()
      ) {
        updates[map.latitude] = null;
        updates[map.longitude] = null;
      }

      // Apply text fields and the coordinate pair atomically for hotels.
      const applied = propertyAddress
        ? hotelLocationPatch({ ...allValues, [field.name]: value }, updates, !!coordinates)
        : updates;
      if (Object.keys(applied).length > 0) {
        if (propertyAddress) setFields(applied, { validatedHotelPosition: !!coordinates });
        else setFields(applied);
      }
      const expectedValues = propertyAddress
        ? hotelLocationSnapshot({ ...allValues, ...applied })
        : undefined;

      // Resolve city_id/country_id via edge function
      if (components?.country) {
        const result = await resolveAddress(
          components.city,
          components.country,
          coordinates?.lat,
          coordinates?.lng,
        );
        if (result) {
          const fkUpdates: Record<string, unknown> = {};
          if (map.city_id && result.city_id) fkUpdates[map.city_id] = result.city_id;
          if (map.country_id && result.country_id) fkUpdates[map.country_id] = result.country_id;
          // Also update city/country names from resolver (may be more canonical)
          if (map.city && result.city_name) fkUpdates[map.city] = result.city_name;
          if (map.country && result.country_name) fkUpdates[map.country] = result.country_name;

          // Resolve queer village from coordinates
          if (coordinates && map.queer_village_id) {
            try {
              const { data: villages } = await nullableRpc('find_queer_village', {
                p_lat: coordinates.lat,
                p_lng: coordinates.lng,
                p_city_id: result.city_id ?? null,
              });
              if (villages?.[0]?.village_id) {
                fkUpdates[map.queer_village_id] = villages[0].village_id;
              }
            } catch (e) {
              console.warn('Queer village resolution failed:', e);
            }
          }

          if (Object.keys(fkUpdates).length > 0) {
            if (propertyAddress) {
              // Bind the async city/country answer to the actual selected
              // property, not a later manual edit, another record or reset.
              // Only the already-selected exact point may be retained.
              if (coordinates) {
                fkUpdates[map.latitude || 'latitude'] = coordinates.lat;
                fkUpdates[map.longitude || 'longitude'] = coordinates.lng;
              }
              setFields(fkUpdates, { expectedValues, validatedHotelPosition: !!coordinates });
            } else {
              setFields(fkUpdates);
            }
          }
          // A hotel resolver response is conditional; do not claim it linked
          // the city if a subsequent edit or reset made the update stale.
          if (!propertyAddress) setResolved(true);

          if (result.created) {
            toast.success(`New city created: ${result.city_name}`);
          }
        }
      }
    },
    [
      onChange,
      setFields,
      field.relatedFields,
      field.clearCoordinatesOnAddressChange,
      field.requirePropertyAddress,
      field.name,
      allValues,
      value,
      resolveAddress,
    ],
  );

  return (
    <FieldWrapper field={field} error={error}>
      <LocationAutocomplete
        value={String(value ?? '')}
        onChange={handleAddressChange}
        placeholder={field.placeholder || 'Search for an address...'}
        required={field.required}
        disabled={disabled}
        requirePropertyAddress={field.requirePropertyAddress}
      />
      {resolved && (
        <div className="flex items-center gap-1 mt-1">
          <Check className="w-3.5 h-3.5 text-foreground" />
          <span className="text-xs text-foreground">City & country linked</span>
        </div>
      )}
    </FieldWrapper>
  );
}
