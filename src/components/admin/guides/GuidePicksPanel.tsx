import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2 } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { untypedFrom, untypedSupabase } from '@/integrations/supabase/untyped';
import type { GuideEntityType } from '@/lib/guidePickAdapters';
import type { PickTier } from '@/hooks/useGuides';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';

const ENTITY_TABLES: Record<string, { table: string; nameCol: string }> = {
  venue: { table: 'venues', nameCol: 'name' },
  organization: { table: 'organizations', nameCol: 'name' },
  event: { table: 'events', nameCol: 'title' },
  marketplace: { table: 'marketplace_listings', nameCol: 'title' },
  city: { table: 'cities', nameCol: 'name' },
  country: { table: 'countries', nameCol: 'name' },
  queer_village: { table: 'queer_villages', nameCol: 'name' },
};

const ENTITY_LABELS: Record<string, string> = {
  venue: 'Venue',
  organization: 'Organisation',
  event: 'Event',
  marketplace: 'Product',
  city: 'City',
  country: 'Country',
  queer_village: 'Neighbourhood',
};

const TIERS: Array<{ value: PickTier | 'none'; label: string }> = [
  { value: 'none', label: 'No tier (list item)' },
  { value: 'top', label: 'Our pick' },
  { value: 'also_great', label: 'Also great' },
  { value: 'upgrade', label: 'Worth the upgrade' },
  { value: 'budget', label: 'Budget pick' },
  { value: 'avoid', label: 'Skip this one' },
];

interface PickRow {
  id: string;
  entity_type: GuideEntityType;
  entity_id: string;
  tier: PickTier | null;
  rationale_md: string | null;
  pros: string[];
  cons: string[];
  position: number;
  is_orphaned: boolean;
  source_urls: string[];
  verified_at: string | null;
  resolved_name?: string;
}

/**
 * Relation editor for guide_picks — extraPanels accordion item in the guides
 * CMS editor. Polymorphic entity search, tier select, rationale, reorder,
 * plus the "AI draft" trigger (guide-draft edge fn hydrates picks context).
 */
