import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  deriveCulturalTheme,
  flagPalette,
  isAccessibleCulturalTheme,
} from './themes';
import { PRIDE_FLAGS } from '@/lib/flags';

describe('cultural themes', () => {
  it('keeps every generated flag theme above its contrast floor', () => {
    for (const flag of PRIDE_FLAGS) {
      const theme = deriveCulturalTheme(flagPalette(flag));
      expect(theme, flag.id).not.toBeNull();
      expect(isAccessibleCulturalTheme(theme!), flag.id).toBe(true);
      expect(contrastRatio(theme!.selection, theme!.selectionText), flag.id).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('refuses a palette without canonical six-digit hex colors', () => {
    expect(deriveCulturalTheme(['red', '#fff', 'transparent'])).toBeNull();
  });
});
