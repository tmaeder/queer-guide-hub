import { useSyncExternalStore } from 'react';
import { isSupportedLocale } from './languages';
import type { SupportedLocale } from './languages';

/**
 * The language a reader chose on purpose: in the language switcher, or saved on
 * their account (`profiles.preferences.locale`). Distinct from i18next's own
 * `i18nextLng`, which records every language change, including the ones
 * LocaleRouter makes when it follows the URL.
 *
 * LocaleRouter sends an address without a locale prefix to this language, so a
 * choice made once sticks across visits and, through the account, across devices.
 */
const STORAGE_KEY = 'qg-locale-choice';

const listeners = new Set<() => void>();

export function getLocaleChoice(): SupportedLocale | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value && isSupportedLocale(value) ? value : null;
  } catch {
    return null;
  }
}

export function setLocaleChoice(locale: SupportedLocale): void {
  if (getLocaleChoice() === locale) return;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    return; // storage blocked: nothing to remember, the URL alone decides
  }
  listeners.forEach((listener) => listener());
}

export function subscribeLocaleChoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocaleChoice(): SupportedLocale | null {
  return useSyncExternalStore(subscribeLocaleChoice, getLocaleChoice, () => null);
}
