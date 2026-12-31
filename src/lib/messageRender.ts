// Zero-dependency playful message rendering helpers.

// Matches emoji, ZWJ, variation selectors, and skin-tone modifiers.
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|‍|️|[\u{1F3FB}-\u{1F3FF}]|\s)+$/u;
const GRAPHEME = /\p{Extended_Pictographic}/gu;

/**
 * "Jumbo" emoji: a text message that is only emoji (≤ 3) renders large and
 * chrome-less, like iMessage. Returns the tier (0 = normal) for sizing.
 */
export function jumboTier(content: string): 0 | 1 | 2 {
  const text = content.trim();
  if (!text || text.length > 40 || !EMOJI_ONLY.test(text)) return 0;
  const count = (text.match(GRAPHEME) ?? []).length;
  if (count === 0 || count > 3) return 0;
  return count === 1 ? 2 : 1;
}
