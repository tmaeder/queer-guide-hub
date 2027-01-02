import type { TFunction } from 'i18next';

/** World Bank income groups, as the data spells them, mapped to their labels. */
const INCOME_KEYS: Record<string, string> = {
  High: 'countryData.income.high',
  'Upper middle': 'countryData.income.upperMiddle',
  'Lower middle': 'countryData.income.lowerMiddle',
  Low: 'countryData.income.low',
};

/** "High income" in the reader's language. An unknown level is shown as stored. */
export function incomeLevelLabel(t: TFunction, level?: string | null): string | null {
  if (!level) return null;
  const key = Object.keys(INCOME_KEYS).find((k) => level.startsWith(k));
  return key ? t(INCOME_KEYS[key], level) : level;
}
