import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Heart, LogIn } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { MAX_INTERESTS, useInterestVocabulary, useMyInterests } from '@/hooks/useUserInterests';
import { INTEREST_CATEGORY_META, groupByCategory } from '@/lib/interestCategories';
import { cn } from '@/lib/utils';

export { MAX_INTERESTS };

/**
 * Pick interests (activities, never identity). Saved per tap to
 * `user_interests`, which people matching reads: shared picks raise the
 * compatibility score, rarer shared picks more. Mounted in /settings/profile.
 *
 * The vocabulary is `interest_terms` (migration 99991797221737). Its safety
 * rule (no identity, kink or sexual-health terms, because a match is shown to
 * another member) is enforced where it is seeded and tested in
 * src/lib/__tests__/userInterests.test.ts.
 */
export function InterestPicker({
  className,
  children,
}: {
  className?: string;
  /** Extra section rendered at the bottom of the card (settings puts Vibes here). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { data: terms = [] } = useInterestVocabulary();
  const { has, toggle, tagIds, atLimit, signedIn } = useMyInterests();

  // A module with no data does not render: empty headings would be worse.
  if (terms.length === 0 && !children) return null;

  const blurb = t(
    'people.interests.blurb',
    'Pick a few. They shape what we suggest, and they are how other members find people with something in common.',
  );

  if (!signedIn) {
    return (
      <section
        className={cn(
          'flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft sm:flex-row sm:items-center sm:justify-between',
          className,
        )}
      >
        <div className="flex items-start gap-4">
          <span
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-muted"
            aria-hidden
          >
            <Heart size={20} />
          </span>
          <div>
            <h3 className="text-title font-bold">
              {t('people.interests.title', 'What are you into?')}
            </h3>
            <p className="mt-1 max-w-prose text-13 text-muted-foreground">{blurb}</p>
          </div>
        </div>
        <Button asChild className="shrink-0">
          <LocalizedLink to="/auth?redirect=/settings/profile" className="no-underline">
            <LogIn aria-hidden /> {t('people.interests.signIn', 'Sign in to pick interests')}
          </LocalizedLink>
        </Button>
      </section>
    );
  }

  return (
    <section
      id="settings-interests"
      className={cn('rounded-container bg-card p-6 shadow-soft', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-title font-bold">
            {t('people.interests.title', 'What are you into?')}
          </h3>
          <p className="mt-1 max-w-prose text-13 text-muted-foreground">{blurb}</p>
        </div>
        <p
          className="rounded-badge bg-muted px-2 py-1 text-xs font-bold tabular-nums"
          aria-live="polite"
        >
          {t('people.interests.limit', {
            defaultValue: '{{count}} of {{max}} picked',
            count: tagIds.length,
            max: MAX_INTERESTS,
          })}
        </p>
      </div>

      <div className="mt-6 grid gap-4">
        {groupByCategory(terms).map(({ category, items }) => {
          const meta = INTEREST_CATEGORY_META[category];
          const Icon = meta.icon;
          return (
            <div key={category} className="grid gap-2 sm:grid-cols-[10rem_1fr] sm:items-start">
              <p className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-muted-foreground">
                <Icon size={16} aria-hidden />
                {t(meta.labelKey, meta.label)}
              </p>
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {items.map((term) => {
                  const on = has(term.tagId);
                  return (
                    <li key={term.tagId}>
                      <button
                        type="button"
                        aria-pressed={on}
                        disabled={!on && atLimit}
                        onClick={() => toggle(term.tagId)}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-4 py-1 text-13 font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                          on
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border bg-background hover:border-foreground/50',
                        )}
                      >
                        {on && <Check size={14} aria-hidden="true" />}
                        {term.name}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      {atLimit && (
        <p className="mt-4 text-13 text-muted-foreground">
          {t('people.interests.atLimit', 'That is the limit. Remove one to pick another.')}
        </p>
      )}

      {children && <div className="mt-6 border-t border-border pt-6">{children}</div>}
    </section>
  );
}

export default InterestPicker;
