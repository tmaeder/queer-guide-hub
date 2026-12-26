import { useState, useEffect, useCallback } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Check, ChevronsUpDown } from '@/components/icons';
import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { listFromWhere } from '@/hooks/usePageFetchers';
import { useAddressResolver } from '@/hooks/useAddressResolver';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useDebounce } from '@/hooks/useDebounce';
import { toast } from 'sonner';
import { CityCodeBadges } from '@/components/admin/CityCodeBadges';
import { cityCodesFromRow, cityCodesText } from '@/lib/cityCodes';

interface CityOption {
  id: string;
  name: string;
  country_id: string;
  country_name: string;
  country_code: string | null;
  region_code: string | null;
  region_name?: string | null;
}

/** `exact`: the typed name is this city's name or one of its aliases. */
interface CityMatch extends CityOption {
  exact: boolean;
}

/**
 * City autocomplete field for the CMS.
 * Lists cities of the current country_id (read from allValues); typing searches
 * every canonical city through search_canonical_cities.
 * Auto-sets city_id FK via setFields when a city is selected.
 * When a city is selected, also prefills country + country_id.
 * Offers to create a city only once that search has answered and found none of
 * this name, via the resolve-or-create-city edge function.
 */
export function CityAutocompleteField({
  field,
  value,
  onChange,
  error,
  disabled,
  setFields,
  allValues,
}: FieldProps) {
  const [cities, setCities] = useState<CityOption[]>([]);
  const [linkedCity, setLinkedCity] = useState<CityOption | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [placeMatches, setPlaceMatches] = useState<{
    query: string;
    countryId: string;
    rows: CityMatch[];
    failed: boolean;
  } | null>(null);
  const debouncedSearch = useDebounce(search.trim(), 250);
  const { resolveAddress } = useAddressResolver();

  const countryIdField = field.relatedFields?.country_id;
  const currentCountryId =
    countryIdField && allValues ? String(allValues[countryIdField] ?? '') : '';

  const cityIdField = field.relatedFields?.city_id;
  const currentCityId = cityIdField && allValues ? String(allValues[cityIdField] ?? '') : '';

  useEffect(() => {
    const fetchCities = async () => {
      setLoading(true);
      try {
        // A merged-away city keeps its row as a redirect target, but it must
        // never be assignable — picking it would attach content to a tombstone.
        const filters: Array<{ col: string; val: unknown; op?: 'eq' | 'is' }> = [
          { col: 'duplicate_of_id', val: null, op: 'is' },
        ];
        if (currentCountryId) filters.push({ col: 'country_id', val: currentCountryId });
        const data = await listFromWhere<Record<string, unknown>>(
          'cities',
          'id, name, name_en, country_id, region_code, countries!inner(name, code)',
          filters,
          { order: { col: 'name', ascending: true } },
        );

        setCities(
          data.map((c) => ({
            id: c.id as string,
            name: (c.name_en || c.name) as string,
            country_id: c.country_id as string,
            country_name: (c.countries as { name: string })?.name ?? '',
            country_code: cityCodesFromRow(c).countryCode ?? null,
            region_code: cityCodesFromRow(c).regionCode ?? null,
          })),
        );
      } catch (err) {
        console.error('Error fetching cities:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchCities();
  }, [currentCountryId]);

  useEffect(() => {
    if (!open || debouncedSearch.length < 2) return;
    let cancelled = false;
    void untypedRpc<CityMatch[]>('search_canonical_cities', {
      p_query: debouncedSearch,
      ...(currentCountryId ? { p_country_id: currentCountryId } : {}),
    }).then(
      ({ data, error: failure }) => {
        if (cancelled) return;
        setPlaceMatches({
          query: debouncedSearch,
          countryId: currentCountryId,
          rows: data ?? [],
          failed: !!failure,
        });
      },
      () => {
        if (cancelled) return;
        setPlaceMatches({
          query: debouncedSearch,
          countryId: currentCountryId,
          rows: [],
          failed: true,
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, debouncedSearch, currentCountryId]);

  const answer =
    placeMatches?.query === search.trim() && placeMatches.countryId === currentCountryId
      ? placeMatches
      : null;
  const matches = answer?.rows ?? [];
  const options = [
    ...matches,
    ...cities.filter((city) => !matches.some((match) => match.id === city.id)),
  ];

  // The country option list is capped by the API. Resolve an existing FK
  // independently so a linked city beyond that first page still has a label.
  useEffect(() => {
    let cancelled = false;
    if (!currentCityId) return;
    const filters: Array<{ col: string; val: unknown; op?: 'eq' | 'is' }> = [
      { col: 'id', val: currentCityId },
      { col: 'duplicate_of_id', val: null, op: 'is' },
    ];
    if (currentCountryId) filters.push({ col: 'country_id', val: currentCountryId });
    void listFromWhere<Record<string, unknown>>(
      'cities',
      'id, name, name_en, country_id, region_code, countries!inner(name, code)',
      filters,
      { limit: 1 },
    )
      .then((rows) => {
        const row = rows.find((candidate) => candidate.id === currentCityId);
        if (cancelled) return;
        if (!row) {
          setLinkedCity(null);
          return;
        }
        setLinkedCity({
          id: row.id as string,
          name: (row.name_en || row.name) as string,
          country_id: row.country_id as string,
          country_name: (row.countries as { name: string })?.name ?? '',
          country_code: cityCodesFromRow(row).countryCode ?? null,
          region_code: cityCodesFromRow(row).regionCode ?? null,
        });
      })
      .catch((err) => {
        if (!cancelled) console.error('Error resolving linked city:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [currentCityId, currentCountryId]);

  // The linked id wins over the name: since 99991791233840 two cities in one
  // country can share a name (Portland US-ME / US-OR), so a name match may be
  // the twin. The id is trusted only while it still agrees with the name —
  // a failed create leaves the typed name with the old id.
  const cityById = currentCityId
    ? (cities.find((c) => c.id === currentCityId) ??
      (linkedCity?.id === currentCityId &&
      (!currentCountryId || linkedCity.country_id === currentCountryId)
        ? linkedCity
        : undefined))
    : undefined;
  const selectedCity =
    (cityById && (!value || cityById.name === value) ? cityById : null) ||
    cities.find((c) => c.name === value) ||
    null;
  const currentValueLabel = String(value ?? '') || selectedCity?.name || '';

  const selectExisting = useCallback(
    (city: CityOption) => {
      onChange(city.name);
      if (!setFields || !field.relatedFields) return;
      const map = field.relatedFields;
      const updates: Record<string, unknown> = {};
      if (map.city_id) updates[map.city_id] = city.id;
      if (map.country_id && city.country_id) updates[map.country_id] = city.country_id;
      if (map.country && city.country_name) updates[map.country] = city.country_name;
      setFields(updates);
    },
    [onChange, setFields, field.relatedFields],
  );

  const createNew = useCallback(
    async (cityName: string) => {
      const trimmed = cityName.trim();
      if (!trimmed) return;
      setCreating(true);
      try {
        const countryName =
          field.relatedFields?.country && allValues
            ? String(allValues[field.relatedFields.country] ?? '')
            : '';
        const result = await resolveAddress(trimmed, countryName || 'Unknown');
        if (result?.city_id) {
          onChange(result.city_name || trimmed);
          if (setFields && field.relatedFields) {
            const map = field.relatedFields;
            const updates: Record<string, unknown> = {};
            if (map.city_id) updates[map.city_id] = result.city_id;
            if (map.country_id && result.country_id) updates[map.country_id] = result.country_id;
            if (map.country && result.country_name) updates[map.country] = result.country_name;
            setFields(updates);
          }
          toast.success(
            result.created
              ? `City created: ${result.city_name || trimmed}`
              : `Existing city linked: ${result.city_name || trimmed}`,
          );
        } else {
          onChange(trimmed);
          toast.error('Could not create city');
        }
      } catch (err) {
        console.error('City creation failed:', err);
        onChange(trimmed);
      } finally {
        setCreating(false);
      }
    },
    [onChange, setFields, field.relatedFields, allValues, resolveAddress],
  );

  // A pending or failed search says nothing about whether the city exists, so
  // neither may lead to "Create".
  const showCreate =
    !!answer &&
    !answer.failed &&
    !matches.some((match) => match.exact) &&
    !cities.some((city) => city.name.toLowerCase() === search.trim().toLowerCase());
  const searchNote =
    search.trim().length < 2 || showCreate
      ? null
      : !answer
        ? 'Searching cities…'
        : answer.failed
          ? 'The city search failed. Change the text to try again.'
          : null;

  return (
    <FieldWrapper field={field} error={error}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={field.name}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-required={field.required}
            aria-invalid={!!error}
            aria-describedby={
              error ? `${field.name}-error` : field.helpText ? `${field.name}-help` : undefined
            }
            disabled={disabled || creating}
            className={cn(
              'w-full justify-between font-normal',
              !currentValueLabel && 'text-muted-foreground',
              error && 'border border-destructive',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">
                {currentValueLabel || field.placeholder || 'Search or create a city...'}
              </span>
              {selectedCity && selectedCity.name === currentValueLabel && (
                <CityCodeBadges
                  countryCode={selectedCity.country_code}
                  regionCode={selectedCity.region_code}
                />
              )}
            </span>
            {loading || creating ? (
              <TrackLoader size={16} label="Loading" className="ml-2 shrink-0 opacity-50" />
            ) : (
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command shouldFilter>
            <CommandInput
              placeholder="Search or create a city..."
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              <CommandEmpty>{searchNote ?? 'No cities found.'}</CommandEmpty>
              <CommandGroup>
                {options.map((city) => (
                  <CommandItem
                    key={city.id}
                    keywords={matches.some((match) => match.id === city.id) ? [search] : undefined}
                    // Codes make "US-ME" searchable; the id keeps same-name
                    // twins from sharing one cmdk value.
                    value={[
                      city.name,
                      city.region_name,
                      city.country_name,
                      cityCodesText({
                        countryCode: city.country_code,
                        regionCode: city.region_code,
                      }),
                      city.id,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onSelect={() => {
                      selectExisting(city);
                      setOpen(false);
                      setSearch('');
                    }}
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4',
                        selectedCity?.id === city.id ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    <span>
                      {city.name}
                      {city.country_name && (
                        <span
                          style={{ fontSize: '0.85em' }}
                          className="text-muted-foreground ml-1.5"
                        >
                          {[city.region_name, city.country_name].filter(Boolean).join(', ')}
                        </span>
                      )}
                    </span>
                    <CityCodeBadges
                      className="ml-auto pl-2"
                      countryCode={city.country_code}
                      regionCode={city.region_code}
                    />
                  </CommandItem>
                ))}
                {showCreate && (
                  <CommandItem
                    key="__create__"
                    value={`__create__${search}`}
                    onSelect={async () => {
                      await createNew(search);
                      setOpen(false);
                      setSearch('');
                    }}
                  >
                    <span>
                      Create: <strong>{search}</strong>
                    </span>
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </FieldWrapper>
  );
}