export function GuidePicksPanel({
  guideId,
  onChanged,
}: {
  guideId: string;
  onChanged?: () => void | Promise<void>;
}) {
  const qc = useQueryClient();
  const [type, setType] = useState<GuideEntityType>('venue');
  const [search, setSearch] = useState('');
  const [tier, setTier] = useState<PickTier | 'none'>('top');
  const [drafting, setDrafting] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['admin-guide-picks', guideId] });
    await onChanged?.();
  };

  const { data: picks } = useQuery({
    queryKey: ['admin-guide-picks', guideId],
    queryFn: async (): Promise<PickRow[]> => {
      const { data, error } = await untypedFrom('guide_picks')
        .select(
          'id, entity_type, entity_id, tier, rationale_md, pros, cons, position, is_orphaned, source_urls, verified_at',
        )
        .eq('guide_id', guideId)
        .order('position');
      if (error) throw error;
      const rows = (data ?? []) as PickRow[];
      for (const t of Object.keys(ENTITY_TABLES)) {
        const ids = rows.filter((r) => r.entity_type === t).map((r) => r.entity_id);
        if (!ids.length) continue;
        const { table, nameCol } = ENTITY_TABLES[t];
        const { data: named } = await untypedFrom(table)
          .select(`id, ${nameCol}`)
          .in('id', ids)
          .overrideTypes<Record<string, string>[], { merge: false }>();
        const byId = new Map((named ?? []).map((n) => [n.id, n[nameCol]]));
        for (const r of rows) if (r.entity_type === t) r.resolved_name = byId.get(r.entity_id);
      }
      return rows;
    },
  });

  const { data: suggestions } = useQuery({
    queryKey: ['admin-guide-pick-search', type, search],
    enabled: search.trim().length >= 2,
    queryFn: async () => {
      const { table, nameCol } = ENTITY_TABLES[type];
      const { data, error } = await untypedFrom(table)
        .select(`id, ${nameCol}`)
        .ilike(nameCol, `%${search.trim()}%`)
        .limit(8)
        .overrideTypes<Record<string, string>[], { merge: false }>();
      if (error) throw error;
      return data ?? [];
    },
  });

  const addPick = useMutation({
    mutationFn: async (entityId: string) => {
      const { error } = await untypedFrom('guide_picks').insert({
        guide_id: guideId,
        entity_type: type,
        entity_id: entityId,
        tier: tier === 'none' ? null : tier,
        position: picks?.length ?? 0,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setSearch('');
      invalidate();
    },
    onError: (e: Error) =>
      toast({ title: 'Add pick failed', description: e.message, variant: 'destructive' }),
  });

  // Per-pick save status. Picks are their own rows and save as you act on
  // them — the editor's header Save/Reset do not cover them — so each pick
  // says whether its last change is Saving, Saved or Failed, with Retry.
  const [saveState, setSaveState] = useState<Record<string, PickSaveState>>({});
  const persist = async (id: string, patch: Partial<PickRow>): Promise<boolean> => {
    setSaveState((s) => ({ ...s, [id]: { status: 'saving' } }));
    const { error } = await untypedFrom('guide_picks').update(patch).eq('id', id);
    if (error) {
      setSaveState((s) => ({
        ...s,
        [id]: { status: 'error', message: error.message, retry: () => void persist(id, patch) },
      }));
      return false;
    }
    setSaveState((s) => ({ ...s, [id]: { status: 'saved' } }));
    return true;
  };

  const updatePick = async ({ id, ...patch }: Partial<PickRow> & { id: string }) => {
    if (await persist(id, patch)) await invalidate();
  };

  const removePick = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untypedFrom('guide_picks').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: (e: Error) =>
      toast({ title: 'Remove failed', description: e.message, variant: 'destructive' }),
  });

  // Sequential, not two concurrent writes: a failed second write used to
  // leave two picks sharing a position.
  const move = async (idx: number, dir: -1 | 1) => {
    if (!picks) return;
    const other = idx + dir;
    if (other < 0 || other >= picks.length) return;
    const a = picks[idx];
    const b = picks[other];
    if (!(await persist(a.id, { position: b.position }))) return;
    if (!(await persist(b.id, { position: a.position }))) {
      await persist(a.id, { position: a.position });
    }
    await invalidate();
  };

  const draftWithAi = async () => {
    setDrafting(true);
    try {
      const { data, error } = await untypedSupabase.functions.invoke('guide-draft', {
        body: { guide_id: guideId },
      });
      if (error) throw error;
      const d = data as { drafted?: number } | null;
      toast({
        title: 'Draft ready',
        description: `AI drafted intro + ${d?.drafted ?? 0} pick rationales. Review before publishing.`,
      });
      invalidate();
      qc.invalidateQueries({ queryKey: ['cms-content'] });
    } catch (e) {
      toast({ title: 'Draft failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setDrafting(false);
    }
  };

  const nameCol = ENTITY_TABLES[type].nameCol;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={draftWithAi} disabled={drafting}>
          <Sparkles size={14} className="mr-2" aria-hidden />
          {drafting ? 'Drafting…' : 'AI draft rationales'}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        Open one pick at a time to edit its reasons and sources. Each change saves on its own.
      </p>
      <ol className="flex flex-col gap-2">
        {(picks ?? []).map((p, idx) => {
          const name = p.resolved_name ?? p.entity_id;
          const open = expandedId === p.id;
          const filled = pickCompleteness(p);
          return (
            <li key={p.id} className="rounded-element bg-muted">
              {/* The name gets at least 12rem; in a narrow editor column the controls
                  wrap below it instead of squeezing it to a few letters. */}
              <div className="flex flex-wrap items-center gap-2 p-2">
                <span className="w-6 text-center text-xs tabular-nums text-muted-foreground">
                  {idx + 1}
                </span>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`pick-details-${p.id}`}
                  onClick={() => setExpandedId(open ? null : p.id)}
                  className="min-w-48 flex-1 text-left rounded-element px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="block line-clamp-2 text-sm font-medium">{name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {ENTITY_LABELS[p.entity_type] ?? p.entity_type} ·{' '}
                    {TIERS.find((t) => t.value === (p.tier ?? 'none'))?.label} · {filled.done} of{' '}
                    {filled.total} details
                    {p.is_orphaned ? ' · the linked record no longer exists' : ''}
                  </span>
                </button>
                <PickSaveStatus state={saveState[p.id]} />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={idx === 0}
                  onClick={() => void move(idx, -1)}
                  aria-label={`Move ${name} up`}
                >
                  <ArrowUp size={14} aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={idx === (picks?.length ?? 0) - 1}
                  onClick={() => void move(idx, 1)}
                  aria-label={`Move ${name} down`}
                >
                  <ArrowDown size={14} aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (window.confirm(`Remove ${name} from this guide?`)) removePick.mutate(p.id);
                  }}
                  aria-label={`Remove ${name}`}
                >
                  <Trash2 size={14} aria-hidden />
                </Button>
              </div>
              {open && (
                <PickDetails
                  key={p.id}
                  pick={p}
                  saving={saveState[p.id]?.status === 'saving'}
                  onSave={(patch) => updatePick({ id: p.id, ...patch })}
                />
              )}
            </li>
          );
        })}
        {!picks?.length && (
          <li>
            <AdminEmpty variant="inline" noun="picks" className="italic" />
          </li>
        )}
      </ol>

      <div className="flex flex-col gap-2 rounded-element bg-muted p-2">
        <div className="flex items-center gap-2">
          <Select value={type} onValueChange={(v) => setType(v as GuideEntityType)}>
            <SelectTrigger className="w-40" aria-label="Kind of pick to add">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.keys(ENTITY_TABLES).map((t) => (
                <SelectItem key={t} value={t}>
                  {ENTITY_LABELS[t] ?? t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={tier} onValueChange={(v) => setTier(v as PickTier | 'none')}>
            <SelectTrigger className="w-44" aria-label="Tier for the new pick">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIERS.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search for a place, event or product to add"
            className="flex-1"
          />
        </div>
        {!!suggestions?.length && (
          <ul className="flex flex-col">
            {suggestions.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => addPick.mutate(s.id)}
                  disabled={addPick.isPending}
                  className="flex w-full items-center gap-2 rounded-element px-2 py-1 text-left text-sm hover:bg-muted"
                >
                  <Plus size={14} aria-hidden />
                  <span className="truncate">{s[nameCol]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type PickSaveState =
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'error'; message: string; retry: () => void };

function PickSaveStatus({ state }: { state?: PickSaveState }) {
  if (!state) return null;
  if (state.status === 'saving')
    return (
      <span role="status" className="text-xs text-muted-foreground">
        Saving…
      </span>
    );
  if (state.status === 'saved')
    return (
      <span role="status" className="text-xs text-muted-foreground">
        Saved
      </span>
    );
  return (
    <span role="alert" className="flex items-center gap-1 text-xs text-destructive">
      Not saved
      <Button variant="outline" size="sm" className="h-7 normal-case" onClick={state.retry}>
        Retry
      </Button>
    </span>
  );
}

/** Publication requires a rationale and sources; checked-on dates are optional. */
function pickCompleteness(p: Pick<PickRow, 'rationale_md' | 'source_urls' | 'verified_at'>) {
  const checks = [Boolean(p.rationale_md?.trim()), (p.source_urls ?? []).length > 0];
  return { done: checks.filter(Boolean).length, total: checks.length };
}

const splitList = (v: string, sep: string | RegExp) =>
  v
    .split(sep)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * The expanded editor for one pick. It keeps a local draft and saves on an
 * explicit "Save pick" (or tier change), replacing the old save-on-blur that
 * persisted silently while the header said "Unsaved changes" about something
 * else entirely.
 */
function PickDetails({
  pick,
  saving,
  onSave,
}: {
  pick: PickRow;
  saving: boolean;
  onSave: (patch: Partial<PickRow>) => Promise<void>;
}) {
  const [rationale, setRationale] = useState(pick.rationale_md ?? '');
  const [sources, setSources] = useState((pick.source_urls ?? []).join('\n'));
  const [verified, setVerified] = useState(pick.verified_at?.slice(0, 10) ?? '');
  const [pros, setPros] = useState(pick.pros.join('; '));
  const [cons, setCons] = useState(pick.cons.join('; '));

  const patch: Partial<PickRow> = {};
  if (rationale !== (pick.rationale_md ?? '')) patch.rationale_md = rationale || null;
  const urls = splitList(sources, '\n');
  if (JSON.stringify(urls) !== JSON.stringify(pick.source_urls ?? [])) patch.source_urls = urls;
  if (verified !== (pick.verified_at?.slice(0, 10) ?? ''))
    patch.verified_at = verified ? new Date(verified).toISOString() : null;
  const prosList = splitList(pros, ';');
  if (prosList.join(';') !== pick.pros.join(';')) patch.pros = prosList;
  const consList = splitList(cons, ';');
  if (consList.join(';') !== pick.cons.join(';')) patch.cons = consList;
  const dirty = Object.keys(patch).length > 0;

  const discard = () => {
    setRationale(pick.rationale_md ?? '');
    setSources((pick.source_urls ?? []).join('\n'));
    setVerified(pick.verified_at?.slice(0, 10) ?? '');
    setPros(pick.pros.join('; '));
    setCons(pick.cons.join('; '));
  };

  return (
    <div id={`pick-details-${pick.id}`} className="flex flex-col gap-4 border-t border-border p-4">
      <div className="flex flex-col gap-1 text-sm">
        <span>Tier</span>
        <Select
          value={pick.tier ?? 'none'}
          onValueChange={(v) => void onSave({ tier: v === 'none' ? null : (v as PickTier) })}
        >
          <SelectTrigger className="w-56" aria-label="Tier">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIERS.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <label htmlFor={`rationale-${pick.id}`} className="flex flex-col gap-1 text-sm">
        Why this pick
        <Textarea
          id={`rationale-${pick.id}`}
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          placeholder="What makes it worth choosing, for whom."
          rows={3}
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label htmlFor={`pros-${pick.id}`} className="flex flex-col gap-1 text-sm">
          Good for (separate with ;)
          <Input id={`pros-${pick.id}`} value={pros} onChange={(e) => setPros(e.target.value)} />
        </label>
        <label htmlFor={`cons-${pick.id}`} className="flex flex-col gap-1 text-sm">
          Watch out for (separate with ;)
          <Input id={`cons-${pick.id}`} value={cons} onChange={(e) => setCons(e.target.value)} />
        </label>
      </div>
      <label htmlFor={`sources-${pick.id}`} className="flex flex-col gap-1 text-sm">
        Sources (one link per line)
        <Textarea
          id={`sources-${pick.id}`}
          value={sources}
          onChange={(e) => setSources(e.target.value)}
          rows={2}
        />
      </label>
      <label htmlFor={`verified-${pick.id}`} className="flex flex-col gap-1 text-sm">
        Sources checked on (optional)
        <Input
          type="date"
          id={`verified-${pick.id}`}
          value={verified}
          onChange={(e) => setVerified(e.target.value)}
          className="w-48"
        />
      </label>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={!dirty || saving} onClick={() => void onSave(patch)}>
          {saving ? 'Saving…' : 'Save pick'}
        </Button>
        <Button size="sm" variant="ghost" disabled={!dirty || saving} onClick={discard}>
          Discard changes
        </Button>
        {dirty && (
          <span className="text-xs text-muted-foreground">Unsaved changes to this pick</span>
        )}
      </div>
    </div>
  );
}
