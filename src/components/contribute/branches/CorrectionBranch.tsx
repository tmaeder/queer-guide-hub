import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useContributeSubmit } from '../useContributeSubmit';
import { ContributeHoneypot } from '../ContributeHoneypot';
import { ContributeContextNote } from '../ContributeContextNote';
import type { PageEntity } from '@/contexts/PageEntityContext';

/**
 * "Fix something on this page" — a correction to a row we already publish.
 *
 * This is the one thing the dialog can do that `/submit` structurally cannot,
 * and it is why the surfaces were merged. `/submit` is a set of CREATE forms
 * reached from a nav button; it has no idea which page the reader came from.
 * The dialog is global chrome, so it knows the URL, and `PageEntityContext`
 * gives it the row id as well.
 *
 * Before this existed, a reader who noticed a closed venue or a wrong address
 * had two bad options: file it as vague prose on the feedback board, where it
 * sits among bug reports and nothing connects it to the venue, or sign up and
 * fill a whole create-a-venue wizard for a row that already exists. Most
 * people did neither.
 *
 * ANONYMOUS BY DESIGN. `content_type='correction'` is one of exactly two
 * values anon RLS permits inserting. That is deliberate: the person best
 * placed to notice a venue has closed is someone standing outside it, and
 * requiring an account there loses the report. A correction only ever
 * PROPOSES — it lands in the human review queue at `/admin/inbox` and changes
 * nothing on its own.
 *
 * It is also NOT bridged into `ingestion_staging`: the bridge's `TARGET_TABLE`
 * has no `correction` key, so these rows cannot become new entities. A
 * correction is a note about an existing row, not a create.
 */
export function CorrectionBranch({
  entity,
  pageUrl,
  onDone,
  onCancel,
}: {
  /** Null when the current page is not about a single row. */
  entity: PageEntity | null;
  pageUrl: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const { status, submit, isSignedIn } = useContributeSubmit();

  const [problem, setProblem] = useState('');
  const [correct, setCorrect] = useState('');
  const [email, setEmail] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const incomplete = !problem.trim();

  const handleSubmit = async () => {
    if (incomplete) {
      toast({ title: 'Please describe what is wrong', variant: 'destructive' });
      return;
    }
    const ok = await submit({
      contentType: 'correction',
      payload: {
        // The entity triple is what makes this actionable rather than prose.
        // All three are null on a listing or hub page, where `page_url` is the
        // only locator — a reviewer can still act on it, just with more work.
        entity_type: entity?.contentType ?? null,
        entity_id: entity?.contentId ?? null,
        entity_name: entity?.contentName ?? null,
        page_url: pageUrl,
        problem: problem.trim(),
        correct_value: correct.trim() || null,
        contact_email: email.trim() || null,
      },
      honeypot,
      // No screenshot. A correction is about the DATA, not about how the page
      // renders, so the capture would cost an html-to-image pass for nothing —
      // and it is the branch an anonymous reader is most likely to use, where
      // the upload is JWT-gated and would fail anyway.
      screenshot: null,
      successMessage: 'Thank you — a reviewer will check this.',
    });
    if (ok) onDone();
  };

  return (
    <div className="flex flex-col gap-4">
      {entity?.contentName ? (
        <p className="text-sm text-muted-foreground">
          Reporting a correction to <span className="font-semibold text-foreground">{entity.contentName}</span>.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          This page is not about a single entry, so we will attach the page address and a reviewer
          will work out what it refers to.
        </p>
      )}

      <div>
        <Label htmlFor="correction-problem">What is wrong? *</Label>
        <Textarea
          id="correction-problem"
          placeholder="e.g. This bar closed permanently in March, or the address is on the other side of the street."
          value={problem}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setProblem(e.target.value)}
          className="mt-1 min-h-[90px]"
        />
      </div>

      <div>
        <Label htmlFor="correction-correct">What should it say? (optional)</Label>
        <Textarea
          id="correction-correct"
          placeholder="The correct detail, if you know it."
          value={correct}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCorrect(e.target.value)}
          className="mt-1 min-h-[70px]"
        />
      </div>

      {!isSignedIn && (
        <div>
          <Label htmlFor="correction-email">Email (optional)</Label>
          <Input
            id="correction-email"
            type="email"
            placeholder="If we need to ask a follow-up"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1"
          />
        </div>
      )}

      <ContributeContextNote pageUrl={pageUrl} />
      <ContributeHoneypot value={honeypot} onChange={setHoneypot} />

      <div className="flex justify-end gap-4">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={handleSubmit} disabled={status === 'submitting' || incomplete}>
          {status === 'submitting' ? 'Sending...' : 'Send correction'}
        </Button>
      </div>
    </div>
  );
}
