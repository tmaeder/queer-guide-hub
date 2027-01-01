import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { useBodyProfile } from '@/hooks/useBodyProfile';
import type { ProfileLens } from '@/lib/profileLens';

/**
 * Body & about on the profile Overview. Members-only: anon never queries it, and
 * the database returns another member's data only when they set visibility to members.
 * Clothing sizes are for the shop filter and are never shown here, in any lens.
 */
export function BodyProfileCard({
  userId,
  ownerLens,
}: {
  userId: string;
  /** Set on your own profile: the audience being previewed. */
  ownerLens?: ProfileLens;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data } = useBodyProfile(user ? userId : undefined);
  if (!data) return null;
  if (ownerLens && ownerLens !== 'you' && (ownerLens === 'public' || data.visibility !== 'members'))
    return null;

  const rows: [string, string | null][] = [
    [t('profile.bodyCard.build', { defaultValue: 'Build' }), data.body_type],
    [
      t('profile.bodyCard.height', { defaultValue: 'Height' }),
      data.height_cm ? `${data.height_cm} cm` : null,
    ],
    [
      t('profile.bodyCard.weight', { defaultValue: 'Weight' }),
      data.weight_kg ? `${data.weight_kg} kg` : null,
    ],
  ];
  const shown = rows.filter((r): r is [string, string] => !!r[1]);
  if (!shown.length) return null;

  return (
    <Card className="flex flex-col gap-4 p-6">
      <h2 className="font-sans text-title font-bold">
        {t('profile.bodyCard.title', { defaultValue: 'Body' })}
      </h2>
      <dl className="m-0 grid grid-cols-3 gap-2">
        {shown.map(([label, value]) => (
          <div key={label} className="flex flex-col rounded-element bg-muted px-2 py-2 text-center">
            <dt className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
              {label}
            </dt>
            <dd className="m-0 text-15 font-bold first-letter:uppercase">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
