import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, EyeOff, Heart, LogIn } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { MAX_INTERESTS, useInterestVocabulary, useMyInterests } from '@/hooks/useUserInterests';
import {
  INTEREST_CATEGORY_META,
  groupByCategory,
  type InterestCategory,
} from '@/lib/interestCategories';
import { cn } from '@/lib/utils';

export { MAX_INTERESTS };

/**
 * The one "What are you into?" picker. Saved per tap to `user_interests`.
 *
 * Shared groups (activities, never identity) show on the profile and feed
 * people matching: shared picks raise the compatibility score, rarer ones
 * more. The private `scene` group (cruising, leather, kink, ...) only tailors
 * places and events; the database keeps it out of every people-facing reader
 * and out of the 12-pick limit (migration 99991798139914). It replaced the
 * separate "Vibes" list that used to sit on /settings/travel.
 *
 * Safety rule for the shared vocabulary (no identity, kink or sexual-health
 * terms, because a match is shown to another member) is tested in
 * src/lib/__tests__/userInterests.test.ts.
 */
export function InterestPicker({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { data: terms = [] } = useInterestVocabulary();
  const { has, toggle, sharedCount, atLimit, signedIn } = useMyInterests(terms);

  // A module with no data does not render: empty headings would be worse.
  if (terms.length === 0) return null;

  const blurb = t(
    'people.interests.blurb',
    'Pick a few. They shape the places, events and people we suggest.',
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
            count: sharedCount,
            max: MAX_INTERESTS,
          })}
        </p>
      </div>

      <div className="mt-6 grid gap-4">
        {groupByCategory(terms.filter((term) => !term.isPrivate)).map(({ category, items }) => (
          <Group key={category} category={category}>
            {items.map((term) => (
              <Chip
                key={term.tagId}
                name={term.name}
                on={has(term.tagId)}
                disabled={!has(term.tagId) && atLimit}
                onToggle={() => toggle(term.tagId)}
              />
            ))}
          </Group>
        ))}
      </div>

      {atLimit && (
        <p className="mt-4 text-13 text-muted-foreground">
          {t('people.interests.atLimit', 'That is the limit. Remove one to pick another.')}
        </p>
      )}

      {groupByCategory(terms.filter((term) => term.isPrivate)).map(({ category, items }) => (
        <div key={category} className="mt-6 border-t border-border pt-6">
          <Group category={category}>
            {items.map((term) => (
              <Chip
                key={term.tagId}
                name={term.name}
                on={has(term.tagId)}
                onToggle={() => toggle(term.tagId)}
              />
            ))}
          </Group>
          <p className="mt-2 inline-flex items-center gap-1.5 text-13 text-muted-foreground sm:ml-42">
            <EyeOff size={14} aria-hidden />
            {t(
              'people.interests.privateNote',
              'Only you see these. They tailor places and events and never appear on your profile or in matching.',
            )}
          </p>
        </div>
      ))}
    </section>
  );
}

function Group({ category, children }: { category: InterestCategory; children: ReactNode }) {
  const { t } = useTranslation();
  const meta = INTEREST_CATEGORY_META[category];
  const Icon = meta.icon;
  return (
    <div className="grid gap-2 sm:grid-cols-[10rem_1fr] sm:items-start">
      <p className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-muted-foreground">
        <Icon size={16} aria-hidden />
        {t(meta.labelKey, meta.label)}
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">{children}</ul>
    </div>
  );
}

function Chip({
  name,
  on,
  disabled = false,
  onToggle,
}: {
  name: string;
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-4 py-1 text-13 font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
          on
            ? 'border-foreground bg-foreground text-background'
            : 'border-border bg-background hover:border-foreground/50',
        )}
      >
        {on && <Check size={14} aria-hidden="true" />}
        {name}
      </button>
    </li>
  );
}

export default InterestPicker;
