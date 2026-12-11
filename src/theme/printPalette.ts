// Fixed colours for printed artifacts (the redirect flyer builder).
//
// A printed flyer is standalone HTML: it is opened in its own window and
// printed, so there is no app stylesheet for a CSS variable to resolve against,
// and paper does not follow the admin's light/dark theme. The values are the
// light-mode tokens from src/index.css (--card, --foreground, the four tracks).
// Lives under src/theme/** so the hex-literal lint rule's existing allowlist
// covers it; nothing else may import colours from here for screen UI.
import { C, G, M, Y } from '@/components/transit/iconKit';

export const PRINT = {
  /** --card, the paper the flyer is printed on. */
  paper: '#FAFAF5',
  /** --foreground, text and outlines. */
  ink: '#111111',
  /** Background behind the QR code, for scanner contrast. */
  qrPlate: '#FFFFFF',
  /** Cut marks between the four A6 flyers on an A4 sheet. */
  cutLine: '#BBBBBB',
  track: { pink: M, blue: C, green: G, yellow: Y },
} as const;
