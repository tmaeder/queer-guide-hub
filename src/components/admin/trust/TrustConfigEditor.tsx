import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import {
  useSetTrustConfig,
  useTrustConfig,
  validateConfigValue,
  type GateMode,
  type TrustConfigCategory,
  type TrustConfigRow,
} from '@/hooks/useTrustAdmin';

const CATEGORY_TITLES: Record<TrustConfigCategory, string> = {
  ladder: 'Authenticity levels',
  vouching: 'Vouching',
  detector: 'Suspicious-activity detector',
  gates: 'Switches',
};

const CATEGORY_ORDER: TrustConfigCategory[] = ['ladder', 'vouching', 'detector', 'gates'];

const MODE_LABELS: Record<GateMode, string> = {
  off: 'Off',
  dry_run: 'Dry run (measure only)',
  on: 'On',
};

function NumberRow({ row, canEdit }: { row: TrustConfigRow; canEdit: boolean }) {
  const set = useSetTrustConfig();
  const [draft, setDraft] = useState(String(row.num_value ?? ''));
  const value = Number(draft);
  const dirty = draft !== String(row.num_value ?? '');
  const problem = dirty ? validateConfigValue(row, value) : null;

  const save = async () => {
    try {
      await set.mutateAsync({ key: row.key, num: value });
      toast.success('Saved');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="m-0 text-13 font-bold">{row.label}</p>
        <p className="m-0 text-2xs text-muted-foreground">
          {row.description} Range {row.num_min}–{row.num_max}.
        </p>
      </div>
      <div className="flex shrink-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <Input
            type="number"
            className="w-28"
            value={draft}
            min={row.num_min ?? undefined}
            max={row.num_max ?? undefined}
            disabled={!canEdit}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={row.label}
            aria-invalid={problem != null}
          />
          {canEdit && (
            <Button size="sm" disabled={!dirty || problem != null || set.isPending} onClick={save}>
              Save
            </Button>
          )}
        </div>
        {problem && <p className="m-0 text-2xs text-destructive">{problem}</p>}
      </div>
    </div>
  );
}

function ModeRow({ row, canEdit }: { row: TrustConfigRow; canEdit: boolean }) {
  const set = useSetTrustConfig();

  const change = async (mode: string) => {
    try {
      await set.mutateAsync({ key: row.key, mode: mode as GateMode });
      toast.success('Saved');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="m-0 text-13 font-bold">{row.label}</p>
        <p className="m-0 text-2xs text-muted-foreground">{row.description}</p>
      </div>
      <Select
        value={row.mode_value ?? 'off'}
        onValueChange={change}
        disabled={!canEdit || set.isPending}
      >
        <SelectTrigger className="w-52 shrink-0" aria-label={row.label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(MODE_LABELS) as GateMode[]).map((m) => (
            <SelectItem key={m} value={m}>
              {MODE_LABELS[m]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Every threshold of the trust system, editable without a deploy. Values are
 * range-checked here for feedback and again in trust_config_set, which is the
 * real gate. Moderators can read; only admins can change.
 */
export function TrustConfigEditor({ canEdit }: { canEdit: boolean }) {
  const { data, isLoading, error } = useTrustConfig();

  if (isLoading) return <AdminTextSkeleton />;
  if (error) {
    return (
      <p className="m-0 text-13 text-destructive">
        Could not load rules: {(error as Error).message}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {CATEGORY_ORDER.map((cat) => {
        const rows = (data ?? []).filter((r) => r.category === cat);
        if (rows.length === 0) return null;
        return (
          <Card key={cat}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-title">
                {CATEGORY_TITLES[cat]}
                <Badge variant="secondary">{rows.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {rows.map((r) =>
                r.kind === 'mode' ? (
                  <ModeRow key={r.key} row={r} canEdit={canEdit} />
                ) : (
                  <NumberRow key={`${r.key}:${r.updated_at}`} row={r} canEdit={canEdit} />
                ),
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
