import { useCallback, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { insertRow } from '@/hooks/usePageFetchers';
import { useAuth } from '@/hooks/useAuth';
import { uploadImageToR2 } from '@/lib/uploadImageToR2';
import { captureContext } from '@/utils/feedbackContext';

export type ContributeStatus = 'idle' | 'submitting' | 'submitted';

/**
 * The one write path shared by the dialog's two anon-capable branches
 * (feedback and correction).
 *
 * Both insert into `community_submissions` with the same envelope — the
 * payload in `data`, the auto-captured page context alongside it, and
 * `submitted_by` null for an anonymous reader. Only `content_type` and the
 * payload's own keys differ, so the write lives here once instead of being
 * copy-pasted per branch. That matters beyond tidiness: the honeypot check,
 * the screenshot's failure handling and the null-vs-id decision are each a
 * place where two near-identical copies would eventually disagree.
 *
 * Entity submissions (`add` / `scan`) deliberately do NOT go through here.
 * They have their own validated, registry-driven paths (`useSubmission`,
 * `useFlyerScan`) and they require a signed-in user.
 */
export function useContributeSubmit() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [status, setStatus] = useState<ContributeStatus>('idle');

  const submit = useCallback(
    async (args: {
      contentType: 'feedback' | 'correction';
      /** Payload keys specific to the branch; merged into `data`. */
      payload: Record<string, unknown>;
      /** Non-empty means a bot filled the hidden field — drop it silently. */
      honeypot: string;
      /** Optional screenshot captured before the dialog opened. */
      screenshot?: Blob | null;
      successMessage: string;
    }): Promise<boolean> => {
      // Silent, deliberately. Telling a bot which field betrayed it is how a
      // honeypot stops working.
      if (args.honeypot) return false;

      setStatus('submitting');
      try {
        let screenshotUrl: string | null = null;
        if (args.screenshot) {
          // `upload-image-r2` is JWT-gated, so this can only succeed for a
          // signed-in reader. The caller is responsible for not offering the
          // option to anon users — swallowing the failure here would
          // reintroduce the silent drop this surface used to have, where the
          // checkbox promised a capture that never arrived.
          try {
            screenshotUrl = await uploadImageToR2(args.screenshot, 'feedback-screenshots');
          } catch {
            screenshotUrl = null;
          }
        }

        const { error } = await insertRow('community_submissions', {
          content_type: args.contentType,
          data: {
            ...args.payload,
            context: captureContext(),
            screenshot_url: screenshotUrl,
          },
          submitted_by: user?.id || null,
        });
        if (error) throw error;

        setStatus('submitted');
        toast({ title: args.successMessage });
        return true;
      } catch (err: unknown) {
        toast({
          title: 'Submission failed',
          description: err instanceof Error ? err.message : 'Please try again.',
          variant: 'destructive',
        });
        setStatus('idle');
        return false;
      }
    },
    [user, toast],
  );

  const reset = useCallback(() => setStatus('idle'), []);

  return { status, submit, reset, isSignedIn: Boolean(user) };
}
