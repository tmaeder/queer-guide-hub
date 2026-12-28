import { useId, useState } from 'react';
import { toast } from 'sonner';
import {
  EDITORIAL_SOURCE_TYPES,
  isEditorialSource,
  sourceReviewStatus,
  useTagPassages,
  useTagSources,
  type EditorialSourceInput,
  type SourceReviewStatus,
  type TagSource,
} from '@/hooks/useTagSources';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { ExternalLink, Plus } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const TYPE_LABEL: Record<(typeof EDITORIAL_SOURCE_TYPES)[number], string> = {
  editorial: 'Editorial reference',
  'editorial:medical': 'Medical study or review',
};

const STATUS_LABEL: Record<SourceReviewStatus, string> = {
  pending: 'Not checked',
  verified: 'Checked',
  rejected: 'Rejected',
};

const EMPTY: EditorialSourceInput = {
  source_type: 'editorial',
  source_url: '',
  claim_summary: '',
  claim_passages: [],
  official_title: '',
  adopted_year: '',
};

const toInput = (s: TagSource): EditorialSourceInput => ({
  id: s.id,
  source_type: s.source_type,
  source_url: s.source_url ?? '',
  claim_summary: s.claim_summary ?? '',
  claim_passages: s.claim_passages ?? [],
  official_title: s.official_title ?? '',
  adopted_year: s.adopted_year?.toString() ?? '',
});

const fail = (e: unknown) => {
  toast.error((e as { message?: string })?.message ?? 'The change was not saved.');
};

