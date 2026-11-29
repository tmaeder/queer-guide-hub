import { useState } from 'react';
import { Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { feedbackCategories } from '@/config/feedbackCategories';
import { useContributeSubmit } from '../useContributeSubmit';
import { ContributeHoneypot } from '../ContributeHoneypot';
import { ContributeContextNote } from '../ContributeContextNote';

/**
 * "Report a problem or share an idea" — bugs, ideas, improvements.
 *
 * Lifted out of `FeedbackButton` unchanged in behaviour except for the two
 * fixes noted below. This writes `content_type='feedback'`, which anon RLS
 * explicitly permits, and it is the ONLY implementation of this form: the
 * `submissionRegistry.feedback` entry that used to shadow it resolved none of
 * its own fields and submitted an empty payload.
 */
export function FeedbackBranch({
  pageUrl,
  screenshot,
  onDone,
  onCancel,
}: {
  pageUrl: string;
  /** Captured by the shell before the dialog mounted; null when anon. */
  screenshot: Blob | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const { status, submit, isSignedIn } = useContributeSubmit();

  const [category, setCategory] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState('');
  const [honeypot, setHoneypot] = useState('');

  // FIX: the checkbox used to render for everyone and default to on, but
  // `upload-image-r2` is JWT-gated and the upload failure was swallowed — so
  // an anonymous reader was promised a screenshot that never arrived. The
  // option now only exists when it can actually work.
  const canAttachScreenshot = isSignedIn && Boolean(screenshot);
  const [includeScreenshot, setIncludeScreenshot] = useState(true);

  const incomplete = !category || !title.trim() || !description.trim();

  const handleSubmit = async () => {
    if (incomplete) {
      toast({ title: 'Please fill in all required fields', variant: 'destructive' });
      return;
    }
    const ok = await submit({
      contentType: 'feedback',
      payload: {
        title: title.trim(),
        description: description.trim(),
        category,
        contact_email: email.trim() || null,
      },
      honeypot,
      screenshot: canAttachScreenshot && includeScreenshot ? screenshot : null,
      successMessage: 'Feedback submitted! Thank you.',
    });
    if (ok) onDone();
  };

  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        {/* FIX: this was a grid of `div role="radio"` with no radiogroup
            wrapper and no arrow-key navigation, so a screen reader announced
            four orphan radios and a keyboard user could only Tab between them.
            Native inputs in a fieldset get the grouping, the label and the
            arrow keys for free. */}
        <legend className="mb-2 text-sm font-medium">What type of feedback?</legend>
        <div className="grid grid-cols-2 gap-2">
          {feedbackCategories.map((cat) => {
            const Icon = cat.icon;
            const selected = category === cat.value;
            return (
              <label
                key={cat.value}
                className={`flex cursor-pointer items-center gap-2 rounded-element border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 ring-offset-background ${
                  selected ? 'border-foreground bg-muted/60' : 'border-input hover:bg-muted/40'
                }`}
              >
                <input
                  type="radio"
                  name="feedback-category"
                  value={cat.value}
                  checked={selected}
                  onChange={() => setCategory(cat.value)}
                  className="sr-only"
                />
                <Icon size={16} aria-hidden="true" className="shrink-0" />
                <span className={`text-sm ${selected ? 'font-semibold' : ''}`}>{cat.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div>
        <Label htmlFor="feedback-title">Title *</Label>
        <Input
          id="feedback-title"
          placeholder="Brief summary of your feedback"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          className="mt-1"
        />
      </div>

      <div>
        <Label htmlFor="feedback-desc">Description *</Label>
        <Textarea
          id="feedback-desc"
          placeholder="Tell us more..."
          value={description}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value)}
          className="mt-1 min-h-[100px]"
        />
      </div>

      {!isSignedIn && (
        <div>
          <Label htmlFor="feedback-email">Email (optional)</Label>
          <Input
            id="feedback-email"
            type="email"
            placeholder="So we can follow up"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1"
          />
        </div>
      )}

      {canAttachScreenshot && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="feedback-screenshot"
            checked={includeScreenshot}
            onCheckedChange={(checked) => setIncludeScreenshot(checked === true)}
          />
          <Label htmlFor="feedback-screenshot" className="flex cursor-pointer items-center gap-1.5">
            <Camera size={14} aria-hidden="true" />
            Include screenshot of this page
          </Label>
        </div>
      )}

      <ContributeContextNote pageUrl={pageUrl} />
      <ContributeHoneypot value={honeypot} onChange={setHoneypot} />

      <div className="flex justify-end gap-4">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={handleSubmit} disabled={status === 'submitting' || incomplete}>
          {status === 'submitting' ? 'Submitting...' : 'Submit'}
        </Button>
      </div>
    </div>
  );
}
