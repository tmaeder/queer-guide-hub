import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991796985423_nearby_map_points_rpc.sql. The RPC is SECURITY DEFINER
 * so the coordinate index works for anon, which means it must apply the
 * venues/events SELECT policies itself. Dropping any rule here would show
 * safety-gated places, or cruising venues, to signed-out visitors.
 */

const ROOT = join(__dirname, '../../..');
const raw = (() => {
  const dir = join(ROOT, 'supabase/migrations');
  const f = readdirSync(dir).find((n) => n.startsWith('99991796985423'));
  if (!f) throw new Error('migration missing');
  return readFileSync(join(dir, f), 'utf8');
})();
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const fn = sql.slice(
  sql.indexOf('create or replace function public.nearby_map_points'),
  sql.indexOf('$$;'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('nearby_map_points RPC', () => {
  it('is SECURITY DEFINER with an empty search_path', () => {
    expect(fn).toMatch(/security definer\s+set search_path = ''/);
  });

  it('applies the venue policies: safety gate and anon cruising restriction', () => {
    const v = fn.slice(fn.indexOf('v as ('), fn.indexOf('e as ('));
    expect(v).toContain('(not v.safety_gated or b.signed_in)');
    expect(v).toContain("(b.signed_in or v.category is distinct from 'cruising')");
  });

  it('applies the event policy and the hook filters', () => {
    const e = fn.slice(fn.indexOf('e as ('));
    expect(e).toContain('(not e.safety_gated or b.signed_in)');
    expect(e).toContain("e.status = 'active'");
    expect(e).toContain(
      "(e.end_date >= now() or (e.end_date is null and e.start_date >= now() - interval '12 hours'))",
    );
  });

  it('derives signed-in from auth.uid() and caps radius and row count', () => {
    expect(fn).toContain('(select auth.uid()) is not null as signed_in');
    expect(fn).toMatch(/least\(greatest\(coalesce\(p_per_type, 40\), 1\), 100\)/);
    expect(fn).toMatch(/least\(greatest\(coalesce\(p_radius_km, 3\), 0\.1\), 25\)/);
  });

  it('casts the box bounds to numeric so the coordinate index is usable', () => {
    for (const b of ['min_lat', 'max_lat', 'min_lng', 'max_lng']) {
      expect(fn).toMatch(new RegExp(`\\)::numeric as ${b}`));
    }
  });

  it('is executable by anon and authenticated but not PUBLIC', () => {
    expect(sql).toMatch(/revoke all on function public\.nearby_map_points\([^)]*\) from public;/);
    expect(sql).toMatch(
      /grant execute on function public\.nearby_map_points\([^)]*\) to anon, authenticated;/,
    );
  });

  it('verifies parity with anon RLS and raises on drift', () => {
    expect(verify).toContain('set local role anon;');
    // db push SET ROLEs from a login role, so `reset role` would land on a role
    // with no access to schema public and abort the push (2026-12-11).
    expect(verify).not.toMatch(/\breset role\b/);
    expect(verify).toContain('v_me    text := current_user;');
    expect(verify).toContain("execute format('set local role %I', v_me);");
    expect(verify).toMatch(/v_rpc is distinct from v_rls then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/raise exception 'P2 failed: PUBLIC still holds EXECUTE/);
    expect(verify).toMatch(/raise exception 'P3 failed/);
  });

  it('builds the events coordinate index under a lock timeout', () => {
    expect(sql).toContain("set local lock_timeout = '2s';");
    expect(sql).toMatch(
      /create index if not exists idx_events_coordinates\s+on public\.events \(latitude, longitude\)/,
    );
  });
});
