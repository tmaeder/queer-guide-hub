import i18next from 'i18next';

/**
 * Translate a knowledge-page label at its source (risk visuals, class and
 * group labels, names from the STI RPCs), so every call site gets the reader's
 * language without threading `t` through. English is the fallback, and is what
 * an uninitialised i18n (unit tests) returns.
 */
export const tr = (key: string, english: string): string =>
  i18next.isInitialized ? i18next.t(key, { defaultValue: english }) : english;
