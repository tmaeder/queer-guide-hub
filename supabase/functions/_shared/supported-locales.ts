/** Shared product locale contract. English is the canonical source language. */
export const SHIPPED_LOCALES = [
  'en', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'zh', 'ja', 'ko', 'ar',
] as const

export type ShippedLocale = (typeof SHIPPED_LOCALES)[number]
export const TRANSLATION_TARGET_LOCALES = SHIPPED_LOCALES.filter(locale => locale !== 'en')
