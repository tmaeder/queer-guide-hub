import { useRelevance } from '@/components/cms/useRelevance';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Gauge, RotateCcw, Check, CornerDownRight } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  decideQuality,
  loadQuality,
  runQuality,
  qualityLabels,
  qualityPausedMessage,
  openQualityStates,
} from '@/lib/cms/quality';
import { QualityCaseLinks } from './QualityCaseLinks';
import { getContentType } from '@/config/contentTypeRegistry';
import { applyAIResult, applySuggestion } from '@/lib/cms/applyAIResult';

interface QualityPanelProps {
  contentType: string;
  recordId: string | null;
  dirty?: boolean;
  savedRecord?: Record<string, unknown>;
  onApplyField: (field: string, value: unknown) => void;
  onJumpToField: (field: string) => void;
  /** Auto-run quality_review when the record opens (cockpit mode). */
  autoRun?: boolean;
}

/** Severity → monochrome foreground opacity (design system: no chromatic status). */
const SEVERITY_OPACITY: Record<string, number> = { high: 1, medium: 0.55, low: 0.3 };

export function QualityPanel({
  contentType,
  recordId,
  dirty,
  savedRecord,
  onApplyField,
  onJumpToField,
  autoRun,
}: QualityPanelProps) {
  const config = getContentType(contentType);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixed, setFixed] = useState<Set<string>>(new Set());
  const client = useQueryClient();
  const table = config?.tableName;
  const query = useQuery({
    queryKey: ['cms-quality', table, recordId, savedRecord?.updated_at],
    queryFn: () => loadQuality(table!, recordId!),
    enabled: Boolean(table && recordId && recordId !== 'new'),
    refetchInterval: (q) => (q.state.data?.state === 'pending' ? 5000 : 30000),
    retry: false,
  });
  const relevance = useRelevance([
    { contentType: table ?? contentType, id: recordId ?? '', updatedAt: query.data?.version },
  ]);
  const row = query.data;
  const result = row?.output;
  const run = useCallback(
    async (decision?: 'approved' | 'changes_requested') => {
      if (!row || dirty) return;
      setLoading(true);
      setError(null);
      try {
        if (decision) await decideQuality(row, decision);
        else await runQuality(row);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Quality check failed');
      } finally {
        await client.invalidateQueries({ queryKey: ['cms-quality'] });
        setLoading(false);
      }
    },
    [row, dirty, client],
  );
  const lastRun = useRef<string | null>(null);
  useEffect(() => {
    if (!autoRun || dirty || row?.state !== 'pending' || lastRun.current === row.version) return;
    lastRun.current = row.version;
    void run();
  }, [autoRun, dirty, row, run]);
  const [seenVersion, setSeenVersion] = useState(row?.version);
  if (seenVersion !== row?.version) {
    setSeenVersion(row?.version);
    setFixed(new Set());
    setError(null);
  }
  const suggestionFor = useCallback(
    (field: string) => result?.suggestions?.find((s) => s.field === field),
    [result],
  );

  const handleFix = useCallback(
    (field: string, value: unknown) => {
      if (!config) return;
      if (applySuggestion(config, field, value, onApplyField)) {
        setFixed((prev) => new Set(prev).add(field));
      } else {
        setError(`Couldn't apply fix for "${field}" (not writable or invalid).`);
      }
    },
    [config, onApplyField],
  );

  const handleApplyAll = useCallback(() => {
    if (!config || !result) return;
    const res = applyAIResult(config, 'quality_review', result, onApplyField);
    if (res.error) {
      setError(res.error);
    } else {
      setFixed((prev) => {
        const next = new Set(prev);
        res.fields.forEach((f) => next.add(f));
        return next;
      });
    }
  }, [config, result, onApplyField]);

  if (!recordId || recordId === 'new') {
    return (
      <p className="text-sm text-muted-foreground">Save the item first to run a quality review.</p>
    );
  }

  const score = result?.quality_score;
  const issues = result?.issues ?? [];
  const hasSuggestions = (result?.suggestions?.length ?? 0) > 0;

  return (
    <div className="flex flex-col gap-2">
      {recordId && relevance(table ?? contentType, recordId)}
      {/* Score + run control */}
      <div className="flex items-center gap-2">
        {typeof score === 'number' ? (
          <div className="flex items-center gap-2 flex-1">
            <span className="text-headline font-bold tabular-nums">{score}</span>
            <span className="text-xs text-muted-foreground">/ 100</span>
            <div className="relative h-1.5 flex-1 bg-border rounded-full overflow-hidden">
              <div
                className="h-1.5 transition-all"
                style={{
                  width: `${Math.max(0, Math.min(100, score))}%`,
                  backgroundColor:
                    score >= 80
                      ? 'hsl(var(--foreground))'
                      : score >= 50
                        ? 'hsl(var(--foreground) / 0.55)'
                        : 'hsl(var(--destructive))',
                }}
              />
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground flex-1">
            {query.isError
              ? 'Could not load Quality'
              : loading || query.isLoading
                ? 'Checking…'
                : row
                  ? qualityLabels[row.state]
                  : 'Unavailable'}
          </p>
        )}
        <Button
          size="sm"
          variant={result ? 'outline' : 'default'}
          disabled={loading || query.isFetching || dirty}
          onClick={() => (row && !result ? void run() : void query.refetch())}
          className="text-xs font-semibold gap-1 shrink-0"
        >
          {loading ? (
            <TrackLoader size={12} />
          ) : result ? (
            <RotateCcw size={12} />
          ) : (
            <Gauge size={12} />
          )}
          {loading ? 'Running…' : result || !row ? 'Refresh' : 'Check now'}
        </Button>
      </div>

      {error && !(result && error === qualityPausedMessage) && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {dirty && <p className="text-xs">Showing saved version. Save changes to check again.</p>}
      {row && (
        <div className="space-y-1 text-xs">
          {result && <strong>{qualityLabels[row.state]}</strong>}
          {row.checked_at && <p>Last checked {new Date(row.checked_at).toLocaleString()}</p>}
          <p>Critical issues {issues.filter((i) => i.severity === 'high').length}</p>
          <p>
            Human review ·{' '}
            {row.decided_at
              ? (row.state === 'ready' ? 'Approved by reviewer' : qualityLabels[row.state]) +
                ' · ' +
                new Date(row.decided_at).toLocaleString()
              : 'No decision'}
          </p>
          <QualityCaseLinks row={row} />
          {!!row.cases?.length && <p>Quality decisions leave these tasks open.</p>}
          {(openQualityStates.includes(row.state) || !!row.cases?.length) && (
            <a
              className="underline"
              target="_blank"
              rel="noopener noreferrer"
              href="/admin?queue=cms-quality"
            >
              Open in quality queue
            </a>
          )}
          {row.state === 'review' && (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" disabled={dirty || loading} onClick={() => void run('approved')}>
                Approve quality
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={dirty || loading}
                onClick={() => void run('changes_requested')}
              >
                Request changes
              </Button>
            </div>
          )}
          {row.state === 'blocked' && <p>Correct the issues and save before publishing.</p>}
        </div>
      )}
      {/* Apply all */}
      {hasSuggestions && (
        <Button
          size="sm"
          onClick={handleApplyAll}
          className="text-xs font-semibold gap-1 self-start"
        >
          <Check size={12} />
          Apply all safe fixes
        </Button>
      )}

      {/* Issues */}
      {result && issues.length === 0 && (
        <p className="text-sm text-muted-foreground">No issues flagged.</p>
      )}
      {issues.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {issues.map((issue, i) => {
            const sug = suggestionFor(issue.field);
            const isFixed = fixed.has(issue.field);
            return (
              <div
                key={`${issue.field}-${i}`}
                className="rounded-element bg-muted p-2 flex flex-col gap-1"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: `hsl(var(--foreground) / ${SEVERITY_OPACITY[issue.severity] ?? 0.55})`,
                    }}
                    aria-label={issue.severity}
                  />
                  <button
                    type="button"
                    onClick={() => onJumpToField(issue.field)}
                    className="text-xs font-semibold hover:underline flex items-center gap-0.5"
                  >
                    <CornerDownRight size={11} className="text-muted-foreground" />
                    {issue.field}
                  </button>
                  {isFixed && (
                    <Badge variant="secondary" className="ml-auto h-[18px] text-2xs">
                      fixed
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{issue.message}</p>
                {sug && !isFixed && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleFix(sug.field, sug.value)}
                    className="text-xs font-semibold gap-1 self-start h-7"
                  >
                    <Check size={11} />
                    Fix
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
