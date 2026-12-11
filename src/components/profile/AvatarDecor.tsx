import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HankyPocket } from '@/components/tags/HankyPocket';
import { flagById, HANKY_CODE, type PrideFlag } from '@/lib/flags';
import { arcPath, decorLabel, ringArcs } from '@/lib/avatarDecor';
import { useAvatarDecor } from '@/hooks/useAvatarDecor';

const SMALL = 32; // below this: one flag, no pin

/**
 * Draws a member's opted-in flags as a ring over the avatar's edge and their
 * worn hanky as a pocket pinned top-right. Drawn at view time only — never part
 * of avatar_url. Decorative SVG; the sr-only label carries the meaning.
 * Wrap any existing avatar of the given pixel size.
 */
export function AvatarDecor({
  userId,
  size,
  ring = true,
  children,
}: {
  userId: string | null | undefined;
  /** Rendered avatar diameter in px. */
  size: number;
  /** False where the flags are already shown another way (the profile banner). */
  ring?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { data } = useAvatarDecor(userId);
  const small = size < SMALL;

  const flags = (ring ? (data?.flagIds ?? []) : [])
    .map((id) => flagById(id))
    .filter((f): f is PrideFlag => !!f)
    .slice(0, small ? 1 : 3);
  const hanky = small
    ? []
    : (data?.hanky ?? []).flatMap((h) => {
        const entry = HANKY_CODE.find((e) => e.id === h.colorId);
        return entry ? [{ entry, side: h.side }] : [];
      });

  if (!flags.length && !hanky.length) return <>{children}</>;

  const label = decorLabel(
    flags.map((f) => t(f.nameKey, f.nameEn)),
    hanky.map((h) => ({ colorEn: h.entry.colorEn, meaningEn: h.entry.meaningEn, side: h.side })),
  );
  const band = 12; // share of the 100-unit viewBox
  const arcs = ringArcs(flags, band);

  return (
    <span
      data-avatar-decor=""
      title={small ? undefined : label}
      className="relative inline-flex shrink-0 align-top"
    >
      {children}
      {flags.length > 0 && (
        <svg
          data-avatar-ring=""
          viewBox="0 0 100 100"
          width={size}
          height={size}
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0"
        >
          {arcs.map((a, i) =>
            a.end - a.start >= 1 ? (
              <circle
                key={i}
                cx={50}
                cy={50}
                r={a.r}
                fill="none"
                stroke={a.color}
                strokeWidth={a.width}
              />
            ) : (
              <path
                key={i}
                d={arcPath(a.r, a.start, a.end)}
                fill="none"
                stroke={a.color}
                strokeWidth={a.width}
              />
            ),
          )}
        </svg>
      )}
      {hanky.length > 0 && (
        <span
          data-avatar-pin=""
          aria-hidden="true"
          className="pointer-events-none absolute -right-1 -top-1"
        >
          <HankyPocket
            color={hanky[0].entry.hex}
            // Same colour and side the label names.
            side={hanky[0].side}
            size={Math.round(size * 0.36)}
          />
        </span>
      )}
      {!small && <span className="sr-only">{label}</span>}
    </span>
  );
}