function SourceForm({
  tagId,
  initial,
  saving,
  onSave,
  onCancel,
}: {
  tagId: string;
  initial: EditorialSourceInput;
  saving: boolean;
  onSave: (input: EditorialSourceInput) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [draft, setDraft] = useState(initial);
  const { data: passages, isLoading, isError } = useTagPassages(tagId);
  const set = (patch: Partial<EditorialSourceInput>) => setDraft((d) => ({ ...d, ...patch }));

  // A sentence that was rewritten since can no longer be supported.
  const current = new Set((passages ?? []).map((p) => p.text));
  const selected = draft.claim_passages.filter((p) => current.has(p));
  const outdated = passages ? draft.claim_passages.filter((p) => !current.has(p)) : [];
  const ready =
    /^https?:\/\/\S+$/i.test(draft.source_url.trim()) &&
    Boolean(draft.claim_summary.trim()) &&
    Boolean(passages) &&
    (selected.length > 0 || passages?.length === 0);

  return (
    <div className="flex flex-col gap-4 rounded-element bg-muted p-4">
      {!draft.id && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${uid}-type`}>Type</Label>
          <Select value={draft.source_type} onValueChange={(v) => set({ source_type: v })}>
            <SelectTrigger id={`${uid}-type`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EDITORIAL_SOURCE_TYPES.map((v) => (
                <SelectItem key={v} value={v}>
                  {TYPE_LABEL[v]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${uid}-url`}>Web address</Label>
        <Input
          id={`${uid}-url`}
          type="url"
          placeholder="https://"
          value={draft.source_url}
          onChange={(e) => set({ source_url: e.target.value })}
        />
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <Label htmlFor={`${uid}-title`}>Title (optional)</Label>
          <Input
            id={`${uid}-title`}
            value={draft.official_title}
            onChange={(e) => set({ official_title: e.target.value })}
          />
        </div>
        <div className="flex w-24 flex-col gap-2">
          <Label htmlFor={`${uid}-year`}>Year</Label>
          <Input
            id={`${uid}-year`}
            inputMode="numeric"
            maxLength={4}
            value={draft.adopted_year}
            onChange={(e) => set({ adopted_year: e.target.value.replace(/\D/g, '') })}
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${uid}-claim`}>What the source says</Label>
        <Textarea
          id={`${uid}-claim`}
          maxLength={1000}
          value={draft.claim_summary}
          onChange={(e) => set({ claim_summary: e.target.value })}
        />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Sentences this source supports</legend>
        {isLoading && <AdminTextSkeleton lines={3} />}
        {isError && <p className="text-sm">The entry text did not load. Close and try again.</p>}
        {passages?.length === 0 && (
          <p className="text-sm text-muted-foreground">The saved entry has no text yet.</p>
        )}
        {outdated.map((p) => (
          <p key={p} className="text-sm text-muted-foreground">
            Not a current entry sentence (retained in source edit history): {p}
          </p>
        ))}
        {passages?.map((p, i) => (
          <div key={p.text} className="flex items-start gap-2">
            <Checkbox
              id={`${uid}-p${i}`}
              checked={selected.includes(p.text)}
              onCheckedChange={(v) =>
                set({
                  claim_passages:
                    v === true ? [...selected, p.text] : selected.filter((x) => x !== p.text),
                })
              }
            />
            <Label htmlFor={`${uid}-p${i}`} className="font-normal">
              {p.text} <span className="text-muted-foreground">({p.field})</span>
            </Label>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Shows the saved text. Save changes to the entry first. Keep essential source evidence in “What the source says”; select the corresponding entry sentences here.
        </p>
      </fieldset>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!ready || saving}
          onClick={() => onSave({ ...draft, claim_passages: selected })}
        >
          Save source
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * Editorial and medical sources of a glossary entry: address, the sentences
 * they support, and whether a person checked them. Changing a source clears its
 * check; a rejected source leaves the public reference list. Both rules are
 * enforced in the database.
 *
 * `canVerify` is off in the review inbox, where ticking a source and approving
 * the finding is the check.
 */
export function TagEditorialSourcesSection({
  tagId,
  canVerify = true,
  onSourceChanged,
}: {
  tagId: string;
  canVerify?: boolean;
  onSourceChanged?: () => void;
}) {
  const uid = useId();
  const { sources, isLoading, saveEditorial, reviewEditorial, deleteEditorial } =
    useTagSources(tagId);
  const [editing, setEditing] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const { data: passages } = useTagPassages(tagId);
  const isOutdated = (text: string) => Boolean(passages) && !passages?.some((p) => p.text === text);
  const editorial = sources.filter(isEditorialSource);
  const busy = saveEditorial.isPending || reviewEditorial.isPending || deleteEditorial.isPending;

  const save = async (input: EditorialSourceInput) => {
    try {
      await saveEditorial.mutateAsync(input);
      onSourceChanged?.();
      setEditing(null);
      toast.success('Source saved. It still needs to be checked.');
    } catch (e) {
      fail(e);
    }
  };
  const review = async (id: string, status: SourceReviewStatus, note?: string) => {
    try {
      await reviewEditorial.mutateAsync({ id, status, note });
      onSourceChanged?.();
      setRejecting(null);
      setReason('');
    } catch (e) {
      fail(e);
    }
  };
  const remove = async (id: string) => {
    try {
      await deleteEditorial.mutateAsync(id);
      onSourceChanged?.();
      setRemoving(null);
    } catch (e) {
      fail(e);
    }
  };

  if (isLoading) return <AdminTextSkeleton lines={2} />;
  return (
    <div className="flex flex-col gap-4">
      {editorial.length === 0 && (
        <AdminEmpty noun="editorial sources" variant="inline" className="text-xs" />
      )}
      {editorial.map((s) => {
        const status = sourceReviewStatus(s);
        if (editing === s.id)
          return (
            <SourceForm
              key={s.id}
              tagId={tagId}
              initial={toInput(s)}
              saving={saveEditorial.isPending}
              onSave={save}
              onCancel={() => setEditing(null)}
            />
          );
        const name = s.official_title || s.source_url || 'source';
        return (
          <div key={s.id} className="flex flex-col gap-2 rounded-element bg-muted p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={status === 'verified' ? 'default' : 'outline'}>
                {STATUS_LABEL[status]}
              </Badge>
              {s.source_type === 'editorial:medical' && (
                <Badge variant="outline">{TYPE_LABEL['editorial:medical']}</Badge>
              )}
              {s.adopted_year != null && <Badge variant="outline">{s.adopted_year}</Badge>}
            </div>
            {s.official_title && <p className="font-medium">{s.official_title}</p>}
            {s.source_url && /^https?:\/\//i.test(s.source_url) && (
              <a
                href={s.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 break-all underline underline-offset-4"
              >
                {s.source_url}
                <ExternalLink size={14} />
              </a>
            )}
            {s.claim_summary && <p>{s.claim_summary}</p>}
            {s.claim_passages?.length ? (
              <div>
                <p className="text-xs text-muted-foreground">Supports</p>
                <ul className="list-disc pl-4">
                  {s.claim_passages.map((p) => (
                    <li key={p}>
                      {p}
                      {isOutdated(p) && (
                        <span className="text-muted-foreground"> (no longer in the entry)</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Edit this source and select the sentences it supports before checking it.
              </p>
            )}
            {s.review_note && <p className="text-xs">Review note: {s.review_note}</p>}
            {rejecting === s.id ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${uid}-reason`}>Why is this source rejected?</Label>
                <Input
                  id={`${uid}-reason`}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!reason.trim() || busy}
                    onClick={() => review(s.id, 'rejected', reason)}
                  >
                    Reject source
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setRejecting(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : removing === s.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <span>Delete this source?</span>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => remove(s.id)}
                >
                  Delete
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                  Keep
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {canVerify && status !== 'verified' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={
                      busy || !s.claim_passages?.length || s.claim_passages.some(isOutdated)
                    }
                    aria-label={`Mark as checked: ${name}`}
                    onClick={() => review(s.id, 'verified')}
                  >
                    Mark as checked
                  </Button>
                )}
                {status !== 'rejected' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Reject: ${name}`}
                    onClick={() => {
                      setReason('');
                      setRemoving(null);
                      setRejecting(s.id);
                    }}
                  >
                    Reject
                  </Button>
                )}
                {status !== 'pending' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Reopen check: ${name}`}
                    onClick={() => review(s.id, 'pending')}
                  >
                    Reopen check
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Edit: ${name}`}
                  onClick={() => setEditing(s.id)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete: ${name}`}
                  onClick={() => {
                    setRejecting(null);
                    setRemoving(s.id);
                  }}
                >
                  Delete
                </Button>
              </div>
            )}
          </div>
        );
      })}
      {editing === 'new' ? (
        <SourceForm
          tagId={tagId}
          initial={EMPTY}
          saving={saveEditorial.isPending}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing('new')}>
            <Plus size={14} /> Add source
          </Button>
        </div>
      )}
      {editorial.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Rejected sources are not listed on the public page. Changing a source clears its check.
        </p>
      )}
    </div>
  );
}
