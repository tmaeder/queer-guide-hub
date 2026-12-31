import type { DOMKeyframesDefinition, Easing, Transition } from 'motion/react';

// Chat stickers move part by part: each sticker is a paper layer, a still base
// and moving parts (public/stickers/<pack>/<id>/p<n>.webp, listed in
// stickerParts.json). Every part names one move here. Translations are in %
// of the sticker so they scale with its size.

export interface StickerMove {
  k: DOMKeyframesDefinition;
  t: Transition;
  /** Style at rest, for parts that only appear while moving. */
  rest?: { opacity: number };
}

// Durations are stretched a little so every move eases through its turns instead of snapping.
const t = (duration: number, ease: Easing = 'easeInOut'): Transition => ({
  duration: duration * 1.3,
  ease,
});
const mv = (
  k: DOMKeyframesDefinition,
  tr: Transition,
  rest?: StickerMove['rest'],
): StickerMove => ({ k, t: tr, rest });

export const PART_MOVES: Record<string, StickerMove> = {
  spin: mv({ rotate: [0, 360] }, t(1.6)),
  swing: mv({ rotate: [0, 22, -16, 10, -5, 0] }, t(1.3)),
  'swing-r': mv({ rotate: [0, -22, 16, -10, 5, 0] }, t(1.3)),
  unlock: mv({ y: ['0%', '-9%', '-9%', '0%'] }, t(1)),
  turn: mv({ rotate: [0, -50, -50, 0] }, t(1.1)),
  twinkle: mv({ scale: [1, 0.2, 1.5, 1], rotate: [0, 0, 90, 90] }, t(0.8, 'easeOut')),
  glint: mv({ scale: [1, 1.6, 1], opacity: [1, 0.4, 1] }, t(0.5, 'easeOut')),
  sway: mv({ rotate: [0, 12, -9, 5, -2, 0] }, t(1.1)),
  swat: mv({ rotate: [0, -20, 7, 0] }, t(0.5, 'easeOut')),
  impact: mv({ opacity: [0, 1, 0], scale: [0.6, 1.25, 1] }, t(0.45, 'easeOut'), { opacity: 0 }),
  gleam: mv({ opacity: [0, 1, 0] }, t(0.9), { opacity: 0 }),
  wag: mv({ rotate: [0, 18, -14, 9, -4, 0] }, t(0.9)),
  flick: mv({ rotate: [0, -22, 4, -12, 0] }, t(0.6, 'easeOut')),
  'flick-r': mv({ rotate: [0, 22, -4, 12, 0] }, t(0.6, 'easeOut')),
  sniff: mv({ scale: [1, 1.3, 1, 1.25, 1] }, t(0.6)),
  blink: mv({ opacity: [1, 0.12, 1] }, t(0.7)),
  shift: mv({ x: ['0%', '1.6%', '-1.2%', '0%'], y: ['0%', '1.6%', '-1.2%', '0%'] }, t(0.8)),
  hop: mv({ y: ['0%', '-10%', '0%', '-5%', '0%'] }, t(0.75, 'easeOut')),
  bob: mv({ y: ['0%', '-6%', '0%'], rotate: [0, -9, 6, 0] }, t(0.8, 'easeOut')),
  beat: mv({ scale: [1, 1.2, 1, 1.12, 1] }, t(0.8)),
  pulse: mv({ scale: [1, 1.12, 1, 1.06, 1] }, t(0.7)),
  breathe: mv({ scale: [1, 1.1, 1, 1.1, 1] }, t(1.6)),
  wave: mv({ skewY: [0, 4, -4, 3, -2, 0], scaleX: [1, 0.97, 1, 0.98, 1, 1] }, t(1.2)),
  'wave-hand': mv({ rotate: [0, -14, 10, -8, 6, 0] }, t(1.1)),
  flutter: mv({ skewY: [0, 8, -6, 4, 0], rotate: [0, -6, 4, 0] }, t(0.9)),
  'flutter-r': mv({ skewY: [0, -8, 6, -4, 0], rotate: [0, 6, -4, 0] }, t(0.9)),
  wiggle: mv({ rotate: [0, -12, 10, -6, 3, 0] }, t(0.7)),
  'wiggle-r': mv({ rotate: [0, 12, -10, 6, -3, 0] }, t(0.7)),
  tilt: mv({ rotate: [0, -7, 5, -3, 0] }, t(1)),
  throb: mv({ scale: [1, 1.07, 1, 1.04, 1] }, t(0.9)),
  nod: mv({ rotate: [0, 6, 0, 4, 0] }, t(0.8)),
  slosh: mv({ rotate: [0, 6, -5, 3, 0] }, t(0.9)),
  tip: mv({ rotate: [0, -14, -14, 0], y: ['0%', '-5%', '-5%', '0%'] }, t(0.8)),
  crack: mv({ rotate: [0, -20, 12, -3, 0] }, t(0.6)),
  snip: mv({ rotate: [0, -15, 0, -15, 0] }, t(0.6)),
  tick: mv({ rotate: [0, 30, 30, 60, 60, 0] }, t(1.4)),
  shake: mv({ x: ['0%', '-3%', '3%', '-2%', '2%', '0%'] }, t(0.6)),
  poke: mv({ x: ['0%', '4%', '0%'], y: ['0%', '-4%', '0%'] }, t(0.5, 'easeOut')),
  'poke-r': mv({ x: ['0%', '4%', '0%'], y: ['0%', '-4%', '0%'] }, t(0.5, 'easeOut')),
  'poke-l': mv({ x: ['0%', '-4%', '0%'], y: ['0%', '-4%', '0%'] }, t(0.5, 'easeOut')),
  bounce: mv({ y: ['0%', '-8%', '0%', '-3%', '0%'] }, t(0.7, 'easeOut')),
  'bounce-ball': mv({ y: ['0%', '-8%', '0%', '-3%', '0%'], scaleY: [1, 1, 0.85, 1, 1] }, t(0.7)),
  float: mv({ y: ['0%', '-6%', '0%', '-3%', '0%'], rotate: [0, -5, 4, 0] }, t(1.6)),
  rise: mv({ y: ['0%', '-10%', '-10%', '0%'] }, t(0.9)),
  sink: mv({ y: ['0%', '8%', '8%', '0%'] }, t(0.9)),
  lift: mv({ y: ['0%', '-8%', '0%'], rotate: [0, -8, 0] }, t(0.7)),
  drop: mv({ y: ['-10%', '0%', '-3%', '0%'] }, t(0.6, 'easeOut')),
  fall: mv(
    { y: ['0%', '14%', '14%', '0%'], opacity: [1, 0, 0, 1] },
    { ...t(1.1), times: [0, 0.6, 0.61, 1] },
  ),
  drip: mv({ y: ['0%', '5%', '0%'], scaleY: [1, 1.15, 1] }, t(0.9)),
  steam: mv({ y: ['0%', '-10%', '0%'], opacity: [1, 0, 1] }, t(1.4)),
  stomp: mv({ y: ['0%', '-8%', '1%', '0%'], scaleY: [1, 1.03, 0.92, 1] }, t(0.55, 'easeOut')),
  squish: mv({ scaleX: [1, 1.15, 0.94, 1.03, 1], scaleY: [1, 0.86, 1.08, 0.98, 1] }, t(0.6)),
  punch: mv({ scale: [1, 0.9, 1.15, 1] }, t(0.5, 'easeOut')),
  pop: mv({ scale: [1, 0.6, 1.2, 1] }, t(0.5)),
  grow: mv({ scaleY: [1, 1.25, 1.25, 1] }, t(0.9)),
  chomp: mv({ scaleY: [1, 0.7, 1, 0.7, 1] }, t(0.6)),
  clack: mv({ scaleX: [1, 0.3, 1.06, 1] }, t(0.6)),
  bark: mv({ scale: [1, 1.18, 1, 1.18, 1] }, t(0.5, 'easeOut')),
  draw: mv({ scale: [0, 1.25, 1], opacity: [0, 1, 1] }, t(0.45, 'easeOut')),
  stamp: mv({ scale: [1.6, 0.92, 1], opacity: [0, 1, 1] }, t(0.45, 'easeOut')),
  flicker: mv(
    { opacity: [1, 0.5, 1, 0.7, 1, 0.85, 1], scale: [1, 1.06, 0.96, 1.04, 1, 1, 1] },
    t(1),
  ),
  shimmer: mv({ filter: ['brightness(1)', 'brightness(1.35)', 'brightness(1)'] }, t(0.9)),
};

const spring: Easing = [0.34, 1.56, 0.64, 1];

/** How a sticker arrives in the chat: flags unfurl, slogans stamp down, objects drop in. */
export function stickerEntrance(pack: string): StickerMove {
  if (pack === 'flags') return mv({ opacity: [0, 1, 1], scaleX: [0, 1.08, 1] }, t(0.6, spring));
  if (pack.startsWith('slogans'))
    return mv({ opacity: [0, 1, 1], scale: [1.7, 0.94, 1] }, t(0.4, spring));
  return mv({ opacity: [0, 1, 1], scale: [1.35, 0.92, 1], rotate: [-14, 4, 0] }, t(0.55, spring));
}
