import { flagById, type PrideFlag } from '@/lib/flags';
import type { CulturalTheme, CulturalContext } from '@/types/cultural';

const PAPER = '#FAFAF5';
const INK = '#111111';

function normalizeHex(value: string): string | null {
  const match = /^#([0-9a-f]{6})$/i.exec(value.trim());
  return match ? `#${match[1].toUpperCase()}` : null;
}

function rgb(hex: string): [number, number, number] {
  const value = normalizeHex(hex) ?? INK;
  return [
    Number.parseInt(value.slice(1, 3), 16),
    Number.parseInt(value.slice(3, 5), 16),
    Number.parseInt(value.slice(5, 7), 16),
  ];
}

function mix(a: string, b: string, amountOfB: number): string {
  const left = rgb(a);
  const right = rgb(b);
  const channel = (index: number) =>
    Math.round(left[index] * (1 - amountOfB) + right[index] * amountOfB)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`.toUpperCase();
}

function luminance(hex: string): number {
  const channels = rgb(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function contrastRatio(a: string, b: string): number {
  const bright = Math.max(luminance(a), luminance(b));
  const dark = Math.min(luminance(a), luminance(b));
  return (bright + 0.05) / (dark + 0.05);
}

/**
 * Builds interface colors around a factual palette without mutating the
 * literal flag/symbol colors. The result is deterministic and keeps text at
 * WCAG AA contrast; editorial review remains required before persistence.
 */
export function deriveCulturalTheme(palette: readonly string[]): CulturalTheme | null {
  const colors = palette.map(normalizeHex).filter((value): value is string => !!value);
  if (colors.length === 0) return null;
  const lead = colors[0];
  const selectionText = contrastRatio(lead, INK) >= 4.5 ? INK : PAPER;
  const selection =
    contrastRatio(lead, selectionText) >= 4.5
      ? lead
      : selectionText === INK
        ? mix(lead, PAPER, 0.32)
        : mix(lead, INK, 0.28);
  const focus = colors.find((color) => contrastRatio(color, PAPER) >= 3) ?? mix(lead, INK, 0.35);

  return {
    surface: mix(lead, PAPER, 0.9),
    surfaceStrong: mix(lead, PAPER, 0.76),
    selection,
    selectionText,
    focus,
    chart: colors,
  };
}

export function isAccessibleCulturalTheme(theme: CulturalTheme): boolean {
  return (
    contrastRatio(theme.selection, theme.selectionText) >= 4.5 &&
    contrastRatio(theme.focus, PAPER) >= 3
  );
}

export function flagPalette(flag: PrideFlag): string[] {
  const palette = flag.stripes.map((stripe) => stripe.hex);
  if (!flag.overlay) return palette;
  if (flag.overlay.kind === 'chevron') return [...flag.overlay.colors, ...palette];
  if (flag.overlay.kind === 'circle') return [flag.overlay.ringHex, ...palette];
  return [flag.overlay.hex, ...palette];
}

export function culturalThemeFromContext(context: CulturalContext) {
  const lead = context.find((item) => item.themeEligible) ?? context[0];
  if (!lead) return null;
  if (lead.variant?.theme) return lead.variant.theme;
  if (lead.variant?.palette.length) return deriveCulturalTheme(lead.variant.palette);
  if (lead.artifactKind === 'flag') {
    const registryId = String(lead.variant?.renderSpec.registryId ?? lead.slug);
    const flag = flagById(registryId);
    if (flag) return deriveCulturalTheme(flagPalette(flag));
  }
  return null;
}
