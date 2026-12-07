import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards the one-switch avatar_decor: privacy_settings.decorate_avatar gates both
 * the flag ring and the hanky pin. The pin stays limited to eligible viewers and
 * an approved, opted-in intimate profile. Text check over comment-stripped SQL.
 */
const dir = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(dir).find((f) => f.endsWith('_avatar_decor_one_switch.sql'));
const raw = file ? readFileSync(join(dir, file), 'utf8') : '';
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const norm = (x: string) => x.replace(/\s+/g, ' ');
const fn = sql.slice(
  sql.indexOf('function public.avatar_decor('),
  sql.indexOf('revoke all on function public.avatar_decor'),
);
const n = norm(fn);
const ns = norm(sql);

describe('avatar_decor one-switch migration', () => {
  it('exists and the function slice is non-empty', () => {
    expect(file).toBeDefined();
    expect(fn.length).toBeGreaterThan(800);
  });

  it('is a definer with an empty search_path', () => {
    expect(fn).toMatch(/security definer/);
    expect(fn).toMatch(/set search_path to ''/);
  });

  it('caps the input at 100 ids', () => {
    expect(fn).toMatch(/\(p_user_ids\)\[1:100\]/);
  });

  it('blocks in both directions, and only for a signed-in viewer', () => {
    expect(n).toContain(
      "where not exists ( select 1 from public.user_relationships ur where v.id is not null and ur.relationship_type = 'block'",
    );
    expect(n).toContain('ur.user_id = t.user_id and ur.target_user_id = v.id');
    expect(n).toContain('ur.user_id = v.id and ur.target_user_id = t.user_id');
  });

  it('gates the flag ring on decorate_avatar AND the full owner / tier gate', () => {
    expect(n).toContain(
      "when g.ps -> 'decorate_avatar' = 'true'::jsonb and (g.is_owner or ((g.profile_vis = 'public' or (g.profile_vis = 'community' and g.viewer is not null) or (g.profile_vis = 'friends' and g.is_friend)) and (g.flags_vis = 'public' or (g.flags_vis = 'community' and g.viewer is not null) or (g.flags_vis = 'friends' and g.is_friend))))",
    );
  });

  it('denies flags by default', () => {
    expect(n).toContain("else '{}'::text[] end");
  });

  it('allows the hanky pin only to the owner or an eligible viewer passing profile_visibility, for an approved opted-in wearer', () => {
    expect(n).toContain(
      "coalesce( g.viewer is not null and g.ps -> 'decorate_avatar' = 'true'::jsonb and (g.is_owner or (api_private.is_intimate_eligible(g.viewer) and (g.profile_vis = 'public' or g.profile_vis = 'community' or (g.profile_vis = 'friends' and g.is_friend)))) and exists ( select 1 from public.intimate_profiles ip where ip.id = g.user_id and ip.opted_in_at is not null and ip.moderation_status = 'approved'), false)",
    );
  });

  it('lets no private profile and no bare friends tier through to anyone but the owner', () => {
    const hanky = n.slice(n.indexOf('coalesce( g.viewer is not null'));
    expect(hanky.length).toBeGreaterThan(100);
    expect(hanky).not.toContain("g.profile_vis = 'private'");
    expect(hanky).not.toContain("<> 'private'");
    expect(hanky.match(/g\.profile_vis = 'friends'/g)).toHaveLength(1);
    expect(hanky).toContain("(g.profile_vis = 'friends' and g.is_friend)");
  });

  it('no longer reads either old opt-in', () => {
    expect(fn).not.toContain('flags_on_avatar');
    expect(fn).not.toContain('hanky_on_avatar');
  });

  it('carries the old settings over before dropping the column', () => {
    const carry = ns.indexOf('where ip.id = p.user_id and ip.hanky_on_avatar');
    const drop = ns.indexOf(
      'alter table public.intimate_profiles drop column if exists hanky_on_avatar;',
    );
    expect(carry).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(carry);
    expect(ns).toContain("|| jsonb_build_object('decorate_avatar', true)");
  });

  it('revokes from PUBLIC, then grants only to anon, authenticated and service_role', () => {
    expect(ns).toContain(
      'revoke all on function public.avatar_decor(uuid[]) from public; grant execute on function public.avatar_decor(uuid[]) to anon, authenticated, service_role;',
    );
    expect(ns).not.toContain('to public');
  });
});
