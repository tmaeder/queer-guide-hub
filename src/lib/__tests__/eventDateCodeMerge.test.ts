import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadParser } from '../../../scripts/check-migration-sql.mjs';

const raw = readFileSync('supabase/migrations/99991797107904_event_date_code_merge.sql', 'utf8');

describe('event date code migration', () => {
  let db: PGlite;
  let applyMigration: () => Promise<void>;

  beforeAll(async () => {
    db = await PGlite.create();
    await db.exec(`
      create table public.ingestion_staging(id int primary key, ai_validation_status text,
        ai_validation_result jsonb, normalized_data jsonb);
      create table public.pipeline_explanations(key text primary key, active boolean, updated_at timestamptz);
      insert into public.ingestion_staging values
        (1,'rejected','{"errors":["E_OTHER","E_START_DATE_MISSING","E_MISSING_START_DATE","E_DATE_ORDER_INVALID","E_END_BEFORE_START","E_OTHER"],"score":17}',
         '{"metadata":{"source_contract":{"errors":["E_START_DATE_MISSING","E_MISSING_START_DATE"],"version":1},"marker":"keep"}}'),
        (2,'rejected','{"errors":["E_INVALID_END_DATE"]}',
         '{"metadata":{"source_contract":{"errors":["E_END_DATE_INVALID","E_INVALID_END_DATE"]}}}'),
        (3,'approved','{"errors":[]}', '{"keep":true}');
      insert into public.pipeline_explanations(key,active) select 'pipeline-validate:'||code,true
        from unnest(array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID',
          'E_MISSING_START_DATE','E_INVALID_START_DATE','E_INVALID_END_DATE','E_END_BEFORE_START']) code;
    `);
    const parse = await loadParser();
    const ast = (await parse(raw)) as { stmts: { stmt_location?: number; stmt_len?: number }[] };
    const bytes = new TextEncoder().encode(raw);
    applyMigration = async () => {
      for (const statement of ast.stmts) {
        const start = statement.stmt_location ?? 0;
        const end = statement.stmt_len ? start + statement.stmt_len : bytes.length;
        await db.exec(new TextDecoder().decode(bytes.subarray(start, end)));
      }
    };
    await applyMigration();
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it('survives statement-by-statement execution and keeps error order and metadata', async () => {
    const { rows } =
      await db.query(`select ai_validation_status,ai_validation_result,normalized_data
      from public.ingestion_staging where id=1`);
    expect(rows).toEqual([
      {
        ai_validation_status: 'rejected',
        ai_validation_result: {
          errors: ['E_OTHER', 'E_MISSING_START_DATE', 'E_END_BEFORE_START'],
          score: 17,
        },
        normalized_data: {
          metadata: {
            source_contract: { errors: ['E_MISSING_START_DATE'], version: 1 },
            marker: 'keep',
          },
        },
      },
    ]);
  });

  it('handles contract-only aliases and leaves unrelated rows untouched', async () => {
    const { rows } = await db.query(
      `select normalized_data from public.ingestion_staging order by id`,
    );
    expect(rows[1]).toEqual({
      normalized_data: { metadata: { source_contract: { errors: ['E_INVALID_END_DATE'] } } },
    });
    expect(rows[2]).toEqual({ normalized_data: { keep: true } });
    const { rows: counts } = await db.query(
      `select active,count(*)::int n from public.pipeline_explanations group by active order by active`,
    );
    expect(counts).toEqual([
      { active: false, n: 4 },
      { active: true, n: 4 },
    ]);
  });

  it('can run again after the temporary tables were cleaned up', async () => {
    const before = await db.query('select * from public.ingestion_staging order by id');
    await applyMigration();
    expect((await db.query('select * from public.ingestion_staging order by id')).rows).toEqual(
      before.rows,
    );
  });
});
