import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';

interface AccessibilitySettings {
  fontSize: 'small' | 'medium' | 'large' | 'extra-large';
  highContrast: boolean;
  reduceMotion: boolean;
  screenReaderOptimized: boolean;
  focusIndicators: boolean;
}

interface AccessibilityContextType {
  settings: AccessibilitySettings;
  updateSetting: <K extends keyof AccessibilitySettings>(
    key: K,
    value: AccessibilitySettings[K],
  ) => void;
  resetToDefaults: () => void;
}

const defaultSettings: AccessibilitySettings = {
  fontSize: 'medium',
  highContrast: false,
  reduceMotion: false,
  screenReaderOptimized: false,
  focusIndicators: false,
};

const AccessibilityContext = createContext<AccessibilityContextType | undefined>(undefined);

const FONT_SIZES = ['small', 'medium', 'large', 'extra-large'] as const;
const BOOLEAN_SETTINGS = [
  'highContrast',
  'reduceMotion',
  'screenReaderOptimized',
  'focusIndicators',
] as const;
const SETTINGS_KEYS = ['fontSize', ...BOOLEAN_SETTINGS] as const;

function isFontSize(value: unknown): value is AccessibilitySettings['fontSize'] {
  return FONT_SIZES.some((size) => size === value);
}

function readSettings(): AccessibilitySettings {
  const settings = { ...defaultSettings };
  try {
    const stored = localStorage.getItem('accessibility-settings');
    const parsed: unknown = stored ? JSON.parse(stored) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const saved = parsed as Record<string, unknown>;
      if (isFontSize(saved.fontSize)) settings.fontSize = saved.fontSize;
      for (const key of BOOLEAN_SETTINGS) {
        if (typeof saved[key] === 'boolean') settings[key] = saved[key];
      }
    }
  } catch {
    // Corrupt preferences or blocked storage must not prevent the app mounting.
  }
  return settings;
}

export function AccessibilityProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AccessibilitySettings>(readSettings);

  const updateSetting = useCallback(
    <K extends keyof AccessibilitySettings>(key: K, value: AccessibilitySettings[K]) => {
      setSettings((previous) =>
        previous[key] === value ? previous : { ...previous, [key]: value },
      );
    },
    [],
  );

  const resetToDefaults = useCallback(() => {
    setSettings((previous) =>
      SETTINGS_KEYS.every((key) => previous[key] === defaultSettings[key])
        ? previous
        : { ...defaultSettings },
    );
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('accessibility-settings', JSON.stringify(settings));
    } catch {
      // Settings still apply when persistence is unavailable.
    }

    const root = document.documentElement;
    for (const size of FONT_SIZES) {
      const name = `font-size-${size}`;
      if (size === settings.fontSize) {
        if (!root.classList.contains(name)) root.classList.add(name);
      } else if (root.classList.contains(name)) {
        root.classList.remove(name);
      }
    }
    root.classList.toggle('high-contrast', settings.highContrast);
    root.classList.toggle('reduce-motion', settings.reduceMotion);
    root.classList.toggle('enhanced-focus', settings.focusIndicators);
    root.classList.toggle('screen-reader-optimized', settings.screenReaderOptimized);
  }, [settings]);

  const value = useMemo(
    () => ({ settings, updateSetting, resetToDefaults }),
    [settings, updateSetting, resetToDefaults],
  );
  return <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAccessibility() {
  const context = useContext(AccessibilityContext);
  if (context === undefined) {
    throw new Error('useAccessibility must be used within an AccessibilityProvider');
  }
  return context;
}
