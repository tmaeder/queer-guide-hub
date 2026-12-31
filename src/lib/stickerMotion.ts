import type { TargetAndTransition } from 'motion/react';

// How each chat sticker moves. A sticker plays its move once after it arrives
// and again when tapped or hovered. Moves are picked to match the motif:
// a flag waves, a flogger cracks, a candle flickers, a heart beats.

export interface StickerMotion {
  enter: TargetAndTransition;
  play: TargetAndTransition;
  /** transform-origin for this sticker, CSS syntax. */
  origin: string;
}

const t = (duration: number, ease: string | number[] = 'easeInOut') => ({ duration, ease });

const MOVES = {
  wave: { skewY: [0, 4, -4, 3, -2, 0], rotate: [0, -2, 2, -1, 0], transition: t(1.1) },
  bounce: { y: [0, -14, 0, -6, 0], scale: [1, 1.06, 0.97, 1.02, 1], transition: t(0.8, 'easeOut') },
  hop: { y: [0, -10, 0, -10, 0], transition: t(0.7, 'easeOut') },
  wiggle: { rotate: [0, -9, 8, -5, 3, 0], transition: t(0.7) },
  heartbeat: { scale: [1, 1.14, 1, 1.1, 1], transition: t(0.9) },
  spin: { rotate: [0, 360], transition: t(1.2) },
  spinY: { rotateY: [0, 360], transition: t(1.4) },
  swing: { rotate: [0, 14, -11, 7, -3, 0], transition: t(1.2) },
  crack: { rotate: [0, -24, 16, -4, 0], transition: t(0.45, 'easeOut') },
  squish: {
    scaleX: [1, 1.18, 0.92, 1.04, 1],
    scaleY: [1, 0.82, 1.1, 0.97, 1],
    transition: t(0.6),
  },
  breathe: { scale: [1, 1.06, 1, 1.06, 1], transition: t(1.6) },
  flicker: {
    opacity: [1, 0.55, 1, 0.75, 1, 0.9, 1],
    scale: [1, 1.02, 1, 1.03, 1, 1, 1],
    transition: t(0.9, 'linear'),
  },
  drip: { y: [0, 8, 0], scaleY: [1, 1.14, 0.92, 1], transition: t(0.8) },
  shake: { x: [0, -6, 6, -5, 5, -3, 3, 0], transition: t(0.5, 'linear') },
  float: { y: [0, -9, 0, -4, 0], rotate: [0, -4, 3, 0], transition: t(1.6) },
  stomp: { y: [0, -12, 2, 0], scaleY: [1, 1.04, 0.88, 1], transition: t(0.55, 'easeOut') },
  crown: { y: [0, -8, 0], rotate: [0, -6, 4, 0], transition: t(0.6, 'easeOut') },
  rise: { y: [0, -12, -12, 0], scale: [1, 1.08, 1.08, 1], transition: t(0.9) },
  sink: { y: [0, 10, 10, 0], scale: [1, 0.96, 0.96, 1], transition: t(0.9) },
  tick: { rotate: [0, 8, 8, 16, 16, 0], transition: t(0.9, 'linear') },
  turn: { rotate: [0, -35, -35, 0], transition: t(0.8) },
  tip: { rotate: [0, -14, -14, 0], y: [0, -6, -6, 0], transition: t(0.8) },
  stamp: { scale: [1, 1.2, 0.92, 1], rotate: [0, -6, 2, 0], transition: t(0.5, 'easeOut') },
  bark: { scale: [1, 1.15, 1, 1.15, 1], transition: t(0.5, 'easeOut') },
  nod: { y: [0, 5, 0, 5, 0], transition: t(0.6) },
  sashay: { x: [0, -7, 7, -4, 0], rotate: [0, -5, 5, -2, 0], transition: t(0.8) },
  rodeo: { rotate: [0, -12, 12, -8, 8, 0], y: [0, -6, 0, -6, 0, 0], transition: t(0.9) },
  clack: { scaleX: [1, 0.3, 1.08, 1], transition: t(0.5, 'easeOut') },
  grow: { scaleY: [1, 1.22, 1.22, 1], transition: t(0.9) },
  flip: { y: [0, -10, 10, 0], transition: t(0.8) },
  yawn: { rotate: [0, -8, -8, 0], y: [0, 4, 4, 0], transition: t(1.6) },
} satisfies Record<string, TargetAndTransition>;

type Move = keyof typeof MOVES;

// Where a move pivots. Anything that hangs (collar ring, tags, chains) swings from the top.
const ORIGIN: Partial<Record<Move, string>> = {
  wave: '0% 50%',
  swing: '50% 0%',
  crack: '50% 90%',
  stomp: '50% 100%',
  drip: '50% 0%',
  grow: '50% 100%',
  clack: '50% 100%',
  sink: '50% 100%',
};

