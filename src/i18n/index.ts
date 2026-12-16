import i18n, { type BackendModule, type LanguageDetectorModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { SUPPORTED_LOCALES, DEFAULT_LOCALE, isSupportedLocale } from './languages';
import { isRtlLocale } from '@/lib/locale';
// English bundles inline so the most common visitor never blocks on a
// locale fetch. All other locales lazy-load from /locales/<lang>.json
// (served from public/, copied at build time, cached by CF Pages).
import en from './locales/en.json';

const resources = {
  en: { translation: en },
};

const STORAGE_KEY = 'i18nextLng';

// Order: URL path segment, saved choice, browser, <html lang>. i18next picks
// the first supported entry (load: 'languageOnly' maps 'fr-FR' to 'fr').
export const languageDetector: LanguageDetectorModule = {
  type: 'languageDetector',
  detect() {
    const segment = window.location.pathname.split('/')[1];
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* storage blocked */
    }
    const candidates = [
      segment && isSupportedLocale(segment) ? segment : undefined,
      saved,
      ...(navigator.languages ?? []),
      navigator.language,
      document.documentElement.lang,
    ];
    return candidates.filter((c): c is string => !!c);
  },
  cacheUserLanguage(lng) {
    if (lng === 'cimode') return;
    try {
      localStorage.setItem(STORAGE_KEY, lng);
    } catch {
      /* storage blocked */
    }
  },
};

// `sync-translations.ts --fill` writes "[ES] English text" for a key nobody
// translated. Shipped as-is, the reader sees the language tag (883 strings per
// locale on prod, 2026-11-29). Dropping the value lets i18next fall back to the
// English bundle, which is what an untranslated string should look like.
const PLACEHOLDER_RE = /^\[[A-Z]{2}\]\s/;

export function dropPlaceholders<T>(node: T): T {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string' && PLACEHOLDER_RE.test(value)) continue;
    out[key] = dropPlaceholders(value);
  }
  return out as T;
}

// CF Pages serves /locales/*.json from /public at long-cache TTLs.
// The second callback arg tells i18next whether a retry is worthwhile.
export const localeBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(lng, _ns, callback) {
    if (!isSupportedLocale(lng)) {
      callback(new Error('Unsupported locale'), false);
      return;
    }
    void fetch(`/locales/${lng}.json`).then(
      (res) => {
        if (!res.ok) {
          callback(
            new Error(`locale ${lng}: HTTP ${res.status}`),
            res.status === 0 || res.status >= 500,
          );
          return;
        }
        return res.json().then(
          (data) => callback(null, dropPlaceholders(data)),
          (error) => callback(error, false),
        );
      },
      (error) => callback(error, true),
    );
  },
};

i18n
  .use(localeBackend)
  .use(languageDetector)
  .use(initReactI18next)
  .init({
    // English is bundled inline; other locales come from the http backend.
    resources,
    // Tell i18next that `resources` is only a partial bundle (just en) —
    // missing languages should still go through the backend. Without this,
    // i18next assumes resources covers everything and never calls backend.
    partialBundledLanguages: true,
    supportedLngs: [...SUPPORTED_LOCALES],
    fallbackLng: DEFAULT_LOCALE,
    load: 'languageOnly', // 'fr-FR' → load 'fr'
    debug: process.env.NODE_ENV === 'development',

    // English bundles inline so the common case still inits synchronously
    // and avoids the t()-returns-key flash. Non-English locales arrive
    // via the backend; bootstrap briefly waits before using English fallback.
    initImmediate: false,

    interpolation: {
      escapeValue: false,
    },

    react: {
      useSuspense: false,
    },
  });

// WCAG 3.1.1 / 3.1.2 — keep <html lang> + dir in sync with the active locale
// so screen readers pronounce content correctly and Arabic switches to RTL.
// `isRtlLocale` is shared with every component that mirrors its own layout,
// so a self-mirroring surface can never disagree with the attribute here.
function syncHtmlLangDir(lang: string) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root.getAttribute('lang') !== lang) root.setAttribute('lang', lang);
  const dir = isRtlLocale(lang) ? 'rtl' : 'ltr';
  if (root.getAttribute('dir') !== dir) root.setAttribute('dir', dir);
}
syncHtmlLangDir(i18n.language || DEFAULT_LOCALE);
i18n.on('languageChanged', syncHtmlLangDir);

/** A stalled locale request must not keep the entire application blank. */
export async function loadInitialLocale(lang: string, timeoutMs = 1500): Promise<void> {
  if (lang === DEFAULT_LOCALE) return;
  let expired = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const ready = (async () => {
    await i18n.loadLanguages(lang);
    // A late preload must not overwrite a language selected after first render.
    if (!expired && i18n.language?.split('-')[0] !== lang) await i18n.changeLanguage(lang);
  })().catch(() => {});
  try {
    await Promise.race([
      ready,
      new Promise<void>((resolve) => {
        deadline = setTimeout(() => {
          expired = true;
          resolve();
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(deadline);
  }
}

export default i18n;
