import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/** The "Never straight" mark: four track lines, one 45° bend.
 *
 *  Geometry is `docs/brand/logo/never-straight.svg` verbatim (pinned by
 *  brandAssetSync.test.ts): four filled bands, 22 wide with 6 gaps, concentric
 *  bends of radius 60, point-symmetric. Order is pink, yellow, green, blue, so
 *  the two darker hues hold the outer edges on paper. The colours are track
 *  tokens, which are identity and do not flip in dark mode.
 *
 *  The 16-32px favicon is a separate cut (`never-straight-small.svg`): no gaps,
 *  wider bands. This drawing turns to mush below ~24px, so do not use it there. */
const BANDS: ReadonlyArray<readonly [string, string]> = [
  [
    'fill-track-pink',
    'M35.00 228.00L35.00 192.85A113.00 113.00 0 0 1 68.10 112.95L112.95 68.10A7.00 7.00 0 0 0 115.00 63.15L115.00 28.00L137.00 28.00L137.00 63.15A29.00 29.00 0 0 1 128.51 83.65L83.65 128.51A91.00 91.00 0 0 0 57.00 192.85L57.00 228.00Z',
  ],
  [
    'fill-track-yellow',
    'M63.00 228.00L63.00 192.85A85.00 85.00 0 0 1 87.90 132.75L132.75 87.90A35.00 35.00 0 0 0 143.00 63.15L143.00 28.00L165.00 28.00L165.00 63.15A57.00 57.00 0 0 1 148.31 103.45L103.45 148.31A63.00 63.00 0 0 0 85.00 192.85L85.00 228.00Z',
  ],
  [
    'fill-track-green',
    'M91.00 228.00L91.00 192.85A57.00 57.00 0 0 1 107.69 152.55L152.55 107.69A63.00 63.00 0 0 0 171.00 63.15L171.00 28.00L193.00 28.00L193.00 63.15A85.00 85.00 0 0 1 168.10 123.25L123.25 168.10A35.00 35.00 0 0 0 113.00 192.85L113.00 228.00Z',
  ],
  [
    'fill-track-blue',
    'M119.00 228.00L119.00 192.85A29.00 29.00 0 0 1 127.49 172.35L172.35 127.49A91.00 91.00 0 0 0 199.00 63.15L199.00 28.00L221.00 28.00L221.00 63.15A113.00 113.00 0 0 1 187.90 143.05L143.05 187.90A7.00 7.00 0 0 0 141.00 192.85L141.00 228.00Z',
  ],
];

/** Viewbox cropped to the ink (the master is 256 square with margins). */
const MARK_VIEWBOX = '35 28 186 200';

export function BrandMark({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox={MARK_VIEWBOX}
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {BANDS.map(([fill, d]) => (
        <path key={fill} className={fill} d={d} />
      ))}
    </svg>
  );
}

/** Lockup: mark + lowercase Anton wordmark, with the period drawn as an open
 *  station ring. Text stays live (selectable, translatable, crawlable); the
 *  ring is decorative and a visually hidden "." keeps the text "queer.guide".
 *
 *  Proportions are `docs/brand/logo/lockup.svg`, expressed in em so the lockup
 *  scales with whatever text size the caller sets:
 *   - the mark spans Anton's ascender (1760/2048) to descender (-260/2048):
 *     0.986em tall, dropped 0.127em below the baseline;
 *   - the gap to the type is two track pitches, 0.315em;
 *   - the ring (outer r 330, inner r 170, advance 700 font units) sits on the
 *     baseline in place of the square period.
 *
 *  `cn()` (tailwind-merge), NOT a template string: a caller passing `hidden`
 *  must replace the base `inline-block`, or both land and neither reliably
 *  wins (measured `display: block` once, which squeezed the mobile search). */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap font-display lowercase leading-none tracking-tight',
        className,
      )}
    >
      <BrandMark
        style={{
          height: '0.986em',
          width: '0.917em',
          marginRight: '0.315em',
          verticalAlign: '-0.127em',
          display: 'inline-block',
        }}
      />
      queer
      <svg
        viewBox="0 0 700 660"
        aria-hidden="true"
        focusable="false"
        style={{
          width: '0.342em',
          height: '0.322em',
          display: 'inline-block',
          verticalAlign: 'baseline',
        }}
      >
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M20 330a330 330 0 1 0 660 0a330 330 0 1 0 -660 0ZM180 330a170 170 0 1 0 340 0a170 170 0 1 0 -340 0Z"
        />
      </svg>
      <span className="sr-only">.</span>
      guide
    </span>
  );
}