const DEFAULT_MOVE: Record<string, Move> = { flags: 'wave' };

/** Pack/sticker → move. Stickers not listed use their pack's default, then wiggle or bounce. */
const MOVE: Record<string, Move> = {
  'flags/leather-pride': 'wave',
  'queer-symbols/pink-triangle': 'rise',
  'queer-symbols/black-triangle': 'rise',
  'queer-symbols/silence-death': 'stamp',
  'queer-symbols/lambda': 'hop',
  'queer-symbols/labrys': 'crack',
  'queer-symbols/green-carnation': 'float',
  'queer-symbols/violets': 'float',
  'queer-symbols/lavender-rhino': 'stomp',
  'queer-symbols/red-ribbon': 'swing',
  'queer-symbols/double-venus': 'heartbeat',
  'queer-symbols/double-mars': 'heartbeat',
  'queer-symbols/trans-symbol': 'spin',
  'gender-symbols/female': 'swing',
  'gender-symbols/male': 'hop',
  'gender-symbols/transgender': 'spin',
  'gender-symbols/nonbinary': 'spin',
  'gender-symbols/agender': 'swing',
  'gender-symbols/lesbian': 'heartbeat',
  'gender-symbols/gay': 'heartbeat',
  'scene-icons/leather-cap': 'tip',
  'scene-icons/bear-paw': 'squish',
  'scene-icons/disco-ball': 'spinY',
  'scene-icons/drag-tiara': 'crown',
  'scene-icons/stiletto': 'stomp',
  'scene-icons/handcuffs': 'shake',
  'scene-icons/clack-fan': 'clack',
  'scene-icons/cowboy-hat': 'tip',
  'kink/triskelion': 'spin',
  'kink/collar': 'swing',
  'kink/padlock': 'shake',
  'kink/key': 'turn',
  'kink/flogger': 'crack',
  'kink/paddle': 'crack',
  'kink/pup-hood': 'bark',
  'kink/leather-boot': 'stomp',
  'kink/safeword': 'flicker',
  'kink-2/wrist-cuff': 'swing',
  'kink-2/chain': 'shake',
  'kink-2/blindfold': 'float',
  'kink-2/riding-crop': 'crack',
  'kink-2/ball-gag': 'squish',
  'kink-2/candle': 'flicker',
  'kink-2/feather': 'float',
  'kink-2/gas-mask': 'breathe',
  'kink-2/spreader-bar': 'shake',
  'kink-3/sneakers': 'stomp',
  'kink-3/fisting': 'stamp',
  'kink-3/piss-play': 'drip',
  'kink-3/cbt': 'swing',
  'kink-3/nipple-clamps': 'swing',
  'kink-3/jockstrap': 'squish',
  'kink-3/dog-tags': 'swing',
  'kink-3/sling': 'swing',
  'kink-3/glory-hole': 'squish',
  'kink-3/darkroom': 'flicker',
  'slogans/woof': 'bark',
  'slogans/big-homo-energy': 'heartbeat',
  'slogans/good-boy': 'wiggle',
  'slogans/yes-sir': 'nod',
  'slogans/property-of-nobody': 'swing',
  'slogans/candy-hearts': 'heartbeat',
  'slogans/brat': 'shake',
  'slogans/top': 'rise',
  'slogans/bottom': 'sink',
  'slogans/safe-word': 'hop',
  'slogans/ask-first': 'stamp',
  'slogans/slay': 'sashay',
  'slogans/fruity': 'swing',
  'slogans/spank-me': 'crack',
  'slogans/ride-me-cowboy': 'rodeo',
  'slogans/bent': 'wiggle',
  'slogans/leather-daddy': 'wave',
  'slogans/arf': 'bark',
  'slogans/send-location': 'drip',
  'slogans/twink-death-survivor': 'rise',
  'slogans-2/gay-agenda': 'swing',
  'slogans-2/not-a-phase': 'float',
  'slogans-2/lesbihonest': 'drip',
  'slogans-2/out-and-about': 'hop',
  'slogans-2/find-your-people': 'drip',
  'slogans-2/chosen-family': 'heartbeat',
  'slogans-2/ask-my-pronouns': 'stamp',
  'slogans-2/drag-is-not-a-crime': 'stomp',
  'slogans-2/brunch-cardio': 'wiggle',
  'slogans-2/local-gay-bar': 'flicker',
  'slogans-2/live-laugh-leather': 'sashay',
  'slogans-2/too-gay-to-function': 'flicker',
  'slogans-2/mother': 'crown',
  'slogans-2/queer-as-in': 'shake',
  'slogans-2/pride-is-a-protest': 'rise',
  'slogans-2/queer-joy': 'spin',
  'slogans-2/passport': 'stamp',
  'slogans-2/protect-trans-joy': 'wave',
  'slogans-18/breed-me': 'heartbeat',
  'slogans-18/spit-or-swallow': 'stamp',
  'slogans-18/hung': 'grow',
  'slogans-18/throat-goat': 'shake',
  'slogans-18/eat-ass': 'squish',
  'slogans-18/hearts-18': 'heartbeat',
  'slogans-18/cum-slut': 'drip',
  'slogans-18/prepd': 'hop',
  'slogans-18/oink': 'squish',
  'slogans-18/fuck-me': 'shake',
  'slogans-18/blowjobs': 'nod',
  'slogans-18/top-me-daddy': 'rise',
  'slogans-18/certified-slut': 'stamp',
  'slogans-18/tie-me-up': 'squish',
  'slogans-18/sniff-my-jock': 'squish',
  'slogans-18/cum-on-in': 'swing',
  'slogans-18/on-my-knees': 'sink',
  'slogans-18/bottoms-up': 'wiggle',
  'slogans-18/no-limits': 'shake',
  'slogans-18-2/dyke': 'crack',
  'slogans-18-2/little-cock-sucker': 'heartbeat',
  'slogans-18-2/daddys-little-slut': 'heartbeat',
  'slogans-18-2/pnp': 'float',
  'slogans-18-2/poppers': 'shake',
  'slogans-18-2/dose-low': 'tick',
  'slogans-18-2/test-it': 'shake',
  'slogans-18-2/look-after': 'heartbeat',
  'slogans-18-2/i-swallow': 'drip',
  'slogans-18-2/cock-hungry': 'squish',
  'slogans-18-2/greedy-bottom': 'sink',
  'slogans-18-2/submissive-af': 'nod',
  'slogans-18-2/red-hanky': 'swing',
  'slogans-18-2/backroom-boy': 'flicker',
  'slogans-18-2/slutty-safe': 'stamp',
  'slogans-18-2/leather-fag': 'tip',
  'slogans-18-2/glory-hole-enjoyer': 'squish',
  'slogans-18-2/no-pic-no-chat': 'shake',
  'slogans-18-3/face-seat': 'stomp',
  'slogans-18-3/gag-me': 'squish',
  'slogans-18-3/size-queen': 'crown',
  'slogans-18-3/daddys-boy': 'heartbeat',
  'slogans-18-3/human-pup': 'bark',
  'slogans-18-3/edge-me': 'tick',
  'slogans-18-3/locked-horny': 'shake',
  'slogans-18-3/nsa-only': 'crack',
  'slogans-18-3/bite-me': 'squish',
  'slogans-18-3/harder-daddy': 'shake',
  'slogans-18-3/lube-is-life': 'drip',
  'slogans-18-3/got-tested': 'stamp',
  'slogans-18-3/u-equals-u': 'stamp',
  'slogans-18-3/meet-me-bushes': 'shake',
  'slogans-18-3/sauna-slut': 'float',
  'slogans-18-3/boots-on': 'stomp',
  'slogans-18-3/vers-greedy': 'flip',
  'slogans-18-3/morning-wood': 'grow',
  'slogans-18-3/sling-me': 'swing',
  'slogans-18-3/dtf-tired': 'yawn',
};

