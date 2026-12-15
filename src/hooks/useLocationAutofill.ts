import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { coordinatesFromLocation } from '@/components/admin/triage/governanceFieldControlUtils';

export interface LocationMatch {
  id: string;
  place_name: string;
  center: [number, number];
  properties?: Record<string, unknown>;
  context?: Array<{ id: string; text: string }>;
}
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const empty = (value: unknown) => value == null || value === '';
const countryKey = (value: Record<string, unknown>) =>
  'countryCode' in value ? 'countryCode' : 'country_code' in value ? 'country_code' : 'country';
const anchor = (value: Record<string, unknown>) => {
  const point = coordinatesFromLocation(value);
  return JSON.stringify([
    value.address ?? '',
    value.city ?? '',
    value[countryKey(value)] ?? '',
    value.postal_code ?? '',
    point.latitude,
    point.longitude,
    empty(value.timezone),
  ]);
};
export function locationMatchFields(
  match: LocationMatch,
  value: Record<string, unknown>,
  reverse = false,
) {
  const props = match.properties ?? {};
  const context = (kind: string) =>
    match.context?.find((item) => item.id.startsWith(`${kind}.`))?.text;
  const keys = coordinatesFromLocation(value);
  const country = countryKey(value);
  const code = text(props.countrycode || props.country_code).toUpperCase();
  const countryName = text(props.country) || context('country');
  return {
    address: match.place_name,
    city: text(props.city) || context('place'),
    [country]: code || countryName,
    postal_code: text(props.postcode) || context('postcode'),
    ...(reverse
      ? {}
      : { [keys.latitudeKey]: match.center[1], [keys.longitudeKey]: match.center[0] }),
  };
}
export function useLocationAutofill(
  value: Record<string, unknown>,
  onChange: (value: Record<string, unknown>) => void,
  countryCode?: string,
) {
  const latest = useRef({ value, onChange, countryCode });
  const previous = useRef<{
    address: string;
    latitude: number | null;
    longitude: number | null;
    context: string;
  } | null>(null);
  const completed = useRef('');
  const [state, setState] = useState<{
    source: string;
    loading: boolean;
    message: string;
    matches: LocationMatch[];
  }>({ source: '', loading: false, message: '', matches: [] });
  useEffect(() => {
    latest.current = { value, onChange, countryCode };
  }, [value, onChange, countryCode]);
  const key = JSON.stringify([anchor(value), countryCode]);
  const apply = useCallback(
    async (match: LocationMatch, replace: boolean, reverse: boolean, valid: () => boolean) => {
      const current = latest.current.value;
      const fields = locationMatchFields(match, current, reverse);
      const point = coordinatesFromLocation(reverse ? current : { ...current, ...fields });
      if (point.latitude !== null && point.longitude !== null) {
        const { default: timezone } = await import('tz-lookup');
        if (!valid()) return;
        try {
          Object.assign(fields, { timezone: timezone(point.latitude, point.longitude) });
        } catch {
          /* Invalid coordinates remain visible for correction. */
        }
      }
      if (!valid()) return;
      const next = { ...latest.current.value };
      for (const [field, result] of Object.entries(fields))
        if (replace || (!empty(result) && empty(next[field]))) next[field] = result ?? '';
      completed.current = anchor(next);
      latest.current.onChange(next);
      setState({
        source: JSON.stringify([anchor(next), latest.current.countryCode]),
        loading: false,
        message: 'Location filled automatically. Check the address and map pin.',
        matches: [],
      });
    },
    [],
  );
  useEffect(() => {
    const current = latest.current.value;
    const point = coordinatesFromLocation(current);
    const address = text(current.address);
    const before = previous.current;
    const context = JSON.stringify([
      current.city,
      current[countryKey(current)],
      current.postal_code,
    ]);
    const contextChanged = !!before && before.context !== context;
    const addressChanged = !!before && before.address !== address;
    const pointChanged =
      !!before && (before.latitude !== point.latitude || before.longitude !== point.longitude);
    previous.current = { address, latitude: point.latitude, longitude: point.longitude, context };
    if (completed.current === anchor(current)) return;
    const validPoint =
      point.latitude !== null &&
      point.longitude !== null &&
      Math.abs(point.latitude) <= 90 &&
      Math.abs(point.longitude) <= 180;
    const missingDetails = ['address', 'city', 'postal_code', countryKey(current)].some((field) =>
      empty(current[field]),
    );
    const reverse =
      validPoint && !addressChanged && !contextChanged && (pointChanged || missingDetails);
    const query = reverse
      ? `${point.longitude},${point.latitude}`
      : [address, text(current.city), text(current[countryKey(current)]), text(current.postal_code)]
          .filter(Boolean)
          .join(', ');
    if (
      !addressChanged &&
      !pointChanged &&
      !contextChanged &&
      !missingDetails &&
      !empty(current.timezone)
    )
      return;
    if (!validPoint && address.length < 4) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled)
        setState({ source: key, loading: true, message: 'Filling location…', matches: [] });
    });
    const timer = window.setTimeout(async () => {
      setState({ source: key, loading: true, message: 'Filling location…', matches: [] });
      try {
        if (validPoint && !addressChanged && !pointChanged && !contextChanged && !missingDetails) {
          const { default: timezone } = await import('tz-lookup');
          if (cancelled) return;
          const next = {
            ...latest.current.value,
            timezone: timezone(point.latitude!, point.longitude!),
          };
          completed.current = anchor(next);
          latest.current.onChange(next);
          setState({
            source: JSON.stringify([anchor(next), latest.current.countryCode]),
            loading: false,
            message: 'Timezone filled from coordinates.',
            matches: [],
          });
          return;
        }
        const { data, error } = await supabase.functions.invoke('mapbox-geocoding', {
          body: { query, isReverseGeocode: reverse },
        });
        if (cancelled) return;
        if (error) throw error;
        const matches = (Array.isArray(data?.features) ? data.features : []) as LocationMatch[];
        const expectedCountry = text(current[countryKey(current)]);
        const expectedCode =
          latest.current.countryCode ||
          (expectedCountry.length === 2 ? expectedCountry.toUpperCase() : '');
        const usable = matches.filter(
          (match) =>
            Array.isArray(match.center) &&
            match.center.length === 2 &&
            match.center.every(Number.isFinite) &&
            Math.abs(match.center[1]) <= 90 &&
            Math.abs(match.center[0]) <= 180 &&
            (reverse ||
              addressChanged ||
              !expectedCountry ||
              (expectedCode
                ? text(
                    match.properties?.countrycode || match.properties?.country_code,
                  ).toUpperCase() === expectedCode
                : text(match.properties?.country).toLocaleLowerCase() ===
                  expectedCountry.toLocaleLowerCase())),
        );
        const normalized = address.toLocaleLowerCase();
        const exact = usable.filter((match) => {
          const street = text(match.properties?.street).toLocaleLowerCase();
          const house = text(match.properties?.housenumber).toLocaleLowerCase();
          return (
            street &&
            house &&
            normalized.includes(street) &&
            normalized
              .replace(street, '')
              .split(/[\s,;]+/)
              .filter(Boolean)[0] === house
          );
        });
        const hasContext = !!expectedCountry || !!text(current.city) || address.includes(',');
        const match = reverse
          ? usable[0]
          : exact.length === 1 && hasContext
            ? exact[0]
            : usable.length === 1 &&
                address.includes(',') &&
                !text(usable[0].properties?.housenumber) &&
                !/\d/.test(address.split(',')[0])
              ? usable[0]
              : null;
        if (match)
          await apply(
            match,
            addressChanged || pointChanged || contextChanged,
            reverse,
            () => !cancelled,
          );
        else {
          setState({
            source: key,
            loading: false,
            message: usable.length
              ? 'Choose the matching address to fill location.'
              : 'No reliable address match. Adjust the address or map pin.',
            matches: usable,
          });
        }
      } catch {
        if (!cancelled)
          setState({
            source: key,
            loading: false,
            message: 'Location lookup unavailable. Existing values kept; edit address to retry.',
            matches: [],
          });
      }
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, apply]);
  return {
    ...state,
    loading: state.loading && state.source === key,
    matches: state.source === key ? state.matches : [],
    message: state.source === key ? state.message : '',
    selectMatch: (match: LocationMatch) => {
      if (
        state.source !==
          JSON.stringify([anchor(latest.current.value), latest.current.countryCode]) ||
        !state.matches.includes(match)
      )
        return;
      const selectedKey = anchor(latest.current.value);
      return apply(match, true, false, () => anchor(latest.current.value) === selectedKey);
    },
  };
}
