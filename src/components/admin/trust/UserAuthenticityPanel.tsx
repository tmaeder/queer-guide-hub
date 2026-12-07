import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import {
  AUTHENTICITY_LEVEL_LABELS,
  useSetManualLevel,
  useUserAuthenticity,
} from '@/hooks/useTrustAdmin';

const AUTO = 'auto';

function levelText(level: number) {
  return `${level} · ${AUTHENTICITY_LEVEL_LABELS[level] ?? level}`;
}

/**
 * One member's authenticity level, the signals behind it, and the admin
 * override. The override is how the first vouchers are seeded: nobody starts
 * at level 2, and only level 2+ may vouch.
 */
export function UserAuthenticityPanel({ userId, canEdit }: { userId: string; canEdit: boolean }) {
  const { data, isLoading, error } = useUserAuthenticity(userId);
  const setLevel = useSetManualLevel();
  const [choice, setChoice] = useState<string | null>(null);
  const [note, setNote] = useState('');

  if (isLoading) return <AdminTextSkeleton />;
  if (error) {
    return <p className="m-0 text-13 text-destructive">{(error as Error).message}</p>;
  }

  const current = data?.manual_level == null ? AUTO : String(data.manual_level);
  const selected = choice ?? current;
  const c = data?.components ?? {};

  const save = async () => {
    try {
      await setLevel.mutateAsync({
        userId,
        level: selected === AUTO ? null : Number(selected),
        note: note.trim() || undefined,
      });
      toast.success('Level updated');
      setChoice(null);
      setNote('');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {data ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{levelText(data.level)}</Badge>
            {data.manual_level != null && <Badge variant="outline">Manual</Badge>}
            {data.frozen && <Badge variant="destructive">Frozen</Badge>}
            {c.would_freeze && <Badge variant="secondary">Would freeze (dry run)</Badge>}
            {data.liability_locked_until && (
              <Badge variant="secondary">
                Vouching locked until {new Date(data.liability_locked_until).toLocaleDateString()}
              </Badge>
            )}
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1 text-13">
            <dt className="text-muted-foreground">Computed level</dt>
            <dd className="m-0">{levelText(data.computed_level)}</dd>
            <dt className="text-muted-foreground">Email confirmed</dt>
            <dd className="m-0">{c.email_confirmed ? 'Yes' : 'No'}</dd>
            <dt className="text-muted-foreground">Account age</dt>
            <dd className="m-0">{c.account_days ?? '—'} days</dd>
            <dt className="text-muted-foreground">Active days (180d)</dt>
            <dd className="m-0">{c.active_days_180d ?? '—'}</dd>
            <dt className="text-muted-foreground">Activity points</dt>
            <dd className="m-0">{c.activity_points ?? '—'}</dd>
            <dt className="text-muted-foreground">Qualifying vouches</dt>
            <dd className="m-0">
              {c.qualifying_vouches ?? '—'} of {data.vouches_received} received
            </dd>
            <dt className="text-muted-foreground">Independent circles</dt>
            <dd className="m-0">{c.independent_circles ?? '—'}</dd>
            <dt className="text-muted-foreground">Verified actions</dt>
            <dd className="m-0">{c.verified_actions ?? '—'}</dd>
            <dt className="text-muted-foreground">Vouches given</dt>
            <dd className="m-0">{data.vouches_given}</dd>
          </dl>
          <p className="m-0 text-2xs text-muted-foreground">
            Computed {data.computed_at ? new Date(data.computed_at).toLocaleString() : 'never'}
            {data.manual_note ? ` · Override note: ${data.manual_note}` : ''}
          </p>
        </>
      ) : (
        <AdminEmpty
          noun="authenticity data"
          variant="inline"
          description="The hourly recompute has not reached this member."
        />
      )}

      {canEdit && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="manual-level">Manual level</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={selected} onValueChange={setChoice}>
              <SelectTrigger id="manual-level" className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>Automatic (computed)</SelectItem>
                {[0, 1, 2, 3].map((l) => (
                  <SelectItem key={l} value={String(l)}>
                    {levelText(l)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              className="w-64"
              value={note}
              maxLength={1000}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why (e.g. known community member)"
              aria-label="Override note"
            />
            <Button size="sm" disabled={selected === current || setLevel.isPending} onClick={save}>
              Save
            </Button>
          </div>
          <p className="m-0 text-2xs text-muted-foreground">
            A manual level overrides the computed one until set back to automatic. Suspended or
            banned members are always level 0.
          </p>
        </div>
      )}
    </div>
  );
}
