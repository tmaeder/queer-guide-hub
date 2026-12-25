import type { provideRtkDesignSystem } from '@cloudflare/realtimekit-ui';

type DesignTokens = Parameters<typeof provideRtkDesignSystem>[1];

/** Reads an `H S% L%` token from the site stylesheet as #rrggbb (RealtimeKit takes hex only). */
export function tokenHex(style: CSSStyleDeclaration, name: string): string {
  const [h, s, l] = style
    .getPropertyValue(name)
    .trim()
    .split(/\s+/)
    .map((part) => parseFloat(part));
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** Queer Guide's tokens in RealtimeKit's shape, read live so dark mode follows. */
export function siteDesignTokens(): DesignTokens {
  const style = getComputedStyle(document.documentElement);
  const ink = tokenHex(style, '--foreground');
  const border = tokenHex(style, '--border');
  return {
    fontFamily: style.getPropertyValue('--font-sans').trim(),
    spacingBase: 4,
    borderRadius: 'extra-rounded',
    borderWidth: 'thin',
    colors: {
      brand: { 300: ink, 400: ink, 500: ink, 600: ink, 700: ink },
      background: {
        1000: tokenHex(style, '--card'),
        900: tokenHex(style, '--background'),
        800: tokenHex(style, '--muted'),
        700: border,
        600: border,
      },
      text: ink,
      'text-on-brand': tokenHex(style, '--background'),
      'video-bg': tokenHex(style, '--muted'),
      danger: tokenHex(style, '--destructive'),
    },
  };
}
