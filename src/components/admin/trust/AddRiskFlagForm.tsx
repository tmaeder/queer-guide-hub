import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  RISK_REASONS,
  RISK_REASON_LABELS,
  useAddRiskFlag,
  type RiskReason,
} from '@/hooks/useTrustAdmin';

/**
 * Mark a user as suspicious. The flag is visible to admins and moderators
 * only; the member never sees it. It restricts nothing on its own today — the
 * automatic freeze is a separate gate in /admin/trust, seeded off.
 */
export function AddRiskFlagForm({ userId, onAdded }: { userId: string; onAdded?: () => void }) {
  const add = useAddRiskFlag();
  const [reason, setReason] = useState<RiskReason>('fake_profile');
  const [severity, setSeverity] = useState('2');
  const [note, setNote] = useState('');
  const [expires, setExpires] = useState('');

  const submit = async () => {
    if (!note.trim()) {
      toast.error('Add a note so the next moderator knows why.');
      return;
    }
    try {
      await add.mutateAsync({
        userId,
        reason,
        severity: Number(severity),
        note: note.trim(),
        expiresAt: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
      });
      toast.success('User flagged');
      setNote('');
      setExpires('');
      onAdded?.();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="risk-reason">Reason</Label>
          <Select value={reason} onValueChange={(v) => setReason(v as RiskReason)}>
            <SelectTrigger id="risk-reason">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RISK_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {RISK_REASON_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="risk-severity">Severity (1 low – 5 high)</Label>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger id="risk-severity">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {['1', '2', '3', '4', '5'].map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="risk-note">Note</Label>
        <Textarea
          id="risk-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="What did you see?"
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="risk-expires">Expires (optional)</Label>
        <Input
          id="risk-expires"
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
        />
      </div>
      <div>
        <Button variant="destructive" disabled={add.isPending} onClick={submit}>
          Flag as suspicious
        </Button>
      </div>
    </div>
  );
}
