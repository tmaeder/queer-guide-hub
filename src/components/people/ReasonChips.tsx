import { useTranslation } from 'react-i18next';
import {
  Calendar,
  Hash,
  HandHeart,
  Home,
  Languages,
  MapPin,
  Palette,
  Plane,
  Sparkles,
  Users,
  type LucideIcon,
} from '@/components/icons';
import { cn } from '@/lib/utils';
import { SPOKEN_LANGUAGES } from '@/lib/searchVibes';
import type { SimilarReason } from '@/hooks/useSimilarMembers';

const ICONS: Record<SimilarReason['kind'], LucideIcon> = {
  vibes: Sparkles,
  languages: Languages,
  home_city: Home,
  hobbies: Palette,
  causes: HandHeart,
  friends: Users,
  groups: Hash,
  events: Calendar,
  trips: Plane,
  places: MapPin,
};

/** `family-friendly` -> `familyFriendly`, the key shape settings.vibes.options uses. */
function camel(slug: string): string {
  return slug.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/**
 * "Why you two" chips for a similar-member card. Renders only what the server
 * named; a reason with neither items nor a count is skipped. Returns null when
 * there is nothing to show — never an empty box.
 */
export function ReasonChips({
  reasons,
  className,
  max = 3,
}: {
  reasons: SimilarReason[];
  className?: string;
  max?: number;
}) {
  const { t } = useTranslation();

  const label = (r: SimilarReason): string | null => {
    const items = r.items ?? [];
    const count = r.count ?? 0;
    switch (r.kind) {
      case 'vibes':
        return items.length
          ? items
              .map((v) =>
                t(`settings.vibes.options.${camel(v)}`, { defaultValue: v.replace(/-/g, ' ') }),
              )
              .join(', ')
          : null;
      case 'languages':
        return items.length
          ? items.map((c) => SPOKEN_LANGUAGES.find((l) => l.code === c)?.label ?? c).join(', ')
          : null;
      case 'home_city':
        return items[0]
          ? t('people.similar.reason.homeCity', {
              defaultValue: 'Both live in {{city}}',
              city: items[0],
            })
          : null;
      case 'hobbies':
      case 'causes':
        return items.length ? items.join(', ') : null;
      case 'friends':
        return count
          ? t('people.similar.reason.friends', {
              defaultValue_one: '{{count}} mutual friend',
              defaultValue_other: '{{count}} mutual friends',
              count,
            })
          : null;
      case 'groups':
        return count
          ? t('people.similar.reason.groups', {
              defaultValue_one: '{{count}} shared group',
              defaultValue_other: '{{count}} shared groups',
              count,
            })
          : null;
      case 'events':
        return count
          ? t('people.similar.reason.events', {
              defaultValue_one: '{{count}} shared event',
              defaultValue_other: '{{count}} shared events',
              count,
            })
          : null;
      case 'trips':
        return count
          ? t('people.similar.reason.trips', {
              defaultValue_one: '{{count}} shared destination',
              defaultValue_other: '{{count}} shared destinations',
              count,
            })
          : null;
      case 'places':
        return count
          ? t('people.similar.reason.places', {
              defaultValue_one: '{{count}} shared place',
              defaultValue_other: '{{count}} shared places',
              count,
            })
          : null;
      default:
        return null;
    }
  };

  const chips = reasons
    .map((r) => ({ kind: r.kind, text: label(r) }))
    .filter((c): c is { kind: SimilarReason['kind']; text: string } => !!c.text && !!ICONS[c.kind]);
  if (!chips.length) return null;

  return (
    <ul
      className={cn('flex flex-wrap gap-1', className)}
      aria-label={t('people.similar.reasonsLabel', 'In common')}
    >
      {chips.slice(0, max).map(({ kind, text }) => {
        const Icon = ICONS[kind];
        return (
          <li
            key={kind}
            className="inline-flex max-w-full items-center gap-1 rounded-badge bg-muted px-1.5 py-0.5 text-2xs font-bold"
          >
            <Icon size={10} aria-hidden className="shrink-0" />
            <span className="truncate">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}
