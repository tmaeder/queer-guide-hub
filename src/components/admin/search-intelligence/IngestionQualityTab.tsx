import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { callSearchIntelligence, VisibilityWorst } from '@/hooks/useSearchIntelligence';
import {
  assertVisibilityResult,
  recomputeVisibilityScore,
  scoreLabel,
  VisibilityResult,
  VisibilityAxis,
  VISIBILITY_AXES,
} from '@/lib/visibilityScore';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';

const ENTITY_TYPES: Array<{ value: string; label: string }> = [
  { value: 'venue', label: 'Venue' },
  { value: 'event', label: 'Event' },
  { value: 'news_article', label: 'News article' },
  { value: 'marketplace_listing', label: 'Marketplace listing' },
  { value: 'personality', label: 'Personality' },
  { value: 'city', label: 'City' },
  { value: 'country', label: 'Country' },
];

const AXIS_LABEL: Record<VisibilityAxis, string> = {
  tags: 'Tags',
  geo: 'Geo',
  images: 'Images',
  dates: 'Dates',
  text: 'Text',
  synonyms: 'Synonyms',
  queries: 'Queries',
};

function ScoreBar({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const label = scoreLabel(score);
  const color =
    label === 'high'
      ? 'hsl(var(--foreground))'
      : label === 'medium'
        ? 'hsl(var(--foreground) / 0.55)'
        : 'hsl(var(--destructive))';
  return (
    <div className="min-w-[80px]">
      <div className="flex items-center gap-2">
        <div
          className="flex-1 h-1.5 rounded-badge"
          style={{ backgroundColor: 'hsl(var(--foreground) / 0.06)' }}
        >
          <div
            className="h-full rounded-badge"
            style={{ width: `${pct}%`, backgroundColor: color }}
          />
        </div>
        <span className="text-xs min-w-[36px] text-right">{pct}%</span>
      </div>
    </div>
  );
}

export function IngestionQualityTab() {
  const [entityType, setEntityType] = useState('venue');
  const [entityId, setEntityId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisibilityResult | null>(null);
  const [drift, setDrift] = useState<number | null>(null);

  // Coverage leaderboard (worst-scored entities).
  const [worst, setWorst] = useState<VisibilityWorst[]>([]);
  const [worstType, setWorstType] = useState('all');
  const [coverageFailed, setCoverageFailed] = useState(false);
  const [coverageBusy, setCoverageBusy] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchMsg, setBatchMsg] = useState<string | null>(null);

  const loadWorst = useCallback(async () => {
    setCoverageBusy(true);
    const res = await callSearchIntelligence<VisibilityWorst[]>('visibility/worst', {
      searchParams: { entity_type: worstType === 'all' ? undefined : worstType, limit: '50' },
    });
    setCoverageFailed(!res.success);
    setWorst(res.success ? (res.data ?? []) : []);
    setCoverageBusy(false);
  }, [worstType]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    void loadWorst();
  }, [loadWorst]);

  const runBatch = async () => {
    setBatchBusy(true);
    setBatchMsg(null);
    const res = await callSearchIntelligence<{ scored: number }>('visibility/batch', {
      method: 'POST',
      body: { limit: 2000 },
    });
    setBatchBusy(false);
    if (!res.success) {
      setBatchMsg(res.error);
      return;
    }
    setBatchMsg(`Scored ${res.data?.scored ?? 0} entities.`);
    await loadWorst();
  };

  const recompute = async () => {
    if (!entityId) {
      setError('Entity id is required');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setDrift(null);
    const res = await callSearchIntelligence(`visibility/${entityType}/${entityId}/recompute`, {
      method: 'POST',
    });
    if (!res.success) {
      setError(res.error);
      setBusy(false);
      return;
    }
    try {
      const validated = assertVisibilityResult(res.data);
      const recomputed = recomputeVisibilityScore(validated);
      setResult(validated);
      setDrift(Math.abs(recomputed - validated.score));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'unexpected response shape');
    }
    setBusy(false);
  };

  const fetchExisting = async () => {
    if (!entityId) {
      setError('Entity id is required');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setDrift(null);
    const res = await callSearchIntelligence(`visibility/${entityType}/${entityId}`);
    if (!res.success) {
      setError(res.error);
      setBusy(false);
      return;
    }
    if (!res.data) {
      setError('No score on file. Click Recompute to generate one.');
      setBusy(false);
      return;
    }
    try {
      const stored = res.data as {
        score: number;
        breakdown: Record<string, unknown>;
        suggestions?: string[];
        computed_at: string;
      };
      const validated = assertVisibilityResult({
        entity_type: entityType,
        entity_id: entityId,
        score: stored.score,
        breakdown: stored.breakdown,
        suggestions: stored.suggestions ?? [],
        computed_at: stored.computed_at,
      });
      const recomputed = recomputeVisibilityScore(validated);
      setResult(validated);
      setDrift(Math.abs(recomputed - validated.score));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'unexpected response shape');
    }
    setBusy(false);
  };

  // Load a specific entity into the detail panel (from a leaderboard row click).
  const inspectEntity = async (type: string, id: string) => {
    setEntityType(type);
    setEntityId(id);
    setBusy(true);
    setError(null);
    setResult(null);
    setDrift(null);
    const res = await callSearchIntelligence(`visibility/${type}/${id}`);
    if (!res.success) {
      setError(res.error);
      setBusy(false);
      return;
    }
    try {
      const stored = res.data as {
        score: number;
        breakdown: Record<string, unknown>;
        suggestions?: string[];
        computed_at: string;
      };
      const validated = assertVisibilityResult({
        entity_type: type,
        entity_id: id,
        score: stored.score,
        breakdown: stored.breakdown,
        suggestions: stored.suggestions ?? [],
        computed_at: stored.computed_at,
      });
      setResult(validated);
      setDrift(Math.abs(recomputeVisibilityScore(validated) - validated.score));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'unexpected response shape');
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent>
          <div className="flex items-start justify-between gap-4 mb-2">
            <div>
              <h2 className="text-title font-semibold">Coverage — worst-scored entities</h2>
              <p className="text-sm text-muted-foreground">
                Least findable entities by visibility score. Click one to inspect. A nightly job
                scores the backlog; trigger a batch to score more now.
              </p>
            </div>
            <Button onClick={runBatch} disabled={batchBusy} variant="outline">
              {batchBusy ? 'Scoring…' : 'Score next 2,000'}
            </Button>
          </div>
          {batchMsg && <p className="text-sm text-muted-foreground mb-2">{batchMsg}</p>}
          <div className="flex items-center gap-2 mb-4 mt-2">
            <Select value={worstType} onValueChange={setWorstType}>
              <SelectTrigger className="w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {ENTITY_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {coverageBusy && worst.length === 0 ? (
            <AdminTextSkeleton lines={2} />
          ) : coverageFailed ? (
            <div role="alert">
              Could not load search scores.{' '}
              <button type="button" className="underline" onClick={() => void loadWorst()}>
                Retry
              </button>
            </div>
          ) : worst.length === 0 ? (
            <AdminEmpty noun="scores" description='Click "Score next 2,000" to populate.' />
          ) : (
            <div className="flex flex-col divide-y" style={{ borderColor: 'hsl(var(--border))' }}>
              {worst.map((w) => (
                <button
                  key={`${w.entity_type}:${w.entity_id}`}
                  type="button"
                  onClick={() => inspectEntity(w.entity_type, w.entity_id)}
                  className="flex items-center gap-2 py-2 text-left hover:bg-muted/50 rounded-element px-2 -mx-2"
                >
                  <span className="flex-1 truncate text-sm font-medium">
                    {!w.title?.trim() || w.title.trim() === '(untitled)'
                      ? w.entity_type + ' · ' + w.entity_id
                      : w.title}
                  </span>
                  <Badge variant="outline">{w.entity_type}</Badge>
                  <span
                    className="text-sm min-w-[44px] text-right"
                    style={{
                      fontFeatureSettings: '"tnum"',
                      color: w.score < 0.4 ? 'hsl(var(--destructive))' : undefined,
                    }}
                  >
                    {Math.round(w.score * 100)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <h2 className="text-title font-semibold mb-2">Search Visibility Score</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Inspects an entity's tag completeness, geo, image quality, dates, text, synonym
            coverage, and query history. Returns a 0..1 score with axis breakdown and concrete
            suggestions.
          </p>
          <div className="flex flex-col md:flex-row gap-4 md:items-end mt-4">
            <div className="flex flex-col gap-2 min-w-[200px]">
              <Label>Entity type</Label>
              <Select value={entityType} onValueChange={setEntityType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ENTITY_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2 flex-1">
              <Label>Entity id (uuid)</Label>
              <Input value={entityId} onChange={(e) => setEntityId(e.target.value)} />
            </div>
            <Button onClick={fetchExisting} disabled={busy || !entityId} variant="outline">
              Fetch stored
            </Button>
            <Button onClick={recompute} disabled={busy || !entityId}>
              {busy ? 'Computing…' : 'Recompute'}
            </Button>
          </div>
          {error && <p className="text-destructive mt-4">{error}</p>}
        </CardContent>
      </Card>

      {result && (
        <>
          <Card>
            <CardContent>
              <div className="flex flex-col md:flex-row gap-6 md:items-center">
                <div className="min-w-[160px]">
                  <span className="text-xs text-muted-foreground block">Total score</span>
                  {/* A <p>, not an <h3>: this is a stat FIGURE, and a heading
                      that contains only a number puts a meaningless entry in the
                      document outline that screen-reader heading navigation then
                      has to step through. text-headline is the house stat figure
                      (AdminStatTile renders the same). */}
                  <p className="text-headline tabular-nums">
                    {Math.round(result.score * 100)}
                    <span className="text-title text-muted-foreground">/100</span>
                  </p>
                  <Badge
                    variant={
                      scoreLabel(result.score) === 'high'
                        ? 'default'
                        : scoreLabel(result.score) === 'medium'
                          ? 'secondary'
                          : 'destructive'
                    }
                  >
                    {scoreLabel(result.score)}
                  </Badge>
                </div>
                <div className="flex-1">
                  <span className="text-xs text-muted-foreground block">Computed at</span>
                  <p className="text-sm">{new Date(result.computed_at).toLocaleString()}</p>
                  {drift != null && drift > 0.01 && (
                    <span className="text-xs" style={{ color: 'hsl(var(--warning))' }}>
                      score drift detected: stored {result.score.toFixed(3)} vs. sum-of-axes{' '}
                      {(result.score - drift).toFixed(3)}
                    </span>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <h2 className="text-title font-semibold mb-2">Axis breakdown</h2>
              <div className="flex flex-col gap-4">
                {VISIBILITY_AXES.map((axis) => {
                  const a = result.breakdown[axis];
                  return (
                    <div key={axis} className="flex gap-4">
                      <span className="text-sm font-medium min-w-[100px]">{AXIS_LABEL[axis]}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-4">
                          <ScoreBar score={a.score} />
                          <span className="text-xs text-muted-foreground min-w-[70px]">
                            weight {(a.weight * 100).toFixed(0)}%
                          </span>
                        </div>
                        {a.notes.length > 0 && (
                          <span className="text-xs text-muted-foreground block mt-1">
                            {a.notes.join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {result.suggestions.length > 0 && (
            <Card>
              <CardContent>
                <h2 className="text-title font-semibold mb-2">Suggestions</h2>
                <ul className="m-0 pl-6 list-disc">
                  {result.suggestions.map((s, i) => (
                    <li key={i}>
                      <p className="text-sm">{s}</p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
