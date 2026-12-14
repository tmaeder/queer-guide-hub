import { useTranslation } from 'react-i18next';
import { Check } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useMemberInterests, type MemberInterest } from '@/hooks/useUserInterests';
import { INTEREST_CATEGORY_META, groupByCategory } from '@/lib/interestCategories';

interface ProfileInterestsProps {
  userId: string;
  /** Owner looking at their own profile through the "You" lens. */
  ownView: boolean;
  /**
   * False when the owner previews their profile through a lens that would not
   * see interests. Other members are gated by the server instead.
   */
  visible?: boolean;
}

/**
 * A member's interests, grouped by category. On someone else's profile the
 * ones you share come first in each group and carry a check and the word
 * "shared" (never colour alone). Visibility is decided by the server
 * (get_member_interests mirrors get_public_profile_safe's interests block).
 */
export function ProfileInterests({ userId, ownView, visible = true }: ProfileInterestsProps) {
  const { t } = useTranslation();
  const { data: interests = [] } = useMemberInterests(visible ? userId : null);

  if (!visible) return null;

  if (interests.length === 0) {
    return ownView ? (
      <p className="rounded-container bg-card p-6 text-muted-foreground shadow-soft">
        {t('profileInterests.empty', 'No interests yet.')}{' '}
        <LocalizedLink
          to="/settings/profile#settings-interests"
          className="underline underline-offset-4"
        >
          {t('profileInterests.add', 'Add interests')}
        </LocalizedLink>
      </p>
    ) : null;
  }

  const sharedCount = interests.filter((i) => i.shared).length;
  const sharedFirst = (items: MemberInterest[]) =>
    [...items].sort((a, b) => Number(b.shared) - Number(a.shared));

  return (
    <section
      aria-labelledby="profile-interests-heading"
      className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="profile-interests-heading" className="font-sans text-title font-bold">
          {t('profileInterests.heading', 'Interests')}
        </h3>
        {sharedCount > 0 && (
          <p className="text-13 text-muted-foreground">
            {t('profileInterests.sharedCount', {
              defaultValue: '{{count}} in common with you',
              count: sharedCount,
            })}
          </p>
        )}
      </div>

      {groupByCategory(interests).map(({ category, items }) => {
        const meta = INTEREST_CATEGORY_META[category];
        return (
          <div key={category} className="flex flex-col gap-2">
            <h4 className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
              {t(meta.labelKey, meta.label)}
            </h4>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {sharedFirst(items).map((interest) => (
                <li key={interest.tagId}>
                  <LocalizedLink
                    to={`/tags/${interest.slug}`}
                    className={
                      interest.shared
                        ? 'inline-flex min-h-8 items-center gap-1 rounded-full border border-foreground bg-foreground px-2.5 py-1 text-13 font-bold text-background no-underline'
                        : 'inline-flex min-h-8 items-center rounded-full bg-muted px-2.5 py-1 text-13 font-bold no-underline'
                    }
                  >
                    {interest.shared && <Check size={14} aria-hidden="true" />}
                    {interest.name}
                    {interest.shared && (
                      <span className="sr-only">
                        {' '}
                        {t('profileInterests.sharedLabel', '(shared)')}
                      </span>
                    )}
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {ownView && (
        <LocalizedLink
          to="/settings/profile#settings-interests"
          className="text-13 text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {t('profileInterests.edit', 'Edit interests')}
        </LocalizedLink>
      )}
    </section>
  );
}
