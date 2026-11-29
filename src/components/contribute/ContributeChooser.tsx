import { MessageSquarePlus, PencilLine, PlusCircle, ScanLine, Lock } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CONTRIBUTE_INTENTS, isAnonCapable, type ContributeIntent } from './contributeIntents';
import type { PageEntity } from '@/contexts/PageEntityContext';

/**
 * The dialog's root screen: what do you want to do?
 *
 * This component is the ONLY part of the contribute surface that is eagerly
 * loaded — it ships inside the global FAB's chunk on every public route, so it
 * stays presentational and imports no forms, no field registry and no scanner.
 * Each branch behind it is a separate lazy import.
 */

type Option = {
  intent: ContributeIntent;
  icon: LucideIcon;
  title: string;
  body: string;
};

const OPTIONS: Record<ContributeIntent, Option> = {
  feedback: {
    intent: 'feedback',
    icon: MessageSquarePlus,
    title: 'Report a problem or share an idea',
    body: 'Something broken, confusing, or missing on the site.',
  },
  correction: {
    intent: 'correction',
    icon: PencilLine,
    title: 'Fix something on this page',
    body: 'Wrong address, closed venue, out-of-date detail.',
  },
  add: {
    intent: 'add',
    icon: PlusCircle,
    title: 'Add something new',
    body: 'A venue, event, product, person or tag we do not have yet.',
  },
  scan: {
    intent: 'scan',
    icon: ScanLine,
    title: 'Scan a flyer or link',
    body: 'Drop a photo, PDF or URL and we fill the details in for you.',
  },
};

export function ContributeChooser({
  entity,
  isSignedIn,
  onPick,
}: {
  /** The page's entity, used to name what a correction would be about. */
  entity: PageEntity | null;
  isSignedIn: boolean;
  onPick: (intent: ContributeIntent) => void;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {CONTRIBUTE_INTENTS.map((intent) => {
        const option = OPTIONS[intent];
        const Icon = option.icon;

        // Anon readers see every branch, but the two they cannot finish are
        // marked BEFORE they are opened. The old behaviour was to let someone
        // fill a whole form and only then say "sign in required" on submit,
        // which is the most expensive possible moment to find out.
        const needsAuth = !isSignedIn && !isAnonCapable(intent);

        // A correction is about a specific row, so when the page is not about
        // one, say what will actually be sent instead of implying otherwise.
        const body =
          intent === 'correction' && entity?.contentName
            ? `Tell us what is wrong about ${entity.contentName}.`
            : intent === 'correction' && !entity
              ? 'Tell us what is wrong — we will include the page address.'
              : option.body;

        return (
          <li key={intent}>
            <button
              type="button"
              onClick={() => onPick(intent)}
              className="group/opt flex w-full items-start gap-4 rounded-element border border-border-hairline bg-card p-4 text-left transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-element bg-muted transition-colors group-hover/opt:bg-foreground group-hover/opt:text-background">
                <Icon size={16} aria-hidden="true" />
              </span>
              <span className="flex flex-1 flex-col">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {option.title}
                  {needsAuth && (
                    <>
                      <Lock size={11} aria-hidden="true" className="text-muted-foreground" />
                      <span className="sr-only">(sign-in required)</span>
                    </>
                  )}
                </span>
                <span className="mt-0.5 text-xs text-muted-foreground">{body}</span>
                {needsAuth && (
                  <span className="mt-1 text-2xs uppercase tracking-wider text-muted-foreground">
                    Needs an account
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
