import { useCallback, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/hooks/useAuth';
import { useIsMobile } from '@/hooks/use-mobile';
import { captureScreenshot } from '@/utils/feedbackContext';
import { ContributeSurface } from './ContributeSurface';
import { BRANCH_TITLES, type ContributeIntent } from './contributeIntents';

/**
 * The global contribute entry point: one floating button, one dialog, every
 * way to contribute behind it.
 *
 * Replaces `FeedbackButton`, which opened a feedback-only dialog while four
 * other contribution paths lived on a separate `/submit` page reached from a
 * different button. The FAB shell below is kept deliberately close to that
 * original, because its positioning carries hard-won constraints (see the
 * z-index note) — what changed is what the dialog contains.
 */
export function ContributeDialog() {
  const { user } = useAuth();
  const isMobile = useIsMobile();

  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState<ContributeIntent | null>(null);
  const [capturing, setCapturing] = useState(false);
  // State, not a ref: the blob is passed down as a prop, so it IS render
  // data. The component this replaced kept it in a ref and carried a
  // file-level `react-hooks/refs` eslint-disable to read `.current` during
  // render — which is the lint rule describing a real hazard, not noise.
  const [screenshot, setScreenshot] = useState<Blob | null>(null);

  const handleOpenClick = useCallback(async () => {
    // The screenshot has to be taken BEFORE the dialog mounts, or the dialog
    // is in the picture. The FAB hides itself via `capturing` and we wait two
    // animation frames so React has actually committed that hide before
    // html-to-image reads the DOM.
    //
    // Only for signed-in readers: `upload-image-r2` is JWT-gated, so for an
    // anonymous reader this would be an expensive full-page rasterisation
    // whose result could never be uploaded. That used to happen on every open,
    // and the failure was swallowed so the checkbox stayed ticked.
    if (!user) {
      setOpen(true);
      return;
    }

    setCapturing(true);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    try {
      setScreenshot(await captureScreenshot());
    } catch {
      setScreenshot(null);
    } finally {
      setCapturing(false);
      setOpen(true);
    }
  }, [user]);

  const handleClose = useCallback(() => {
    setOpen(false);
    // Reset after the close animation so the chooser is not visibly swapped in
    // behind the fade.
    window.setTimeout(() => setIntent(null), 200);
    setScreenshot(null);
  }, []);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            // Widened from "Share feedback" now that the button opens every
            // contribution path. `e2e/design-system.spec.ts` and
            // `e2e/support/appReady.ts` both locate the FAB by this label.
            aria-label="Contribute"
            onClick={handleOpenClick}
            disabled={capturing}
            // z-45: ABOVE the chrome layer (header and MobileBottomNav are
            // both z-40) and BELOW the portal layer (every Radix overlay —
            // dialog, sheet, popover, and the search sheet — renders at z-50
            // on document.body).
            //
            // This carried z-[1200], which is the exact bug Header.tsx
            // documents having had at z-1100: it painted over every z-50
            // portal. Measured on the mobile search sheet — overlay z-50, FAB
            // z-1200, elementFromPoint at the FAB's centre returned the FAB,
            // i.e. it floated on top of the full-screen sheet and covered the
            // mode chips. A page-chrome affordance must not sit above a modal.
            // z-[45] and not `z-45`: Tailwind's default scale is
            // 0/10/20/30/40/50, so a bare `z-45` compiles to nothing and the
            // element falls back to `auto`.
            className="fixed right-6 z-[45] flex h-12 w-12 items-center justify-center rounded-container bg-foreground text-background shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-soft-hover disabled:opacity-50"
            style={{
              visibility: capturing ? 'hidden' : 'visible',
              // On mobile, clear the floating bottom-nav island (h-14 bar +
              // mb-2 margin + safe-area) so the FAB doesn't sit on the tabs.
              // --map-rail-clearance is published by the map's spotlight rail
              // while one is on screen, so the FAB also clears the rail.
              bottom: isMobile
                ? 'calc(max(6rem, var(--map-rail-clearance, 0rem) + 1rem) + env(safe-area-inset-bottom, 0px) + var(--audio-bar-clearance, 0rem) + var(--consent-bar-clearance, 0px))'
                : 'calc(1.5rem + var(--audio-bar-clearance, 0rem) + var(--consent-bar-clearance, 0px))',
            }}
          >
            <Plus size={22} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="left">Contribute</TooltipContent>
      </Tooltip>

      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : handleClose())}>
        <DialogContent
          // The scan branch reviews up to 60 extracted items in a table and
          // cannot work at the 480px the feedback form wants, so the dialog
          // widens for that branch rather than every branch being sized for
          // the largest one.
          className={
            intent === 'scan'
              ? 'max-w-3xl max-h-[85vh] overflow-y-auto'
              : 'max-w-[480px] max-h-[85vh] overflow-y-auto'
          }
        >
          <DialogHeader>
            <DialogTitle>{intent ? BRANCH_TITLES[intent] : 'Contribute'}</DialogTitle>
            {!intent && (
              <DialogDescription>
                Report a problem, correct a detail, or add something new.
              </DialogDescription>
            )}
          </DialogHeader>

          <ContributeSurface
            intent={intent}
            onIntentChange={setIntent}
            screenshot={screenshot}
            onClose={handleClose}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
