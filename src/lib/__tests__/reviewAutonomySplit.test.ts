import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991798049644_review_autonomy_split_news.sql',
  'utf8',
).replace(/^\s*--.*$/gm, '');
const schedule = (job: string) => {
  const m = sql.match(new RegExp(`cron\\.schedule\\('${job}', '([^']+)',\\s*'([^;]*;[^']*)'`));
  return m ? { when: m[1], cmd: m[2] } : null;
};

describe('review_autonomy split', () => {
  it('runs the main pass alone at batch 40 under 110 s', () => {
    const s = schedule('review_autonomy');
    expect(s?.cmd).toContain('run_review_autonomy(40,false)');
    expect(s?.cmd).not.toContain('run_review_autonomy_news');
    expect(s?.cmd).toContain("statement_timeout=''110s''");
  });

  it('gives the news pass its own job and timeout', () => {
    const s = schedule('review_autonomy_news');
    expect(s?.cmd).toContain('run_review_autonomy_news(500,false)');
    expect(s?.cmd).toContain("statement_timeout=''110s''");
  });
});
