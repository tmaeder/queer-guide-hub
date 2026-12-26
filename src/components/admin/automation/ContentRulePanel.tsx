/** Volume alarm and test runs of one content rule, inside the automation's side panel. */
import { useState } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import { FlaskConical } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  useContentRuleRuns,
  useSetContentRule,
  type ContentRule,
  type ContentRuleAction,
  type ContentRuleRun,
} from '@/hooks/useContentRules';

const ago = (iso: string) => formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
const n = (value: number) => value.toLocaleString('en');

function RunResult({ run }: { run: ContentRuleRun }) {
  if (run.kind === 'failed')
    return (
      <p className="m-0 break-words text-13 text-destructive">
        Test run {ago(run.started_at)} failed: {run.error}
      </p>
    );
  return (
    <div className="flex flex-col gap-2 text-13">
      <p className="m-0">
        <strong>
          {run.kind === 'halted'
            ? `Stopped ${ago(run.started_at)}: wanted to change ${n(run.records)} records, ${n(run.day_total ?? 0)} within 24 hours. Limit ${n(run.day_limit ?? 0)}.`
            : `Test run ${ago(run.started_at)}: would change ${n(run.records)} record${run.records === 1 ? '' : 's'}.`}
        </strong>{' '}
        Nothing was changed.
      </p>
      {Object.keys(run.fields).length > 0 && (
        <p className="m-0 text-xs2 text-muted-foreground">
          {Object.entries(run.fields)
            .sort((a, b) => b[1] - a[1])
            .map(([field, count]) => `${field} ${n(count)}`)
            .join(' · ')}
        </p>
      )}
      {!!run.sample?.length && (
        <details open={run.kind === 'halted'}>
          <summary className="cursor-pointer select-none font-medium">
            {run.sample.length} example{run.sample.length === 1 ? '' : 's'}
          </summary>
          <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
            {run.sample.map((s, i) => (
              <li key={`${s.source_id}:${i}`} className="rounded-element bg-muted p-2">
                <p className="m-0 break-words font-medium">
                  {s.label ?? s.source_id}{' '}
                  <span className="font-normal text-muted-foreground">
                    {s.source_table}
                    {s.op === 'I' && ' · new record'}
                    {s.op === 'D' && ' · deleted'}
                  </span>
                </p>
                {Object.entries(s.changes ?? {}).map(([field, c]) => (
                  <p key={field} className="m-0 break-words text-xs2">
                    {field}: <del>{c.from ?? 'empty'}</del> → {c.to ?? 'empty'}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function ContentRulePanel({ rule }: { rule: ContentRule }) {
  const runs = useContentRuleRuns(rule);
  const set = useSetContentRule();
  const [limit, setLimit] = useState(rule.max_per_day?.toString() ?? '');
  const act = (action: ContentRuleAction, done: string, maxPerDay?: number | null) =>
    set.mutate(
      { slug: rule.slug, action, maxPerDay },
      { onSuccess: () => toast.success(done), onError: (e) => toast.error(e.message) },
    );
  const halted = rule.mode === 'halted';
  const waiting = !!rule.preview_requested_at;
  const parsed = limit.trim() === '' ? null : Number(limit);
  const limitValid = parsed === null || (Number.isInteger(parsed) && parsed > 0);

  return (
    <section className="flex flex-col gap-4 rounded-container bg-card p-4 shadow-soft">
      <div>
        <h3 className="m-0 mb-1 text-15 font-bold">Volume alarm</h3>
        <p className={`m-0 text-13 ${halted ? 'font-bold text-destructive' : ''}`}>
          {halted
            ? 'Stopped. This rule wanted to change unusually many records and waits for your decision.'
            : rule.mode === 'preview'
              ? 'Test mode. This rule runs, but its changes are not saved.'
              : `${n(rule.day_total)} records changed in 24 hours. The rule stops above ${n(rule.day_limit)}.`}
        </p>
        {rule.learning && !halted && (
          <p className="m-0 text-xs2 text-muted-foreground">
            First week: a fixed limit applies until there is a normal volume to compare with.
          </p>
        )}
        {!halted && rule.allowed_until && new Date(rule.allowed_until) > new Date() && (
          <p className="m-0 text-xs2 text-muted-foreground">
            You allowed any volume. The limit applies again{' '}
            {formatDistanceToNowStrict(new Date(rule.allowed_until), { addSuffix: true })}.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={set.isPending || waiting}
          onClick={() => act('test', 'Test run requested. The result appears here.')}
        >
          <FlaskConical size={14} aria-hidden="true" />{' '}
          {waiting ? 'Test run starts within a minute' : 'Show what it would change'}
        </Button>
        {rule.mode !== 'live' && (
          <Button
            size="sm"
            disabled={set.isPending}
            onClick={() =>
              act(
                'live',
                halted
                  ? 'Allowed. The rule applies its changes; no limit for 24 hours.'
                  : 'The rule saves its changes again.',
              )
            }
          >
            {halted ? 'Allow these changes' : 'Save its changes'}
          </Button>
        )}
        {rule.mode !== 'preview' && (
          <Button
            variant="outline"
            size="sm"
            disabled={set.isPending}
            onClick={() => act('preview', 'Test mode is on. Nothing is saved.')}
          >
            Test mode only
          </Button>
        )}
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (limitValid) act('limit', 'Limit saved.', parsed);
        }}
      >
        <label className="flex flex-col gap-1 text-xs2" htmlFor="content-rule-limit">
          Own daily limit (empty = automatic)
          <Input
            id="content-rule-limit"
            inputMode="numeric"
            value={limit}
            aria-invalid={!limitValid}
            onChange={(e) => setLimit(e.target.value)}
            className="w-32"
          />
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={set.isPending || !limitValid}>
          Save limit
        </Button>
      </form>

      {runs.isError && (
        <p role="alert" className="m-0 text-13 text-destructive">
          Could not load test runs: {runs.error.message}
        </p>
      )}
      {runs.data?.[0] && <RunResult run={runs.data[0]} />}
    </section>
  );
}
