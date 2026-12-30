import { useMemo } from 'react';

export interface WorldBankIndicators {
  population_growth?: number;
  unemployment_rate?: number;
  inflation_rate?: number;
  internet_users_pct?: number;
  electricity_access_pct?: number;
  urban_population_pct?: number;
  health_expenditure_pc?: number;
  education_expenditure_pct?: number;
  co2_emissions_pc?: number;
  trade_pct_gdp?: number;
  gini_index?: number;
  gni_per_capita?: number;
  child_mortality_rate?: number;
}

export interface WorldBankData {
  currency?: string | null;
  // From direct DB columns
  gdp_usd?: number | null;
  gdp_per_capita_usd?: number | null;
  population?: number | null;
  life_expectancy?: number | null;
  literacy_rate?: number | null;
  human_development_index?: number | null;
  // World Bank specific columns
  wb_income_level?: string | null;
  wb_lending_type?: string | null;
  wb_region?: string | null;
  wb_last_synced_at?: string | null;
  // JSONB indicators
  indicators: WorldBankIndicators;
  // Whether any WB data exists
  hasData: boolean;
}

/**
 * Extracts World Bank data from a country object (already loaded by useOptimizedCountry).
 * No extra API call needed — this just parses the existing data.
 */
export function useWorldBankData(country: Record<string, unknown> | null): WorldBankData {
  return useMemo(() => {
    if (!country) {
      return { indicators: {}, hasData: false };
    }

    const raw = country.wb_indicators;
    const indicators: WorldBankIndicators =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? Object.fromEntries(Object.entries(raw).filter(([, value]) => typeof value === 'number'))
        : {};

    const hasData = !!(
      country.wb_last_synced_at ||
      country.gdp_usd ||
      country.gdp_per_capita_usd ||
      country.wb_income_level ||
      Object.keys(indicators).length > 0
    );

    return {
      currency: typeof country.currency === 'string' ? country.currency : null,
      gdp_usd: typeof country.gdp_usd === 'number' ? country.gdp_usd : null,
      gdp_per_capita_usd:
        typeof country.gdp_per_capita_usd === 'number' ? country.gdp_per_capita_usd : null,
      population: typeof country.population === 'number' ? country.population : null,
      life_expectancy: typeof country.life_expectancy === 'number' ? country.life_expectancy : null,
      literacy_rate: typeof country.literacy_rate === 'number' ? country.literacy_rate : null,
      human_development_index:
        typeof country.human_development_index === 'number'
          ? country.human_development_index
          : null,
      wb_income_level: typeof country.wb_income_level === 'string' ? country.wb_income_level : null,
      wb_lending_type: typeof country.wb_lending_type === 'string' ? country.wb_lending_type : null,
      wb_region: typeof country.wb_region === 'string' ? country.wb_region : null,
      wb_last_synced_at:
        typeof country.wb_last_synced_at === 'string' ? country.wb_last_synced_at : null,
      indicators,
      hasData,
    };
  }, [country]);
}
