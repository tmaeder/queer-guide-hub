/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import i18n, { languageDetector, localeBackend, loadInitialLocale } from '@/i18n';

const detect = () => languageDetector.detect!() as string[];
const initialLanguage = i18n.language;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  i18n.language = initialLanguage;
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  document.documentElement.lang = '';
});

describe('initial locale readiness', () => {
  it('does not delay bundled English', async () => {
    vi.useFakeTimers();
    const load = vi.spyOn(i18n, 'loadLanguages');
    const change = vi.spyOn(i18n, 'changeLanguage');
    await loadInitialLocale('en');
    expect(load).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for a fast translation and clears the deadline', async () => {
    vi.useFakeTimers();
    i18n.language = 'en';
    const load = vi.spyOn(i18n, 'loadLanguages').mockResolvedValue(i18n.t);
    const change = vi.spyOn(i18n, 'changeLanguage').mockResolvedValue(i18n.t);
    await loadInitialLocale('fr');
    expect(load).toHaveBeenCalledWith('fr');
    expect(change).toHaveBeenCalledWith('fr');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not change an already active locale', async () => {
    vi.useFakeTimers();
    i18n.language = 'de-DE';
    vi.spyOn(i18n, 'loadLanguages').mockResolvedValue(i18n.t);
    const change = vi.spyOn(i18n, 'changeLanguage');
    await loadInitialLocale('de');
    expect(change).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases startup after 1500 ms when loading never settles', async () => {
    vi.useFakeTimers();
    vi.spyOn(i18n, 'loadLanguages').mockReturnValue(new Promise<never>(() => {}));
    const change = vi.spyOn(i18n, 'changeLanguage');
    const finished = vi.fn();
    const ready = loadInitialLocale('de').then(finished);
    await vi.advanceTimersByTimeAsync(1499);
    expect(finished).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await ready;
    expect(finished).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also bounds a stalled language change', async () => {
    vi.useFakeTimers();
    i18n.language = 'en';
    vi.spyOn(i18n, 'loadLanguages').mockResolvedValue(i18n.t);
    vi.spyOn(i18n, 'changeLanguage').mockReturnValue(new Promise<never>(() => {}));
    const ready = loadInitialLocale('fr');
    await vi.advanceTimersByTimeAsync(1500);
    await expect(ready).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a newer language choice when a preload finishes late', async () => {
    vi.useFakeTimers();
    i18n.language = 'en';
    let finishLoad!: (value: typeof i18n.t) => void;
    vi.spyOn(i18n, 'loadLanguages').mockReturnValue(
      new Promise<typeof i18n.t>((resolve) => {
        finishLoad = resolve;
      }),
    );
    const change = vi.spyOn(i18n, 'changeLanguage');
    const ready = loadInitialLocale('de');
    await vi.advanceTimersByTimeAsync(1500);
    await ready;
    i18n.language = 'es';
    finishLoad(i18n.t);
    await vi.advanceTimersByTimeAsync(0);
    expect(change).not.toHaveBeenCalled();
    expect(i18n.language).toBe('es');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses fallback after a failed preload without leaving a timer', async () => {
    vi.useFakeTimers();
    vi.spyOn(i18n, 'loadLanguages').mockRejectedValue(new Error('offline'));
    const change = vi.spyOn(i18n, 'changeLanguage');
    await expect(loadInitialLocale('fr')).resolves.toBeUndefined();
    expect(change).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('languageDetector', () => {
  it('orders path, saved choice, browser, then <html lang>', () => {
    window.history.replaceState(null, '', '/de/events');
    localStorage.setItem('i18nextLng', 'fr');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-ES', 'en']);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es');
    document.documentElement.lang = 'it';
    expect(detect()).toEqual(['de', 'fr', 'es-ES', 'en', 'es', 'it']);
  });

  it('ignores a path segment that is not a locale', () => {
    window.history.replaceState(null, '', '/events');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([]);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en');
    expect(detect()).toEqual(['en']);
  });

  it('saves the chosen language', () => {
    languageDetector.cacheUserLanguage!('pt');
    expect(localStorage.getItem('i18nextLng')).toBe('pt');
    languageDetector.cacheUserLanguage!('cimode');
    expect(localStorage.getItem('i18nextLng')).toBe('pt');
  });
});

describe('localeBackend', () => {
  const read = (lng: string) =>
    new Promise<[unknown, unknown]>((resolve) =>
      localeBackend.read(lng, 'translation', (err, data) => resolve([err, data])),
    );

  it('fetches /locales/<lng>.json', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"hi":"salut"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await read('fr')).toEqual([null, { hi: 'salut' }]);
    expect(fetchMock).toHaveBeenCalledWith('/locales/fr.json');
  });

  it('drops "[XX] English" placeholders so the English fallback renders', async () => {
    const body = '{"a":"[JA] Reset filters","b":"リセット","n":{"c":"[JA] Tags","d":"タグ"}}';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    expect(await read('ja')).toEqual([null, { b: 'リセット', n: { d: 'タグ' } }]);
  });

  it('does not request unsupported locales', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await read('../outside'))[1]).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not retry malformed locale JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>')));
    expect((await read('fr'))[1]).toBe(false);
  });

  it('asks for a retry on 5xx and network errors, not on 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
    expect((await read('fr'))[1]).toBe(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    expect((await read('fr'))[1]).toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect((await read('fr'))[1]).toBe(true);
  });
});
