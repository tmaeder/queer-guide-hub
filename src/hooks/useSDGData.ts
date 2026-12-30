import { useMemo } from 'react';

export interface SDGGoalData {
  series: string;
  value: number | null;
  year: number | null;
  unit: string;
  description: string;
}

export interface SDGData {
  goals: Record<string, SDGGoalData>;
  hasData: boolean;
  lastSyncedAt: string | null;
}

/**
 * Extracts UN SDG data from a country object (already loaded by useOptimizedCountry).
 * No extra API call needed — this just parses the existing sdg_data JSONB field.
 */
export function useSDGData(country: Record<string, unknown> | null): SDGData {
  return useMemo(() => {
    if (!country) {
      return { goals: {}, hasData: false, lastSyncedAt: null };
    }

    const raw = country.sdg_data;
    const goals: Record<string, SDGGoalData> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [key, entry] of Object.entries(raw)) {
        if (!entry || typeof entry !== 'object') continue;
        const value = entry as Record<string, unknown>;
        if (typeof value.series !== 'string') continue;
        goals[key] = {
          series: value.series,
          value: typeof value.value === 'number' ? value.value : null,
          year: typeof value.year === 'number' ? value.year : null,
          unit: typeof value.unit === 'string' ? value.unit : '',
          description: typeof value.description === 'string' ? value.description : '',
        };
      }
    }

    const hasData = !!(
      country.sdg_last_synced_at && Object.values(goals).some((g: SDGGoalData) => g?.value != null)
    );

    return {
      goals,
      hasData,
      lastSyncedAt:
        typeof country.sdg_last_synced_at === 'string' ? country.sdg_last_synced_at : null,
    };
  }, [country]);
}
