import { C, G, M, Y, ring, tinted, type IconDef } from '../iconKit.ts';

/** Icon System v2 — batch h: gender identity marks for the member filters. */

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A "straight" run as a gently bent cubic (§4 forbids flat segments). */
function line(x1: number, y1: number, x2: number, y2: number, b = 1.8): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * b;
  const ny = (dx / len) * b;
  return `M ${x1} ${y1} C ${r1(x1 + dx / 3 + nx)} ${r1(y1 + dy / 3 + ny)} ${r1(x1 + (2 * dx) / 3 + nx)} ${r1(y1 + (2 * dy) / 3 + ny)} ${x2} ${y2}`;
}

/** An arrow leaving a ring up-right, ending in an open head at 80,20. */
const arrowUpRight = (fromX: number, fromY: number) =>
  `${line(fromX, fromY, 80, 20)} ${line(64, 20, 80, 20, 1.2)} ${line(80, 20, 80, 36, 1.2)}`;

export const BATCH_H = {
  'gender-man': {
    name: 'Gender Man',
    group: 'Queer',
    hex: C,
    t: 'none',
    use: 'Gender identity filter: man.',
    l: [...tinted(`${ring(42, 58, 22)} ${arrowUpRight(58, 42)}`)],
  },

  'gender-woman': {
    name: 'Gender Woman',
    group: 'Queer',
    hex: M,
    t: 'none',
    use: 'Gender identity filter: woman.',
    l: [...tinted(`${ring(50, 38, 22)} ${line(50, 60, 50, 86)} ${line(38, 74, 62, 74, 1.2)}`)],
  },

  'gender-nonbinary': {
    name: 'Gender Nonbinary',
    group: 'Queer',
    hex: Y,
    t: 'none',
    use: 'Gender identity filter: non-binary.',
    // The non-binary mark: a ring with an asterisk carried on a stem.
    l: [
      ...tinted(
        `${ring(50, 64, 20)} ${line(50, 44, 50, 14)} ${line(40, 16, 60, 30, 1.2)} ${line(60, 16, 40, 30, 1.2)}`,
      ),
    ],
  },

  'gender-fluid': {
    name: 'Gender Fluid',
    group: 'Queer',
    hex: M,
    t: 'none',
    use: 'Gender identity filter: genderfluid.',
    // Arrow and cross on one ring: both marks at once.
    l: [
      ...tinted(
        `${ring(44, 54, 18)} ${arrowUpRight(57, 41)} ${line(44, 72, 44, 88)} ${line(35, 81, 53, 81, 1.2)}`,
      ),
    ],
  },

  'gender-agender': {
    name: 'Gender Agender',
    group: 'Queer',
    hex: G,
    t: 'none',
    use: 'Gender identity filter: agender.',
    // The neuter mark: a ring on a plain stem, no arrow and no cross.
    l: [...tinted(`${ring(50, 40, 22)} ${line(50, 62, 50, 86)}`)],
  },
} satisfies Record<string, IconDef>;
