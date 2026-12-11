/**
 * HankyLine — every hanky colour a member wears, lined up as pockets under the
 * profile header's banner. Same data and gate as the avatar pin (avatar_decor:
 * the member's "Decorate my avatar" switch plus the intimate-profile rules),
 * but all colours rather than the first. Each pocket is a button: tapping it
 * says what the colour means and which pocket it is worn in. Colour is never
 * the only cue: the button's accessible name carries all of it.
 */

import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { HankyPocket } from '@/components/tags/HankyPocket';
import { HANKY_CODE, HANKY_CODE_TAG_SLUG } from '@/lib/flags';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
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
        const color = t(entry.colorKey, entry.colorEn);
        const meaning = t(entry.meaningKey, entry.meaningEn);
        const sideText = `${t(`intimate.hanky.side.${side}`, SIDE[side])} · ${t(
          `intimate.hanky.sideMeaning.${side}`,
          SIDE_MEANING[side],
        )}`;
        return (
          <li key={`${entry.id}-${side}`}>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={`${color} (${meaning}), ${sideText}`}
                  className="flex cursor-pointer items-center justify-center rounded-element p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HankyPocket color={entry.hex} side={side} size={28} />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <HankyPocket color={entry.hex} side={side} size={36} />
                    <div className="flex min-w-0 flex-col leading-tight">
                      <p className="m-0 text-15 font-bold">{meaning}</p>
                      <p className="m-0 text-13 text-muted-foreground">{color}</p>
                    </div>
                  </div>
                  <p className="m-0 text-13">{sideText}</p>
                  <LocalizedLink
                    to={`/tags/${HANKY_CODE_TAG_SLUG}`}
                    className="text-13 font-bold underline underline-offset-4"
                  >
                    {t('profile.hankyInfo.more', 'More about the hanky code')}
                  </LocalizedLink>
                </div>
              </PopoverContent>
            </Popover>
          </li>
        );
      })}
    </ul>
  );
}
