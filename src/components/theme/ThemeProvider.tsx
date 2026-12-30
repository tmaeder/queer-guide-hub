import * as React from 'react';
import { createMediaQueryStore } from '@/lib/mediaQueryStore';

type Theme = 'dark' | 'light' | 'system';

type ThemeProviderProps = {
  children: React.ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
};

type ThemeProviderState = {
  theme: Theme;
  /** `theme` with "system" resolved to the actual light/dark mode. */
  resolvedTheme: 'light' | 'dark';
  setTheme: (theme: Theme) => void;
};

const initialState: ThemeProviderState = {
  theme: 'system',
  resolvedTheme: 'light',
  setTheme: () => null,
};

const ThemeProviderContext = React.createContext<ThemeProviderState>(initialState);

const systemTheme = createMediaQueryStore('(prefers-color-scheme: dark)');
const subscribeExplicitTheme = () => () => {};

function readTheme(storageKey: string, fallback: Theme): Theme {
  try {
    const stored = typeof window === 'undefined' ? null : window.localStorage.getItem(storageKey);
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function ThemeProvider({
  children,
  defaultTheme = 'system',
  storageKey = 'ui-theme',
  ...props
}: ThemeProviderProps) {
  const [theme, setThemeState] = React.useState<Theme>(() => readTheme(storageKey, defaultTheme));

  // An explicit choice is independent of OS preferences. Subscribe only while
  // following the system, reading its current value again when returning to it.
  const followsSystem = theme === 'system';
  const systemDark = React.useSyncExternalStore(
    followsSystem ? systemTheme.subscribe : subscribeExplicitTheme,
    followsSystem ? systemTheme.getSnapshot : systemTheme.getServerSnapshot,
    systemTheme.getServerSnapshot,
  );
  const resolvedMode = followsSystem ? (systemDark ? 'dark' : 'light') : theme;

  const setTheme = React.useCallback(
    (newTheme: Theme) => {
      setThemeState(newTheme);
      try {
        if (typeof window !== 'undefined') window.localStorage.setItem(storageKey, newTheme);
      } catch {
        // The current session still works when storage is blocked or full.
      }
    },
    [storageKey],
  );

  // Keep HTML class and theme-color meta tag in sync
  React.useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedMode);

    // Update theme-color meta tags for browser chrome
    const themeColor = resolvedMode === 'dark' ? '#0E1014' : '#F5F5F5';
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
      meta.content = themeColor;
    });
  }, [resolvedMode]);

  const value = React.useMemo(
    () => ({
      theme,
      resolvedTheme: resolvedMode,
      setTheme,
    }),
    [theme, resolvedMode, setTheme],
  );

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => {
  const context = React.useContext(ThemeProviderContext);

  if (context === undefined) throw new Error('useTheme must be used within a ThemeProvider');

  return context;
};
