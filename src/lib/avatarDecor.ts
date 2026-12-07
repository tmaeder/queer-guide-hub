// src/lib/avatarDecor.ts
import type { PrideFlag } from '@/lib/flags';

/** Matches HankySide in useHankySignals; repeated here so this file stays dependency-free. */
export type DecorSide = 'left' | 'right' | 'both';

export interface AvatarDecorData {
  /** Flag ids the viewer may see, in the member's own order. */
  flagIds: string[];
  /** Worn colours the viewer may see, in HANKY_CODE order. */
  hanky: { colorId: string; side: DecorSide }[];
}

export const EMPTY_DECOR: AvatarDecorData = Object.freeze({
  flagIds: Object.freeze([]) as unknown as string[],
  hanky: Object.freeze([]) as unknown as AvatarDecorData['hanky'],
}) as AvatarDecorData;

const CHUNK = 100; // avatar_decor reads at most 100 ids

/**
 * Collects every load() from the same tick into one fetch, so a list of 40
 * avatars costs one request instead of 40.
 * ponytail: tick batching; a list that mounts across several ticks makes several requests.
 */
export function createDecorLoader(
  fetchBatch: (ids: string[]) => Promise<Map<string, AvatarDecorData>>,
) {
  type Waiter = { resolve: (d: AvatarDecorData) => void; reject: (e: unknown) => void };
  let queue = new Map<string, Waiter[]>();
  let scheduled = false;

  const flush = async () => {
    const batch = queue;
    queue = new Map();
    scheduled = false;
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      try {
        const result = await fetchBatch(chunk);
        for (const id of chunk)
          batch.get(id)!.forEach((w) => w.resolve(result.get(id) ?? EMPTY_DECOR));
      } catch (e) {
        for (const id of chunk) batch.get(id)!.forEach((w) => w.reject(e));
      }
    }
  };

  return (userId: string): Promise<AvatarDecorData> =>
    new Promise((resolve, reject) => {
      const waiters = queue.get(userId) ?? [];
      waiters.push({ resolve, reject });
      queue.set(userId, waiters);
      if (!scheduled) {
        scheduled = true;
        setTimeout(flush, 0);
      }
    });
}

export interface RingArc {
  color: string;
  /** Radius in a 100×100 viewBox centred on 50,50. */
  r: number;
  width: number;
  /** Sector in turns, 0 = 12 o'clock, clockwise. */
  start: number;
  end: number;
}

/**
 * One band of width `band` along the avatar's edge. Each flag gets an equal
 * sector; inside it the flag's stripes run outside-in by weight.
 */
export function ringArcs(flags: readonly PrideFlag[], band: number, outer = 50): RingArc[] {
  const arcs: RingArc[] = [];
  flags.forEach((f, k) => {
    const total = f.stripes.reduce((s, x) => s + (x.weight ?? 1), 0);
    let offset = 0;
    for (const stripe of f.stripes) {
      const width = (band * (stripe.weight ?? 1)) / total;
      arcs.push({
        color: stripe.hex,
        r: outer - offset - width / 2,
        width,
        start: k / flags.length,
        end: (k + 1) / flags.length,
      });
      offset += width;
    }
  });
  return arcs;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** SVG path for an arc of radius r between two turn positions (not a full circle). */
export function arcPath(r: number, start: number, end: number): string {
  const pt = (t: number) => [
    round(50 + r * Math.sin(2 * Math.PI * t)),
    round(50 - r * Math.cos(2 * Math.PI * t)),
  ];
  const [x0, y0] = pt(start);
  const [x1, y1] = pt(end);
  const large = end - start > 0.5 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

/** One pocket for several colours: left only, right only, or both. */
export function pinSide(sides: readonly DecorSide[]): DecorSide {
  const s = new Set(sides);
  if (s.has('both') || (s.has('left') && s.has('right'))) return 'both';
  return s.has('right') ? 'right' : 'left';
}

const SIDE_WORD: Record<DecorSide, string> = { left: 'top', right: 'bottom', both: 'either' };

/** Accessible name for the decoration; colour is never the only cue. */
export function decorLabel(
  flagNames: readonly string[],
  hanky: readonly { colorEn: string; meaningEn: string; side: DecorSide }[],
): string {
  const parts: string[] = [];
  if (flagNames.length) parts.push(`Flags: ${flagNames.join(', ')}.`);
  if (hanky.length) {
    const [h, ...rest] = hanky;
    const more = rest.length ? `, and ${rest.length} more` : '';
    parts.push(`Hanky: ${h.colorEn} (${h.meaningEn}), ${SIDE_WORD[h.side]}${more}.`);
  }
  return parts.join(' ');
}
