import { useTranslation } from 'react-i18next';
import { FlagSwatch } from '@/components/tags/FlagSwatch';
import { HankyPocket } from '@/components/tags/HankyPocket';
import { useAvatarDecor } from '@/hooks/useAvatarDecor';
import { decorLabel } from '@/lib/avatarDecor';
import { flagById, HANKY_CODE, type PrideFlag } from '@/lib/flags';

/**
 * A member's opted-in flags and worn hanky, for a square photo. The round
 * avatar draws them as a ring (AvatarDecor); a square photo cannot carry a
 * ring, so the People tile shows them as small flags in its top-left corner.
 * Same source and the same visibility rules (useAvatarDecor, RLS on the
 * underlying tables), the same spoken label. Drawn at view time only.
 */
export function PhotoDecor({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const { data } = useAvatarDecor(userId);
  const flags = (data?.flagIds ?? [])
    .map((id) => flagById(id))
    .filter((f): f is PrideFlag => !!f)
    .slice(0, 3);
  const hanky = (data?.hanky ?? []).flatMap((h) => {
    const entry = HANKY_CODE.find((e) => e.id === h.colorId);
    return entry ? [{ entry, side: h.side }] : [];
  });
  if (!flags.length && !hanky.length) return null;

  const label = decorLabel(
    flags.map((f) => t(f.nameKey, f.nameEn)),
    hanky.map((h) => ({ colorEn: h.entry.colorEn, meaningEn: h.entry.meaningEn, side: h.side })),
  );
  return (
    <span className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1">
      <span
        aria-hidden
        className="flex items-center gap-0.5 rounded-badge bg-card/90 p-0.5 shadow-soft"
      >
        {flags.map((f) => (
          <FlagSwatch key={f.id} flag={f} decorative className="w-5 border-0" />
        ))}
        {hanky.length > 0 && (
          <HankyPocket color={hanky[0].entry.hex} side={hanky[0].side} size={16} />
        )}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