// Entrances: flags unfurl from the pole, slogans stamp down, objects drop in.
const ENTER = {
  unfurl: {
    opacity: [0, 1, 1],
    scaleX: [0, 1.08, 1],
    transition: t(0.6, [0.34, 1.56, 0.64, 1]),
  },
  stamp: {
    opacity: [0, 1, 1],
    scale: [1.7, 0.94, 1],
    transition: t(0.4, [0.34, 1.56, 0.64, 1]),
  },
  drop: {
    opacity: [0, 1, 1],
    scale: [1.35, 0.92, 1],
    rotate: [-14, 4, 0],
    transition: t(0.55, [0.34, 1.56, 0.64, 1]),
  },
} satisfies Record<string, TargetAndTransition>;

/** The move for a sticker image path like /stickers/<pack>/<id>.webp. */
export function stickerMotion(src: string): StickerMotion {
  const [, , pack = '', file = ''] = src.split('/');
  const key = `${pack}/${file.replace(/\.webp$/, '')}`;
  const slogan = pack.startsWith('slogans');
  const move: Move = MOVE[key] ?? DEFAULT_MOVE[pack] ?? (slogan ? 'bounce' : 'wiggle');
  const enter = pack === 'flags' ? ENTER.unfurl : slogan ? ENTER.stamp : ENTER.drop;
  return {
    enter,
    play: MOVES[move],
    origin: ORIGIN[move] ?? (pack === 'flags' ? '0% 50%' : '50% 60%'),
  };
}

/** Exposed for the demo page and tests. */
export const STICKER_MOVES = MOVE;
