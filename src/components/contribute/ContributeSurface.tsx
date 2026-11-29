import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { usePageEntity } from '@/contexts/PageEntityContext';
import { InlineLoading } from '@/components/ui/loading';
import { ContributeChooser } from './ContributeChooser';
import { isAnonCapable, type ContributeIntent } from './contributeIntents';

/**
 * Everything a reader can contribute, behind one chooser.
 *
 * Mounted TWICE and implemented once:
 *   - in the global FAB's dialog (`ContributeDialog`)
 *   - as the body of the `/submit*` routes (`SubmitHub` page mode)
 *
 * The second mount is why the `/submit` URLs survived the merge. ~20 internal
 * links point at them, `/submit` is in the prerender list, and the FAB is
 * mounted through `lazyOptional`, which renders NOTHING on a permanent
 * chunk-load failure — so a FAB-only world would lose all contribution
 * silently. Keeping the routes costs one prop and removes that single point of
 * failure; it is not a second implementation.
 *
 * CHUNK DISCIPLINE. Only this file, the chooser and the intent vocabulary load
 * eagerly with the FAB. Each branch is its own lazy import because of what
 * they drag in: the entity wizard pulls `contentTypes/*` (~3,300 lines of
 * field definitions) and the scanner pulls `FlyerScanResults` plus
 * `html-to-image`. Importing any of them at the top of this file would put all
 * of it in the bundle of every public route.
 */

const FeedbackBranch = lazy(() =>
  import('./branches/FeedbackBranch').then((m) => ({ default: m.FeedbackBranch })),
);
const CorrectionBranch = lazy(() =>
  import('./branches/CorrectionBranch').then((m) => ({ default: m.CorrectionBranch })),
);
const AddBranch = lazy(() => import('./branches/AddBranch').then((m) => ({ default: m.AddBranch })));
const ScanBranch = lazy(() =>
  import('./branches/ScanBranch').then((m) => ({ default: m.ScanBranch })),
);

export function ContributeSurface({
  /** Branch to open directly; null shows the chooser. */
  intent,
  onIntentChange,
  /** Pre-selected submission type for the `add` branch (e.g. `venue`). */
  addType,
  /** Screenshot captured before the dialog mounted. Page mode has none. */
  screenshot = null,
  onClose,
}: {
  intent: ContributeIntent | null;
  onIntentChange: (intent: ContributeIntent | null) => void;
  addType?: string;
  screenshot?: Blob | null;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const entity = usePageEntity();
  const [pageUrl, setPageUrl] = useState('');

  // Snapshot the URL when a branch opens rather than reading it at submit
  // time: the reader may navigate while the dialog is open, and a correction
  // must name the page they were looking at when they decided to report it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronising with an external browser value; the sync direction is not inferable.
    if (intent) setPageUrl(window.location.href);
  }, [intent]);

  const back = useCallback(() => onIntentChange(null), [onIntentChange]);

  if (!intent) {
    return (
      <ContributeChooser entity={entity} isSignedIn={Boolean(user)} onPick={onIntentChange} />
    );
  }

  // The sign-in wall sits in front of the two branches whose writes RLS
  // refuses for anon, and it is shown instead of the form rather than after
  // it. `isAnonCapable` is the single source for which those are.
  if (!user && !isAnonCapable(intent)) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Adding to the directory needs an account, so we can credit the contribution and follow up
          on it. Reporting a problem or suggesting a correction does not — those are open to
          everyone.
        </p>
        <div className="flex justify-end gap-4">
          <Button variant="outline" onClick={back}>
            Back
          </Button>
          <Button
            onClick={() => {
              onClose();
              navigate('/auth');
            }}
          >
            Sign in or create an account
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={back}
        className="-ml-1 flex w-fit items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
      >
        <ArrowLeft size={13} aria-hidden="true" />
        All options
      </button>

      <Suspense
        fallback={
          <div className="flex justify-center py-10">
            <InlineLoading />
          </div>
        }
      >
        {intent === 'feedback' && (
          <FeedbackBranch
            pageUrl={pageUrl}
            screenshot={screenshot}
            onDone={onClose}
            onCancel={back}
          />
        )}
        {intent === 'correction' && (
          <CorrectionBranch
            entity={entity}
            pageUrl={pageUrl}
            onDone={onClose}
            onCancel={back}
          />
        )}
        {intent === 'add' && <AddBranch initialType={addType} onCancel={back} />}
        {intent === 'scan' && <ScanBranch onCancel={back} />}
      </Suspense>
    </div>
  );
}
