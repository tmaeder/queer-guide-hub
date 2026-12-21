import { createElement, type ComponentType } from 'react';
import {
  BookOpen,
  Coffee,
  Crown,
  Disc3,
  Drama,
  Eye,
  Flower2,
  HeartHandshake,
  Link,
  Moon,
  Palette,
  Shuffle,
  Baby,
  Zap,
  type IconProps,
} from '@/components/icons';

/** Vibes a member can pick; stored in `profiles.interests`, read by search ranking. */
export const VIBES = [
  'cruisy',
  'artsy',
  'mixed',
  'leather',
  'family-friendly',
  'sober',
  'kink',
  'drag',
  'intellectual',
  'queer-femme',
  'trans-friendly',
  'alternative',
  'cozy',
  'dance-floor',
] as const;

/** One icon per vibe, shared by onboarding and the settings Vibes editor. */
export const VIBE_ICONS: Record<(typeof VIBES)[number], ComponentType<IconProps>> = {
  cruisy: Eye,
  artsy: Palette,
  mixed: Shuffle,
  leather: Crown,
  'family-friendly': Baby,
  sober: Coffee,
  kink: Link,
  drag: Drama,
  intellectual: BookOpen,
  'queer-femme': Flower2,
  'trans-friendly': HeartHandshake,
  alternative: Zap,
  cozy: Moon,
  'dance-floor': Disc3,
};

/** Chip-sized icon for a vibe; null for a value not in VIBES (old profile data). */
export const vibeIcon = (v: string) => {
  const Icon = VIBE_ICONS[v as (typeof VIBES)[number]];
  return Icon ? createElement(Icon, { className: 'h-3.5 w-3.5', 'aria-hidden': true }) : null;
};

/** Languages a member speaks; stored in `profiles.languages` as ISO 639-1 codes. */
export const SPOKEN_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'pl', label: 'Polski' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'ru', label: 'Русский' },
  { code: 'ar', label: 'العربية' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'zh', label: '中文' },
];

export const vibeLabel = (v: string) => v.replace(/-/g, ' ');
