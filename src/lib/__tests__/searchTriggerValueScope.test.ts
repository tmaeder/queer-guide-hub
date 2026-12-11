/**
 * Guards migration 99991796977639 (value-scoped search triggers on
 * news_articles, venues, personalities) and the health-check sentinel from
 * 99991796977641.
 *
 * The migration's own postconditions run once, at apply time, against the live
 * database. This test runs on every PR, so an indexer that starts reading a
 * new column in a later migration fails here unless the trigger compares it.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  replicationSlotProblems,
  searchTriggerScopeProblems,
  SLOT_FAIL_BYTES,
  SLOT_WARN_BYTES,
} from '../../../scripts/lib/db-load-signals.mjs';

const ROOT = join(__dirname, '..', '..', '..');
const MIG_DIR = join(ROOT, 'supabase', 'migrations');
const MIGRATION = '99991796977639_search_trigger_value_scope_news_venues_personalities.sql';
const SIGNALS_MIGRATION = '99991796977641_replication_slot_and_search_trigger_signals.sql';

/** Drop `--` comments: the header quotes `UPDATE OF` and column names. */
function stripComments(sql: string): string {
  return sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

const sql = stripComments(readFileSync(join(MIG_DIR, MIGRATION), 'utf8'));
const swap = sql.slice(sql.indexOf('do $swap$'), sql.indexOf('$swap$;') + 7);

/** The dollar-quoted body of the newest migration that defines `fn`. */
function latestFunctionBody(fn: string): string {
  const files = readdirSync(MIG_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const header = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+(public\\.)?${fn}\\s*\\(`,
    'gi',
  );
  for (let i = files.length - 1; i >= 0; i--) {
    const src = readFileSync(join(MIG_DIR, files[i]), 'utf8');
    let last = -1;
    for (let m = header.exec(src); m; m = header.exec(src)) last = m.index;
    header.lastIndex = 0;
    if (last < 0) continue;
    const open = /\bas\s+(\$[a-z_]*\$)/i.exec(src.slice(last));
    if (!open) continue;
    const start = last + open.index + open[0].length;
    const end = src.indexOf(open[1], start);
    return src.slice(start, end);
  }
  throw new Error(`no migration defines ${fn}`);
}

function columnsRead(body: string, alias: string): string[] {
  const re = new RegExp(`\\b${alias}\\.([a-z_][a-z0-9_]*)`, 'g');
  return [...new Set([...body.matchAll(re)].map((m) => m[1]))].filter((c) => c !== 'id').sort();
}

/** The CREATE TRIGGER statement for `<name>`, up to its semicolon. */
function triggerStatement(name: string): string {
  const at = swap.indexOf(`create trigger ${name}\n`);
  expect(at, `create trigger ${name} not found`).toBeGreaterThan(-1);
  return swap.slice(at, swap.indexOf(';', at));
}

const TABLES = [
  {
    table: 'news_articles',
    trg: 'trg_search_documents_news',
    fn: 'search_documents_index_news',
    alias: 'n',
    min: 10,
  },
  {
    table: 'venues',
    trg: 'trg_search_documents_venue',
    fn: 'search_documents_index_venues',
    alias: 'v',
    min: 15,
  },
  {
    table: 'personalities',
    trg: 'trg_search_documents_personality',
    fn: 'search_documents_index_personalities',
    alias: 'p',
    min: 12,
  },
] as const;

describe('value-scoped search triggers (99991796977639)', () => {
  for (const t of TABLES) {
    describe(t.table, () => {
      const upd = triggerStatement(`${t.trg}_upd`);

      it('drops the unscoped trigger', () => {
        expect(swap).toMatch(
          new RegExp(`drop trigger if exists ${t.trg}\\s+on public\\.${t.table};`),
        );
      });

      it('UPDATE trigger is WHEN-only, with no UPDATE OF column list', () => {
        expect(upd).toMatch(new RegExp(`after update on public\\.${t.table}\\s`));
        expect(upd).not.toMatch(/after update of/i);
        expect(upd).toMatch(/\bwhen \(/);
      });

      it('compares every column the newest indexer definition reads', () => {
        const cols = columnsRead(latestFunctionBody(t.fn), t.alias);
        // Positive control: an empty column set would make the loop below vacuous.
        expect(cols.length).toBeGreaterThanOrEqual(t.min);
        for (const c of cols) {
          expect(upd, `${t.table}.${c} is read by ${t.fn} but not compared`).toMatch(
            new RegExp(`old\\.${c}\\s+is distinct from new\\.${c}\\b`),
          );
        }
      });

      it('compares nothing but old-vs-new column pairs', () => {
        const when = upd.slice(upd.indexOf('when ('), upd.indexOf('execute function')).trim();
        expect(when).not.toMatch(/\b(true|false)\b/i);
        const terms = when.replace(/^when \(|\)$/g, '').split(/\bor\b/);
        expect(terms.length).toBeGreaterThanOrEqual(t.min);
        for (const term of terms) {
          expect(term.trim()).toMatch(/^old\.([a-z0-9_]+)\s+is distinct from new\.\1$/);
        }
      });

      it('INSERT and DELETE triggers stay unconditional', () => {
        for (const kind of ['ins', 'del']) {
          const stmt = triggerStatement(`${t.trg}_${kind}`);
          expect(stmt).not.toMatch(/\bwhen\b/i);
          expect(stmt).toContain(`execute function search_documents_sync(`);
        }
      });
    });
  }

  it('venues compares safety_gated (mirrored onto search_documents)', () => {
    expect(triggerStatement('trg_search_documents_venue_upd')).toMatch(
      /old\.safety_gated\s+is distinct from new\.safety_gated/,
    );
  });

  it('every swap retries on lock_not_available rather than queueing', () => {
    expect(swap.match(/set local lock_timeout = '2s'/g)).toHaveLength(3);
    expect(swap.match(/exception when lock_not_available then/g)).toHaveLength(3);
  });

  it('the postconditions raise, and the coverage check has a floor', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(/if cardinality\(v_missing\) > 0 then\s+raise exception 'P4 failed/);
    expect(verify).toMatch(/if v_refs < r\.min_refs then\s+raise exception 'P4b failed/);
    expect(verify).toMatch(/\[a-z_\]\[a-z0-9_\]\*/); // digits: title_i18n must not read as title_i
  });
});

describe('sentinels (99991796977641)', () => {
  const sig = stripComments(readFileSync(join(MIG_DIR, SIGNALS_MIGRATION), 'utf8'));

  it('both functions are service_role only', () => {
    for (const fn of ['replication_slot_signals', 'search_trigger_scope_signals']) {
      expect(sig).toContain(`revoke all on function public.${fn}()`);
      expect(sig).toMatch(
        new RegExp(`grant execute on function public\\.${fn}\\(\\)\\s+to service_role;`),
      );
      expect(sig).not.toMatch(
        new RegExp(
          `grant execute on function public\\.${fn}\\(\\)\\s+to [^;]*(anon|authenticated)`,
        ),
      );
    }
  });

  it('the scope sentinel covers all six value-scoped search triggers', () => {
    for (const trg of [
      'trg_search_documents_organization_upd',
      'trg_search_documents_event_upd',
      'trg_search_documents_marketplace_upd',
      'trg_search_documents_news_upd',
      'trg_search_documents_venue_upd',
      'trg_search_documents_personality_upd',
    ]) {
      expect(sig).toContain(`'${trg}'`);
    }
  });

  it('is wired into the health check before its terminal exit', () => {
    const health = readFileSync(join(ROOT, 'scripts', 'check-pipeline-health.mjs'), 'utf8');
    const call = health.indexOf("['search_trigger_scope_signals', searchTriggerScopeProblems]");
    const exit = health.lastIndexOf('process.exit(1)');
    expect(call).toBeGreaterThan(-1);
    expect(health.indexOf("['replication_slot_signals', replicationSlotProblems]")).toBeGreaterThan(
      -1,
    );
    expect(call).toBeLessThan(exit);
    expect(health.slice(exit - 300, exit)).toContain('if (FAILED)');
  });
});

describe('replicationSlotProblems', () => {
  const slot = (over: Record<string, unknown> = {}) => ({
    slot_name: 's1',
    active: true,
    wal_status: 'reserved',
    retained_bytes: 22_536,
    ...over,
  });

  it('passes healthy slots', () => {
    expect(replicationSlotProblems({ probe_ok: true, slots: [slot()] })).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it('fails a missing or broken probe', () => {
    expect(replicationSlotProblems(null).errors).toHaveLength(1);
    expect(replicationSlotProblems({ probe_ok: false, slots: [] }).errors).toHaveLength(1);
    expect(replicationSlotProblems({ probe_ok: true }).errors).toHaveLength(1);
  });

  it('warns at the warn threshold and fails at the fail threshold', () => {
    const warn = replicationSlotProblems({
      probe_ok: true,
      slots: [slot({ retained_bytes: SLOT_WARN_BYTES })],
    });
    expect(warn.errors).toEqual([]);
    expect(warn.warnings).toHaveLength(1);
    const fail = replicationSlotProblems({
      probe_ok: true,
      slots: [slot({ retained_bytes: SLOT_FAIL_BYTES })],
    });
    expect(fail.errors).toHaveLength(1);
  });

  it('fails a lost or unreserved slot and one with no retained_bytes', () => {
    expect(
      replicationSlotProblems({ probe_ok: true, slots: [slot({ wal_status: 'lost' })] }).errors,
    ).toHaveLength(1);
    expect(
      replicationSlotProblems({ probe_ok: true, slots: [slot({ wal_status: 'unreserved' })] })
        .errors,
    ).toHaveLength(1);
    expect(
      replicationSlotProblems({ probe_ok: true, slots: [slot({ retained_bytes: null })] }).errors,
    ).toHaveLength(1);
  });

  it('warns on an inactive slot', () => {
    expect(
      replicationSlotProblems({ probe_ok: true, slots: [slot({ active: false })] }).warnings,
    ).toHaveLength(1);
  });
});

describe('searchTriggerScopeProblems', () => {
  const tables = (n: number, over: Record<string, unknown> = {}) =>
    Array.from({ length: n }, (_, i) => ({
      table: `t${i}`,
      trigger_present: true,
      indexer_present: true,
      missing: [],
      ...over,
    }));

  it('passes when all six are checked and none has gaps', () => {
    expect(
      searchTriggerScopeProblems({ probe_ok: true, triggers_checked: 6, tables: tables(6) }),
    ).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it('fails a broken probe', () => {
    expect(searchTriggerScopeProblems(undefined).errors).toHaveLength(1);
    expect(searchTriggerScopeProblems({ probe_ok: true, triggers_checked: 6 }).errors).toHaveLength(
      1,
    );
  });

  it('fails a column the trigger does not compare', () => {
    const r = searchTriggerScopeProblems({
      probe_ok: true,
      triggers_checked: 6,
      tables: [
        ...tables(5),
        { table: 'venues', trigger_present: true, indexer_present: true, missing: ['city'] },
      ],
    });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toContain('city');
  });

  it('fails a missing trigger and too few checked', () => {
    const r = searchTriggerScopeProblems({
      probe_ok: true,
      triggers_checked: 5,
      tables: [
        ...tables(5),
        { table: 'news_articles', trigger_present: false, indexer_present: true },
      ],
    });
    expect(r.errors).toHaveLength(2);
  });
});
