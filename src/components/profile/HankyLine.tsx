/**
 * HankyLine — every hanky colour a member wears, lined up as pockets under the
 * profile header's banner. Same data and gate as the avatar pin (avatar_decor:
 * the member's "Decorate my avatar" switch plus the intimate-profile rules),
 * but all colours rather than the first. Colour is never the only cue: each
 * pocket carries its colour, meaning and side in its title and accessible name.
 */

import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { HankyPocket } from '@/components/tags/HankyPocket';
import { HANKY_CODE } from '@/lib/flags';
import type { DecorSide } from '@/lib/avatarDecor';

const SIDE: Record<DecorSide, string> = { left: 'Left', right: 'Right', both: 'Both' };
const SIDE_MEANING: Record<DecorSide, string> = {
  left: 'top / giving',
  right: 'bottom / receiving',
  both: 'either',
};

export function HankyLine({
  hanky,
  className,
}: {
  hanky: readonly { colorId: string; side: DecorSide }[];
  className?: string;
}) {
  const { t } = useTranslation();
  const worn = hanky.flatMap((h) => {
    const entry = HANKY_CODE.find((e) => e.id === h.colorId);
    return entry ? [{ entry, side: h.side }] : [];
  });
  if (!worn.length) return null;

  return (
    <ul
      aria-label={t('settings.intimate.hanky.label', 'Hanky code')}
      data-hanky-line=""
      className={cn('m-0 flex list-none flex-wrap justify-end gap-1 p-0', className)}
    >
      {worn.map(({ entry, side }) => {
        const text = `${t(entry.colorKey, entry.colorEn)} (${t(entry.meaningKey, entry.meaningEn)}), ${t(`intimate.hanky.side.${side}`, SIDE[side])} · ${t(`intimate.hanky.sideMeaning.${side}`, SIDE_MEANING[side])}`;
        return (
          <li key={`${entry.id}-${side}`} title={text}>
            <HankyPocket color={entry.hex} side={side} size={28} />
            <span className="sr-only">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}
