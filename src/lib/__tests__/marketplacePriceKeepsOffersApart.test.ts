import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(DIR).find((f) => f.endsWith('_marketplace_price_keeps_offers_apart.sql'))!;
const sql = readFileSync(join(DIR, file), 'utf8').replace(/^\s*--.*$/gm, '');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const rule = statements.slice(
  statements.indexOf('select coalesce('),
  statements.indexOf('$function$;'),
);

describe('marketplace offers with one title and two prices', () => {
  it('needs the same currency, another price and another product page', () => {
    expect(rule).toContain('upper(btrim(p_currency_a)) = upper(btrim(p_currency_b))');
    expect(rule).toContain('and p_price_a <> p_price_b');
    expect(rule).toContain(
      'and api_private.marketplace_url_key(p_url_a) <> api_private.marketplace_url_key(p_url_b)',
    );
  });

  it('treats missing data as no difference', () => {
    expect(rule).toMatch(/,\s*false\)\s*$/);
  });

  it('is applied by every check that merges or suggests same-title offers', () => {
    expect(statements.match(/and not api_private\.marketplace_offers_differ\(/g)).toHaveLength(3);
    for (const fn of [
      'api_private.run_dedup_truth_sweep(text,text,integer)',
      'api_private.find_marketplace_fuzzy_duplicate_clusters(integer)',
      'public.run_marketplace_dedup_sweep()',
    ]) {
      expect(statements).toContain(`'${fn}'`);
    }
    expect(statements).toContain('execute replace(v_src, r.v_from, r.v_to);');
  });

  it('writes no listing and switches no automation on', () => {
    expect(statements).not.toMatch(/\b(update|insert into|delete from)\b/i);
    expect(statements).not.toMatch(/cron\.schedule|enabled\s*=/i);
  });
});
