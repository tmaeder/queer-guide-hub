# Avatar flag ring and hanky pin — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw a member's opted-in pride flags as a ring around their avatar, and their worn hanky code as a pocket pin, on six member surfaces.

**Architecture:** One SECURITY DEFINER RPC `avatar_decor(uuid[])` decides which flags a viewer may see and whether the wearer allows the hanky pin. Hanky rows come from a plain select on `user_hanky_signals`, so the existing RLS decides who sees them. A per-user hook batches all avatars rendered in the same tick into one request. A wrapper component `AvatarDecor` draws ring + pin over any existing avatar; it is never baked into `avatar_url`.

**Tech stack:** Postgres (Supabase migration), React 19, TanStack Query, Vitest + RTL, Playwright.

**Spec:** `docs/plans/2026-12-07-avatar-flags-hanky-design.md`

---

## Changes against the approved spec (confirm before executing)

1. **Hanky on the avatar is opt-in too** (`privacy_settings.hanky_on_avatar`, default off), instead of "on for new wearers + one-time notice for existing ones". Off-by-default means nothing changes for existing wearers, so no notice is needed. Simpler and more private.
2. **Both switches live in Settings → Privacy**, not Identity. The Privacy tab already autosaves `privacy_settings`; Identity and Dating do not, so a switch there would need a new write path and could be overwritten by the Privacy autosave. Identity and Dating each get one line pointing to Privacy.
3. **Ring = one band, flags as sectors.** Each flag is a pie-slice of the band showing its own stripes. A flag has 2–8 stripes, so "one ring per flag" cannot show a flag.
4. **No tap popover on the pin.** The pin sits inside cards whose whole area is a link overlay; a button there is a nested-interactive violation (WCAG 4.1.2). The same text is in a `title` and an `sr-only` label.
5. **Pin top-right**, not bottom-right: the directory's verified badge and the profile header's camera button already use bottom-right.
6. **Phase 1 is six surfaces**, not ten: `InboxRailItem`, `TravelMeetCard`, `GroupPostCard` and the discovery `SwipeDeck` have no user id at the avatar. Adding one is data plumbing per surface; a follow-up.

## File map

| File | Responsibility |
|---|---|
| Create `supabase/migrations/<version>_avatar_decor.sql` | RPC `avatar_decor` + grants + verify block |
| Create `src/lib/__tests__/avatarDecorMigration.test.ts` | Text guard over the migration |
| Create `src/lib/avatarDecor.ts` | Pure helpers: batch loader factory, ring geometry, pin side, label |
| Create `src/lib/__tests__/avatarDecor.test.ts` | Tests for the helpers |
| Modify `src/hooks/useHankySignals.ts` | Extract `fetchHankyVariants()` for reuse |
| Create `src/hooks/useAvatarDecor.ts` | `fetchAvatarDecorBatch`, `loadAvatarDecor`, `useAvatarDecor` |
| Create `src/components/profile/AvatarDecor.tsx` | Wrapper drawing ring + pin |
| Create `src/components/profile/__tests__/AvatarDecor.test.tsx` | Component tests |
| Modify `src/types/profileForm.ts` | Two new privacy keys |
| Modify `src/components/profile/settings/PrivacyTab.tsx` | Two switches |
| Modify `src/components/profile/ProfileEditor.tsx` | Pass `showHankyToggle` |
| Modify `src/components/profile/settings/IdentityTab.tsx`, `src/components/profile/IntimateTab.tsx` | One pointer line each |
| Modify 6 surfaces | Wrap the avatar |
| Create `e2e/avatar-decor-anon.spec.ts` | Anon sees no pin |

---

### Task 1: RPC `avatar_decor`

**Files:**
- Create: `supabase/migrations/<version>_avatar_decor.sql`
- Test: `src/lib/__tests__/avatarDecorMigration.test.ts`

- [ ] **Step 1: Write the failing guard test**

```ts
// src/lib/__tests__/avatarDecorMigration.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards avatar_decor: the only server path that decides whether a member's
 * flags or hanky pin may appear on their avatar for the current viewer.
 * Text check over comment-stripped SQL.
 */
const dir = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(dir).find((f) => f.endsWith('_avatar_decor.sql'));
const raw = file ? readFileSync(join(dir, file), 'utf8') : '';
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const fn = sql.slice(
  sql.indexOf('function public.avatar_decor('),
  sql.indexOf('revoke all on function public.avatar_decor'),
);

describe('avatar_decor migration', () => {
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

  it('hides everything across a block in either direction', () => {
    expect(fn).toMatch(/relationship_type = 'block'/);
    expect(fn).toMatch(/ur\.user_id = t\.user_id and ur\.target_user_id = v\.id/);
    expect(fn).toMatch(/ur\.user_id = v\.id and ur\.target_user_id = t\.user_id/);
  });

  it('requires the flag opt-in AND both visibility tiers', () => {
    expect(fn).toMatch(/g\.ps -> 'flags_on_avatar' = 'true'::jsonb/);
    expect(fn).toMatch(/resolve_profile_field_visibility\(\s*t\.ps, 'flags_visibility', 'flags_public', 'public'\)/);
    expect(fn).toMatch(/g\.profile_vis = 'community' and g\.viewer is not null/);
    expect(fn).toMatch(/g\.flags_vis = 'community' and g\.viewer is not null/);
  });

  it('never allows the hanky pin for a signed-out viewer', () => {
    expect(fn).toMatch(/g\.viewer is not null and g\.ps -> 'hanky_on_avatar' = 'true'::jsonb/);
  });

  it('is not executable by PUBLIC', () => {
    expect(sql).toMatch(/revoke all on function public\.avatar_decor\(uuid\[\]\) from public;/);
  });
});
```

- [ ] **Step 2: Run it, expect FAIL**

Run: `npx vitest run src/lib/__tests__/avatarDecorMigration.test.ts`
Expected: FAIL, `expected undefined to be defined`.

- [ ] **Step 3: Create the migration file with the allocator (never pick a version by hand)**

Run: `node scripts/next-migration-version.mjs --create avatar_decor`
Expected: `✓ created supabase/migrations/9999<epoch>_avatar_decor.sql`

- [ ] **Step 4: Write the migration body into that file**

```sql
-- avatar_decor: what may be drawn around a member's avatar for the current viewer.
--
-- Design: docs/plans/2026-12-07-avatar-flags-hanky-design.md.
--
-- flags      the member's identity_flags, only when they opted in with
--            privacy_settings.flags_on_avatar = true AND the viewer passes both
--            profile_visibility and flags_visibility (same tiers as
--            get_public_profile_safe). Otherwise '{}'.
-- show_hanky true when the member opted in with privacy_settings.hanky_on_avatar
--            and the viewer is signed in. This is permission from the WEARER only;
--            the client still reads user_hanky_signals directly, so RLS
--            user_hanky_signals_members_read decides whether the VIEWER may see
--            any colour. No rule is copied here.
--
-- A block in either direction returns no row. At most 100 ids are read.
-- Rendered at view time only; nothing here is ever written into avatar_url.

create or replace function public.avatar_decor(p_user_ids uuid[])
returns table (user_id uuid, flags text[], show_hanky boolean)
language sql
stable
security definer
set search_path to ''
as $function$
  with viewer as (
    select auth.uid() as id
  ),
  target as (
    select pr.user_id,
           coalesce(pr.identity_flags, '{}'::text[]) as flags,
           coalesce(pr.privacy_settings, '{}'::jsonb) as ps
      from public.profiles pr
     where pr.user_id = any ((p_user_ids)[1:100])
  ),
  gated as (
    select t.user_id,
           t.flags,
           t.ps,
           v.id as viewer,
           (v.id is not null and v.id = t.user_id) as is_owner,
           (v.id is not null and v.id <> t.user_id
              and public.are_friends(v.id, t.user_id)) as is_friend,
           case coalesce(t.ps ->> 'profile_visibility', 'public')
             when 'false' then 'private'
             when 'true' then 'public'
             else coalesce(t.ps ->> 'profile_visibility', 'public')
           end as profile_vis,
           public.resolve_profile_field_visibility(
             t.ps, 'flags_visibility', 'flags_public', 'public') as flags_vis
      from target t
      cross join viewer v
     where not exists (
       select 1
         from public.user_relationships ur
        where v.id is not null
          and ur.relationship_type = 'block'
          and ((ur.user_id = t.user_id and ur.target_user_id = v.id)
            or (ur.user_id = v.id and ur.target_user_id = t.user_id))
     )
  )
  select g.user_id,
         case
           when g.ps -> 'flags_on_avatar' = 'true'::jsonb
            and (g.is_owner
                 or ((g.profile_vis = 'public'
                      or (g.profile_vis = 'community' and g.viewer is not null)
                      or (g.profile_vis = 'friends' and g.is_friend))
                     and (g.flags_vis = 'public'
                      or (g.flags_vis = 'community' and g.viewer is not null)
                      or (g.flags_vis = 'friends' and g.is_friend))))
           then g.flags
           else '{}'::text[]
         end,
         g.viewer is not null and g.ps -> 'hanky_on_avatar' = 'true'::jsonb
    from gated g;
$function$;

comment on function public.avatar_decor(uuid[]) is
  'Flags and hanky-pin permission for avatars, per viewer. Opt-in only '
  '(privacy_settings.flags_on_avatar / hanky_on_avatar). Never written into avatar_url.';

revoke all on function public.avatar_decor(uuid[]) from public;
grant execute on function public.avatar_decor(uuid[]) to anon, authenticated, service_role;

do $verify$
begin
  if not (select p.prosecdef from pg_proc p
           where p.oid = 'public.avatar_decor(uuid[])'::regprocedure) then
    raise exception 'avatar_decor must be SECURITY DEFINER';
  end if;

  if exists (select 1 from public.avatar_decor(
               array['00000000-0000-0000-0000-000000000000'::uuid])) then
    raise exception 'avatar_decor must return no row for an unknown user';
  end if;
end
$verify$;
```

- [ ] **Step 5: Run the guard test, expect PASS**

Run: `npx vitest run src/lib/__tests__/avatarDecorMigration.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 6: Dry-run the behaviour on prod in a transaction that is forced to roll back**

`execute_sql` COMMITS unless the block raises, so the block below ends with `raise exception`. Run it via the Supabase MCP `execute_sql` tool. Paste the whole `create or replace function … $function$;` statement from Step 4 in place of the marked line first.

```sql
-- <paste the CREATE OR REPLACE FUNCTION statement from Step 4 here>

do $dry$
declare
  a uuid;
  b uuid;
  r record;
begin
  select user_id into a from public.profiles order by created_at limit 1;
  select user_id into b from public.profiles where user_id <> a order by created_at limit 1;

  update public.profiles
     set identity_flags = '{progress-pride}',
         privacy_settings = coalesce(privacy_settings, '{}'::jsonb)
           || '{"profile_visibility":"public","flags_visibility":"public","flags_on_avatar":true,"hanky_on_avatar":true}'::jsonb
   where user_id = a;
  delete from public.user_relationships
   where relationship_type = 'block'
     and ((user_id = a and target_user_id = b) or (user_id = b and target_user_id = a));

  -- signed out
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  select * into r from public.avatar_decor(array[a]);
  if not found or r.flags <> '{progress-pride}' or r.show_hanky then
    raise exception 'anon/public probe wrong: %', r;
  end if;

  update public.profiles set privacy_settings = privacy_settings || '{"flags_visibility":"community"}' where user_id = a;
  select * into r from public.avatar_decor(array[a]);
  if not found or r.flags <> '{}' then raise exception 'community flags leaked to anon: %', r; end if;

  -- signed in as b
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select * into r from public.avatar_decor(array[a]);
  if not found or r.flags <> '{progress-pride}' or not r.show_hanky then
    raise exception 'member/community probe wrong: %', r;
  end if;

  update public.profiles set privacy_settings = privacy_settings || '{"flags_on_avatar":false}' where user_id = a;
  select * into r from public.avatar_decor(array[a]);
  if not found or r.flags <> '{}' then raise exception 'opt-out leaked: %', r; end if;

  update public.profiles set privacy_settings = privacy_settings || '{"flags_on_avatar":true,"flags_visibility":"private"}' where user_id = a;
  select * into r from public.avatar_decor(array[a]);
  if not found or r.flags <> '{}' then raise exception 'private flags leaked: %', r; end if;

  insert into public.user_relationships (user_id, target_user_id, relationship_type, status)
  values (a, b, 'block', 'accepted');
  select * into r from public.avatar_decor(array[a]);
  if found then raise exception 'blocked viewer got a row: %', r; end if;

  raise exception 'DRY RUN OK (rolled back)';
end
$dry$;
```

Expected: the call errors with exactly `DRY RUN OK (rolled back)`. Any other message names the probe that failed — fix the function, not the probe. If the `user_relationships` insert fails on a missing column, read `\d public.user_relationships` and adjust only that insert.

Then confirm nothing committed: `select to_regprocedure('public.avatar_decor(uuid[])');` → `null`.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/*_avatar_decor.sql src/lib/__tests__/avatarDecorMigration.test.ts
git commit -m "feat(db): avatar_decor RPC for opt-in flag ring and hanky pin"
```

---

### Task 2: Pure helpers

**Files:**
- Create: `src/lib/avatarDecor.ts`
- Test: `src/lib/__tests__/avatarDecor.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/__tests__/avatarDecor.test.ts
import { describe, it, expect, vi } from 'vitest';
import {
  EMPTY_DECOR,
  arcPath,
  createDecorLoader,
  decorLabel,
  pinSide,
  ringArcs,
  type AvatarDecorData,
} from '@/lib/avatarDecor';
import type { PrideFlag } from '@/lib/flags';

const flag = (id: string, weights: number[]): PrideFlag => ({
  id,
  nameKey: id,
  nameEn: id,
  identityTagSlugs: [],
  stripes: weights.map((weight, i) => ({ hex: `#00000${i}`, weight })),
});

describe('createDecorLoader', () => {
  it('batches loads from one tick into one fetch, deduping ids', async () => {
    const fetchBatch = vi.fn(
      async (ids: string[]) =>
        new Map<string, AvatarDecorData>(ids.map((id) => [id, { flagIds: [id], hanky: [] }])),
    );
    const load = createDecorLoader(fetchBatch);
    const [a, b, a2] = await Promise.all([load('a'), load('b'), load('a')]);
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(fetchBatch.mock.calls[0][0]).toEqual(['a', 'b']);
    expect(a.flagIds).toEqual(['a']);
    expect(b.flagIds).toEqual(['b']);
    expect(a2).toBe(a);
  });

  it('splits more than 100 ids into chunks of 100', async () => {
    const fetchBatch = vi.fn(async () => new Map<string, AvatarDecorData>());
    const load = createDecorLoader(fetchBatch);
    await Promise.all(Array.from({ length: 150 }, (_, i) => load(`u${i}`)));
    expect(fetchBatch.mock.calls.map((c) => c[0].length)).toEqual([100, 50]);
  });

  it('resolves an id the server did not return to EMPTY_DECOR', async () => {
    const load = createDecorLoader(async () => new Map());
    expect(await load('missing')).toBe(EMPTY_DECOR);
  });

  it('rejects every waiter of a failed batch', async () => {
    const load = createDecorLoader(async () => {
      throw new Error('boom');
    });
    await expect(Promise.all([load('a'), load('b')])).rejects.toThrow('boom');
  });
});

describe('ringArcs', () => {
  it('splits one flag band by stripe weight, full circle', () => {
    const arcs = ringArcs([flag('bi', [2, 1, 2])], 10);
    expect(arcs.map((a) => a.width)).toEqual([4, 2, 4]);
    expect(arcs.map((a) => a.r)).toEqual([48, 45, 42]);
    expect(arcs.every((a) => a.start === 0 && a.end === 1)).toBe(true);
  });

  it('gives each flag an equal sector', () => {
    const arcs = ringArcs([flag('a', [1]), flag('b', [1])], 10);
    expect(arcs.map((a) => [a.start, a.end])).toEqual([
      [0, 0.5],
      [0.5, 1],
    ]);
  });
});

describe('arcPath', () => {
  it('draws a clockwise quarter arc from 12 o\'clock', () => {
    expect(arcPath(40, 0, 0.25)).toBe('M 50 10 A 40 40 0 0 1 90 50');
  });
  it('uses the large-arc flag above half a turn', () => {
    expect(arcPath(40, 0, 0.75)).toContain(' 0 1 1 ');
  });
});

describe('pinSide', () => {
  it('combines worn sides', () => {
    expect(pinSide(['left'])).toBe('left');
    expect(pinSide(['right', 'right'])).toBe('right');
    expect(pinSide(['left', 'right'])).toBe('both');
    expect(pinSide(['both'])).toBe('both');
  });
});

describe('decorLabel', () => {
  it('names flags and the first hanky colour with its side', () => {
    expect(
      decorLabel(
        ['Progress pride', 'Transgender pride'],
        [
          { colorEn: 'Navy blue', meaningEn: 'Anal sex', side: 'left' },
          { colorEn: 'Grey', meaningEn: 'Bondage', side: 'right' },
        ],
      ),
    ).toBe('Flags: Progress pride, Transgender pride. Hanky: Navy blue (Anal sex), top, and 1 more.');
  });
  it('is empty when there is nothing to say', () => {
    expect(decorLabel([], [])).toBe('');
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `npx vitest run src/lib/__tests__/avatarDecor.test.ts`
Expected: FAIL, cannot resolve `@/lib/avatarDecor`.

- [ ] **Step 3: Implement**

```ts
// src/lib/avatarDecor.ts
import type { PrideFlag } from '@/lib/flags';

/** Matches HankySide in useHankySignals; repeated here so this file stays dependency-free. */
export type DecorSide = 'left' | 'right' | 'both';

export interface AvatarDecorData {
  /** Flag ids the viewer may see, in the member's own order. */
  flagIds: string[];
  /** Worn colours the viewer may see, in HANKY_CODE order. */
  hanky: { colorId: string; side: DecorSide }[];
}

export const EMPTY_DECOR: AvatarDecorData = Object.freeze({ flagIds: [], hanky: [] }) as AvatarDecorData;

const CHUNK = 100; // avatar_decor reads at most 100 ids

/**
 * Collects every load() from the same tick into one fetch, so a list of 40
 * avatars costs one request instead of 40.
 * ponytail: tick batching; a list that mounts across several ticks makes several requests.
 */
export function createDecorLoader(
  fetchBatch: (ids: string[]) => Promise<Map<string, AvatarDecorData>>,
) {
  type Waiter = { resolve: (d: AvatarDecorData) => void; reject: (e: unknown) => void };
  let queue = new Map<string, Waiter[]>();
  let scheduled = false;

  const flush = async () => {
    const batch = queue;
    queue = new Map();
    scheduled = false;
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      try {
        const result = await fetchBatch(chunk);
        for (const id of chunk) batch.get(id)!.forEach((w) => w.resolve(result.get(id) ?? EMPTY_DECOR));
      } catch (e) {
        for (const id of chunk) batch.get(id)!.forEach((w) => w.reject(e));
      }
    }
  };

  return (userId: string): Promise<AvatarDecorData> =>
    new Promise((resolve, reject) => {
      const waiters = queue.get(userId) ?? [];
      waiters.push({ resolve, reject });
      queue.set(userId, waiters);
      if (!scheduled) {
        scheduled = true;
        setTimeout(flush, 0);
      }
    });
}

export interface RingArc {
  color: string;
  /** Radius in a 100×100 viewBox centred on 50,50. */
  r: number;
  width: number;
  /** Sector in turns, 0 = 12 o'clock, clockwise. */
  start: number;
  end: number;
}

/**
 * One band of width `band` along the avatar's edge. Each flag gets an equal
 * sector; inside it the flag's stripes run outside-in by weight.
 */
export function ringArcs(flags: readonly PrideFlag[], band: number, outer = 50): RingArc[] {
  const arcs: RingArc[] = [];
  flags.forEach((f, k) => {
    const total = f.stripes.reduce((s, x) => s + (x.weight ?? 1), 0);
    let offset = 0;
    for (const stripe of f.stripes) {
      const width = (band * (stripe.weight ?? 1)) / total;
      arcs.push({
        color: stripe.hex,
        r: outer - offset - width / 2,
        width,
        start: k / flags.length,
        end: (k + 1) / flags.length,
      });
      offset += width;
    }
  });
  return arcs;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** SVG path for an arc of radius r between two turn positions (not a full circle). */
export function arcPath(r: number, start: number, end: number): string {
  const pt = (t: number) => [
    round(50 + r * Math.sin(2 * Math.PI * t)),
    round(50 - r * Math.cos(2 * Math.PI * t)),
  ];
  const [x0, y0] = pt(start);
  const [x1, y1] = pt(end);
  const large = end - start > 0.5 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

/** One pocket for several colours: left only, right only, or both. */
export function pinSide(sides: readonly DecorSide[]): DecorSide {
  const s = new Set(sides);
  if (s.has('both') || (s.has('left') && s.has('right'))) return 'both';
  return s.has('right') ? 'right' : 'left';
}

const SIDE_WORD: Record<DecorSide, string> = { left: 'top', right: 'bottom', both: 'either' };

/** Accessible name for the decoration; colour is never the only cue. */
export function decorLabel(
  flagNames: readonly string[],
  hanky: readonly { colorEn: string; meaningEn: string; side: DecorSide }[],
): string {
  const parts: string[] = [];
  if (flagNames.length) parts.push(`Flags: ${flagNames.join(', ')}.`);
  if (hanky.length) {
    const [h, ...rest] = hanky;
    const more = rest.length ? `, and ${rest.length} more` : '';
    parts.push(`Hanky: ${h.colorEn} (${h.meaningEn}), ${SIDE_WORD[h.side]}${more}.`);
  }
  return parts.join(' ');
}
```

- [ ] **Step 4: Run, expect PASS**

Run: `npx vitest run src/lib/__tests__/avatarDecor.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/avatarDecor.ts src/lib/__tests__/avatarDecor.test.ts
git commit -m "feat(avatar): batch loader, ring geometry and label for avatar decor"
```

---

### Task 3: Data hook

**Files:**
- Modify: `src/hooks/useHankySignals.ts` (the `useHankyVariants` queryFn, lines ~16-33)
- Create: `src/hooks/useAvatarDecor.ts`

- [ ] **Step 1: Extract the variants fetch so it can be reused outside React**

In `src/hooks/useHankySignals.ts`, replace the body of `useHankyVariants` with a call to a new exported function. Final code for that part of the file:

```ts
/** The published hanky colours, keyed back to the HANKY_CODE reference rows. */
export async function fetchHankyVariants(): Promise<HankyVariant[]> {
  const { data, error } = await untypedFrom('cultural_variants')
    .select('id, cultural_nodes!inner(slug, artifact_kind)')
    .eq('cultural_nodes.artifact_kind', 'hanky_code');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    variantId: r.id as string,
    colorId: String((r.cultural_nodes as unknown as { slug: string }).slug).replace(
      /^hanky-/,
      '',
    ),
  }));
}

export function useHankyVariants() {
  return useQuery({
    queryKey: ['hanky-variants'],
    staleTime: 60 * 60 * 1000,
    queryFn: fetchHankyVariants,
  });
}
```

- [ ] **Step 2: Confirm nothing else changed**

Run: `npx vitest run src/hooks/__tests__/roleFromHanky.test.ts src/components/intimate`
Expected: PASS (same count as before the change).

- [ ] **Step 3: Write the hook**

```ts
// src/hooks/useAvatarDecor.ts
import { useQuery } from '@tanstack/react-query';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { HANKY_CODE } from '@/lib/flags';
import { createDecorLoader, EMPTY_DECOR, type AvatarDecorData, type DecorSide } from '@/lib/avatarDecor';
import { fetchHankyVariants } from '@/hooks/useHankySignals';

let colorMap: Promise<Map<string, string>> | null = null;
function hankyColorMap() {
  colorMap ??= fetchHankyVariants()
    .then((vs) => new Map(vs.map((v) => [v.variantId, v.colorId])))
    .catch((e) => {
      colorMap = null; // retry on the next batch
      throw e;
    });
  return colorMap;
}

const hankyOrder = () => new Map(HANKY_CODE.map((h, i) => [h.id, i]));

/**
 * One avatar_decor call for the batch, then — only for members who allow the
 * pin — one select on user_hanky_signals. RLS on that table decides whether
 * this viewer sees any colour; anon never reaches it (show_hanky is false).
 */
export async function fetchAvatarDecorBatch(ids: string[]): Promise<Map<string, AvatarDecorData>> {
  const { data, error } = await untypedRpc<
    { user_id: string; flags: string[] | null; show_hanky: boolean }[]
  >('avatar_decor', { p_user_ids: ids });
  if (error) throw new Error(error.message);

  const out = new Map<string, AvatarDecorData>();
  for (const r of data ?? []) out.set(r.user_id, { flagIds: r.flags ?? [], hanky: [] });

  const hankyIds = (data ?? []).filter((r) => r.show_hanky).map((r) => r.user_id);
  if (!hankyIds.length) return out;

  const [{ data: signals, error: signalsError }, colors] = await Promise.all([
    untypedFrom('user_hanky_signals')
      .select('user_id, variant_id, side')
      .in('user_id', hankyIds)
      .is('revoked_at', null),
    hankyColorMap(),
  ]);
  // A hanky failure must not cost the member their flag ring.
  if (signalsError) return out;

  for (const s of signals ?? []) {
    const colorId = colors.get(s.variant_id as string);
    const decor = out.get(s.user_id as string);
    if (colorId && decor) decor.hanky.push({ colorId, side: s.side as DecorSide });
  }
  const order = hankyOrder();
  for (const d of out.values())
    d.hanky.sort((a, b) => (order.get(a.colorId) ?? 999) - (order.get(b.colorId) ?? 999));
  return out;
}

export const loadAvatarDecor = createDecorLoader(fetchAvatarDecorBatch);

/** Decor for one avatar. Calls from the same render tick share one request. */
export function useAvatarDecor(userId: string | null | undefined) {
  const { user } = useAuth();
  return useQuery({
    // viewer id in the key: what you may see changes when you sign in or out
    queryKey: ['avatar-decor', userId, user?.id ?? null],
    queryFn: () => loadAvatarDecor(userId!),
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
    placeholderData: EMPTY_DECOR,
  });
}
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: exits 0 ("no new errors").

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useHankySignals.ts src/hooks/useAvatarDecor.ts
git commit -m "feat(avatar): useAvatarDecor hook batching avatar_decor + hanky signals"
```

---

### Task 4: `AvatarDecor` component

**Files:**
- Create: `src/components/profile/AvatarDecor.tsx`
- Test: `src/components/profile/__tests__/AvatarDecor.test.tsx`

- [ ] **Step 1: Write the failing tests**

```tsx
// src/components/profile/__tests__/AvatarDecor.test.tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import type { AvatarDecorData } from '@/lib/avatarDecor';

let decor: AvatarDecorData = { flagIds: [], hanky: [] };
vi.mock('@/hooks/useAvatarDecor', () => ({
  useAvatarDecor: () => ({ data: decor }),
}));

import { AvatarDecor } from '@/components/profile/AvatarDecor';

const child = <span data-testid="face">face</span>;

describe('AvatarDecor', () => {
  beforeEach(() => {
    decor = { flagIds: [], hanky: [] };
  });

  it('renders only the avatar when there is nothing to show', () => {
    const { container } = render(<AvatarDecor userId="u" size={40}>{child}</AvatarDecor>);
    expect(screen.getByTestId('face')).toBeInTheDocument();
    expect(container.querySelector('[data-avatar-decor]')).toBeNull();
  });

  it('draws a ring and names the flags', () => {
    decor = { flagIds: ['progress-pride', 'transgender-pride'], hanky: [] };
    const { container } = render(<AvatarDecor userId="u" size={40}>{child}</AvatarDecor>);
    expect(container.querySelector('[data-avatar-ring]')).not.toBeNull();
    expect(container.querySelector('[data-avatar-pin]')).toBeNull();
    expect(screen.getByText(/^Flags: /)).toHaveClass('sr-only');
  });

  it('ignores unknown flag ids', () => {
    decor = { flagIds: ['not-a-flag'], hanky: [] };
    const { container } = render(<AvatarDecor userId="u" size={40}>{child}</AvatarDecor>);
    expect(container.querySelector('[data-avatar-decor]')).toBeNull();
  });

  it('pins the pocket at 32px and above, with its colour named', () => {
    decor = { flagIds: [], hanky: [{ colorId: 'navy', side: 'left' }] };
    const { container } = render(<AvatarDecor userId="u" size={40}>{child}</AvatarDecor>);
    expect(container.querySelector('[data-avatar-pin]')).not.toBeNull();
    expect(screen.getByText(/Hanky: Navy blue/)).toBeInTheDocument();
  });

  it('drops the pin and keeps one flag below 32px', () => {
    decor = { flagIds: ['progress-pride', 'transgender-pride'], hanky: [{ colorId: 'navy', side: 'left' }] };
    const { container } = render(<AvatarDecor userId="u" size={24}>{child}</AvatarDecor>);
    expect(container.querySelector('[data-avatar-pin]')).toBeNull();
    expect(screen.getByText(/^Flags: [^,]+\.$/)).toBeInTheDocument();
  });

  it('is never wired into avatar image generation', () => {
    for (const f of ['src/lib/avatarImage.ts', 'src/hooks/useEnsureAvatarImage.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/avatarDecor|AvatarDecor/);
    }
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `npx vitest run src/components/profile/__tests__/AvatarDecor.test.tsx`
Expected: FAIL, cannot resolve `@/components/profile/AvatarDecor`.

- [ ] **Step 3: Implement**

```tsx
// src/components/profile/AvatarDecor.tsx
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HankyPocket } from '@/components/tags/HankyPocket';
import { flagById, HANKY_CODE, type PrideFlag } from '@/lib/flags';
import { arcPath, decorLabel, pinSide, ringArcs } from '@/lib/avatarDecor';
import { useAvatarDecor } from '@/hooks/useAvatarDecor';

const SMALL = 32; // below this: one flag, no pin

/**
 * Draws a member's opted-in flags as a ring over the avatar's edge and their
 * worn hanky as a pocket pinned top-right. Drawn at view time only — never part
 * of avatar_url. Decorative SVG; the sr-only label carries the meaning.
 * Wrap any existing avatar of the given pixel size.
 */
export function AvatarDecor({
  userId,
  size,
  children,
}: {
  userId: string | null | undefined;
  /** Rendered avatar diameter in px. */
  size: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { data } = useAvatarDecor(userId);
  const small = size < SMALL;

  const flags = (data?.flagIds ?? [])
    .map((id) => flagById(id))
    .filter((f): f is PrideFlag => !!f)
    .slice(0, small ? 1 : 3);
  const hanky = small
    ? []
    : (data?.hanky ?? []).flatMap((h) => {
        const entry = HANKY_CODE.find((e) => e.id === h.colorId);
        return entry ? [{ entry, side: h.side }] : [];
      });

  if (!flags.length && !hanky.length) return <>{children}</>;

  const label = decorLabel(
    flags.map((f) => t(f.nameKey, f.nameEn)),
    hanky.map((h) => ({ colorEn: h.entry.colorEn, meaningEn: h.entry.meaningEn, side: h.side })),
  );
  const band = small ? 16 : 12; // share of the 100-unit viewBox
  const arcs = ringArcs(flags, band);

  return (
    <span data-avatar-decor="" title={label} className="relative inline-flex shrink-0">
      {children}
      {flags.length > 0 && (
        <svg
          data-avatar-ring=""
          viewBox="0 0 100 100"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {arcs.map((a, i) =>
            a.end - a.start >= 1 ? (
              <circle key={i} cx={50} cy={50} r={a.r} fill="none" stroke={a.color} strokeWidth={a.width} />
            ) : (
              <path key={i} d={arcPath(a.r, a.start, a.end)} fill="none" stroke={a.color} strokeWidth={a.width} />
            ),
          )}
        </svg>
      )}
      {hanky.length > 0 && (
        <span data-avatar-pin="" aria-hidden="true" className="pointer-events-none absolute -right-1 -top-1">
          <HankyPocket
            color={hanky[0].entry.hex}
            side={pinSide(hanky.map((h) => h.side))}
            size={Math.round(size * 0.36)}
          />
        </span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
```

- [ ] **Step 4: Run, expect PASS**

Run: `npx vitest run src/components/profile/__tests__/AvatarDecor.test.tsx`
Expected: PASS, 6 tests.

- [ ] **Step 5: Lint the new files (hex literals, design-system rules)**

Run: `npx eslint src/components/profile/AvatarDecor.tsx src/lib/avatarDecor.ts src/hooks/useAvatarDecor.ts`
Expected: no errors. All colours come from flag/hanky records, so no hex literal is in these files.

- [ ] **Step 6: Commit**

```bash
git add src/components/profile/AvatarDecor.tsx src/components/profile/__tests__/AvatarDecor.test.tsx
git commit -m "feat(avatar): AvatarDecor draws flag ring and hanky pin"
```

---

### Task 5: Settings switches

**Files:**
- Modify: `src/types/profileForm.ts` (`interface PrivacySettings`, after `flags_visibility?: string;`)
- Modify: `src/components/profile/settings/PrivacyTab.tsx` (props + switches block after `open_web`)
- Modify: `src/components/profile/ProfileEditor.tsx` (the `section === 'privacy'` branch)
- Modify: `src/components/profile/settings/IdentityTab.tsx` (Flags card description)
- Modify: `src/components/profile/IntimateTab.tsx` (hanky card description)
- Test: `src/components/profile/settings/__tests__/PrivacyTab.test.tsx`

- [ ] **Step 1: Add the two keys to the type**

In `src/types/profileForm.ts`, directly after `flags_visibility?: string;`:

```ts
  /** Draw chosen flags as a ring on the avatar everywhere it shows (default off). */
  flags_on_avatar?: boolean;
  /** Draw the worn hanky as a pocket pin on the avatar, for opted-in 18+ viewers (default off). */
  hanky_on_avatar?: boolean;
```

- [ ] **Step 2: Write the failing PrivacyTab tests**

Open `src/components/profile/settings/__tests__/PrivacyTab.test.tsx`, find how it builds `formData` and renders `<PrivacyTab …>` (reuse its existing helper/fixture). Add:

```tsx
it('turns the flag ring on', async () => {
  const onPrivacyChange = vi.fn();
  render(<PrivacyTab formData={formData} hasPasskey={false} onPrivacyChange={onPrivacyChange} />);
  await userEvent.click(screen.getByRole('switch', { name: /show my flags on my avatar/i }));
  expect(onPrivacyChange).toHaveBeenCalledWith('flags_on_avatar', true);
});

it('shows the hanky switch only to hanky wearers', () => {
  const { rerender } = render(
    <PrivacyTab formData={formData} hasPasskey={false} onPrivacyChange={vi.fn()} />,
  );
  expect(screen.queryByRole('switch', { name: /hanky pocket on my avatar/i })).toBeNull();
  rerender(
    <PrivacyTab formData={formData} hasPasskey={false} onPrivacyChange={vi.fn()} showHankyToggle />,
  );
  expect(screen.getByRole('switch', { name: /hanky pocket on my avatar/i })).toBeInTheDocument();
});
```

If the file does not already import `userEvent`, add `import userEvent from '@testing-library/user-event';`.

- [ ] **Step 3: Run, expect FAIL**

Run: `npx vitest run src/components/profile/settings/__tests__/PrivacyTab.test.tsx`
Expected: the two new tests FAIL (switch not found).

- [ ] **Step 4: Implement the switches**

In `PrivacyTab.tsx`, add to `PrivacyTabProps`:

```ts
  /** Only members who wear a hanky code see the avatar-pin switch. */
  showHankyToggle?: boolean;
```

Add `showHankyToggle = false,` to the destructured props of `PrivacyTab`. Then, directly after the `open_web` `<SwitchField … />`, add:

```tsx
              <SwitchField
                id="flags_on_avatar"
                icon={Flag}
                label="Show my flags on my avatar"
                description={`Your flags as a ring around your avatar, everywhere it shows. Seen by: ${
                  VISIBILITY_OPTIONS.find(
                    (o) => o.value === normalizeVisibility(ps.flags_visibility, 'public'),
                  )?.label ?? 'Everyone'
                }.`}
                checked={ps.flags_on_avatar === true}
                onChange={(v) => onPrivacyChange('flags_on_avatar', v)}
              />
              {showHankyToggle && (
                <SwitchField
                  id="hanky_on_avatar"
                  icon={Flag}
                  label="Show my hanky pocket on my avatar"
                  description="A small pocket in your hanky colour on your avatar. Only other opted-in 18+ members see it."
                  checked={ps.hanky_on_avatar === true}
                  onChange={(v) => onPrivacyChange('hanky_on_avatar', v)}
                />
              )}
```

(`Flag` is already imported in this file for the `flags_visibility` row.)

- [ ] **Step 5: Run, expect PASS**

Run: `npx vitest run src/components/profile/settings/__tests__/PrivacyTab.test.tsx`
Expected: PASS.

- [ ] **Step 6: Pass `showHankyToggle` from the editor**

In `ProfileEditor.tsx` add the import `import { useMyHankySignals } from '@/hooks/useHankySignals';`, near the other hooks at the top of the component add:

```ts
  const { data: myHanky } = useMyHankySignals();
```

and on the `<PrivacyTab … focusField={focusField}` element inside the `section === 'privacy'` branch add the prop:

```tsx
          showHankyToggle={Object.keys(myHanky ?? {}).length > 0}
```

Run: `npx vitest run src/components/profile/__tests__/ProfileEditor.test.tsx`
Expected: PASS. If it fails because `useMyHankySignals` hits the network or has no QueryClient, add at the top of that test file:

```ts
vi.mock('@/hooks/useHankySignals', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useHankySignals')>()),
  useMyHankySignals: () => ({ data: {} }),
}));
```

- [ ] **Step 7: Pointer lines**

In `IdentityTab.tsx`, Flags card description, replace the sentence
`Shown on your profile. Up to {MAX_IDENTITY_FLAGS}. Who sees them is set under Privacy.`
with
`Shown on your profile. Up to {MAX_IDENTITY_FLAGS}. Who sees them, and whether they ring your avatar, is set under Privacy.`

In `IntimateTab.tsx`, hanky card description, replace
`Your pockets set your role: left is top, right is bottom, both is vers.`
with
`Your pockets set your role: left is top, right is bottom, both is vers. To show your pocket on your avatar, turn it on under Privacy.`

- [ ] **Step 8: Run the touched suites**

Run: `npx vitest run src/components/profile`
Expected: PASS. If an existing test asserts the old sentence verbatim, update that assertion to the new sentence.

- [ ] **Step 9: Commit**

```bash
git add src/types/profileForm.ts src/components/profile/settings/PrivacyTab.tsx src/components/profile/settings/__tests__/PrivacyTab.test.tsx src/components/profile/ProfileEditor.tsx src/components/profile/settings/IdentityTab.tsx src/components/profile/IntimateTab.tsx src/components/profile/__tests__
git commit -m "feat(settings): opt-in switches for flag ring and hanky pin on avatar"
```

---

### Task 6: Adopt on six surfaces

Each edit wraps the existing avatar element, unchanged, in `<AvatarDecor userId=… size=…>`. Add `import { AvatarDecor } from '@/components/profile/AvatarDecor';` to each file.

**Files:**
- Modify: `src/components/profile/ProfileHeader.tsx:103-110`
- Modify: `src/components/user-directory/UserDirectoryGrid.tsx:125-130`
- Modify: `src/components/messaging/chat/MessageItem.tsx:124-127`
- Modify: `src/components/groups/GroupMembersList.tsx:96-101`
- Modify: `src/components/posts/PostCard.tsx:305-310`
- Modify: `src/components/posts/CommentsSection.tsx:90-95`

- [ ] **Step 1: ProfileHeader (104px)**

```tsx
  const avatar = (
    <AvatarDecor userId={profile.user_id as string} size={104}>
      <AvatarDisplay
        avatarUrl={profile.avatar_url as string | undefined}
        avatarConfig={profile.avatar_config as AvatarConfig | undefined}
        email={profile.user_id as string}
        size="xl"
      />
    </AvatarDecor>
  );
```

- [ ] **Step 2: UserDirectoryGrid (56px)**

```tsx
                      <AvatarDecor userId={profile.user_id} size={56}>
                        <Avatar className="h-14 w-14">
                          <AvatarImage src={profile.avatar_url || undefined} alt="" />
                          <AvatarFallback className="bg-foreground text-background text-lg font-semibold">
                            {name.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      </AvatarDecor>
```

- [ ] **Step 3: MessageItem (24px, ring only)**

```tsx
            <AvatarDecor userId={message.sender_id} size={24}>
              <Avatar style={{ height: 24, width: 24 }}>
                <AvatarImage src={message.sender?.avatar_url || ''} />
                <AvatarFallback>{message.sender?.display_name?.charAt(0) || 'U'}</AvatarFallback>
              </Avatar>
            </AvatarDecor>
```

- [ ] **Step 4: GroupMembersList (40px)**

```tsx
                <AvatarDecor userId={member.user_id} size={40}>
                  <Avatar>
                    <AvatarImage src={member.profiles.avatar_url || undefined} />
                    <AvatarFallback>
                      {member.profiles.display_name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                </AvatarDecor>
```

- [ ] **Step 5: PostCard (40px)**

```tsx
            <AvatarDecor userId={post.user_id} size={40}>
              <Avatar style={{ height: 40, width: 40 }}>
                <AvatarImage src={post.profiles?.avatar_url || undefined} />
                <AvatarFallback>
                  {post.profiles?.display_name?.charAt(0)?.toUpperCase() || 'U'}
                </AvatarFallback>
              </Avatar>
            </AvatarDecor>
```

- [ ] **Step 6: CommentsSection (40px)** — only the comment author avatar at line 90, not the composer avatar at line 303:

```tsx
        <AvatarDecor userId={comment.user_id} size={40}>
          <Avatar>
            <AvatarImage src={comment.profiles?.avatar_url || undefined} />
            <AvatarFallback>
              {comment.profiles?.display_name?.charAt(0)?.toUpperCase() || 'U'}
            </AvatarFallback>
          </Avatar>
        </AvatarDecor>
```

- [ ] **Step 7: Run every suite these files have**

Run: `npx vitest run src/components/profile src/components/user-directory src/components/messaging src/components/groups src/components/posts`
Expected: PASS. A failure saying `No QueryClient set` or an unexpected network call means that suite renders the component bare; fix it by adding at the top of that test file (do not add a provider):

```ts
vi.mock('@/components/profile/AvatarDecor', () => ({
  AvatarDecor: ({ children }: { children: React.ReactNode }) => children,
}));
```

- [ ] **Step 8: Typecheck and lint**

Run: `npm run typecheck && npx eslint src/components/profile/ProfileHeader.tsx src/components/user-directory/UserDirectoryGrid.tsx src/components/messaging/chat/MessageItem.tsx src/components/groups/GroupMembersList.tsx src/components/posts/PostCard.tsx src/components/posts/CommentsSection.tsx`
Expected: both exit 0.

- [ ] **Step 9: Commit**

```bash
git add src/components/profile/ProfileHeader.tsx src/components/user-directory/UserDirectoryGrid.tsx src/components/messaging/chat/MessageItem.tsx src/components/groups/GroupMembersList.tsx src/components/posts/PostCard.tsx src/components/posts/CommentsSection.tsx
git add -u src/**/__tests__
git commit -m "feat(avatar): flag ring and hanky pin on six member surfaces"
```

---

### Task 7: Anon e2e guard

**Files:**
- Create: `e2e/avatar-decor-anon.spec.ts`

- [ ] **Step 1: Write the spec**

```ts
import { test, expect } from '@playwright/test';

/**
 * A signed-out visitor must never see a hanky pin. avatar_decor returns
 * show_hanky = false for anon, so the client never even reads
 * user_hanky_signals. The card count is the positive control: zero pins on a
 * page that rendered zero members would prove nothing.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('anon sees no hanky pin on member avatars', async ({ page }) => {
  await page.goto('/meet/members');
  await expect(page.locator('main li').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-avatar-pin]')).toHaveCount(0);
});
```

- [ ] **Step 2: Run against a local build**

Run: `npx playwright test e2e/avatar-decor-anon.spec.ts`
Expected: 1 passed. (Before Task 1's migration reaches prod, `avatar_decor` 404s, the hook errors, and no decor renders — the test still passes, which is correct: no pin.)

- [ ] **Step 3: Commit**

```bash
git add e2e/avatar-decor-anon.spec.ts
git commit -m "test(e2e): anon never sees a hanky pin"
```

---

### Task 8: Full verification and PR

- [ ] **Step 1: Whole suite, typecheck, lint**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all exit 0.

- [ ] **Step 2: See it in the browser**

Start the dev server with `preview_start` (name from `.claude/launch.json`; create an entry for `npm run dev`, port 8080, if missing). Sign in as the test user, open `/settings/privacy`, turn on "Show my flags on my avatar", then open `/user/<own id>`: the header avatar shows the ring. Screenshot it.

- [ ] **Step 3: Update the knowledge graph** (repo rule after code changes)

Run: `graphify update .`

- [ ] **Step 4: Push and open the PR**

```bash
git push -u origin HEAD
gh pr create --title "Avatar flag ring and hanky pin (opt-in)" --body "$(cat <<'EOF'
Opt-in flag ring and hanky pocket pin on member avatars.

- RPC `avatar_decor(uuid[])`: flags only with `privacy_settings.flags_on_avatar` and the existing visibility tiers; hanky permission only for signed-in viewers when the wearer set `hanky_on_avatar`. Hanky colours are read through RLS, never copied.
- `AvatarDecor` draws at view time; nothing is written to `avatar_url`.
- Six surfaces: profile header, member directory, chat messages, group members, posts, comments.
- Switches in Settings → Privacy, both off by default.

Design: docs/plans/2026-12-07-avatar-flags-hanky-design.md
Plan: docs/superpowers/plans/2026-12-07-avatar-flag-ring-hanky-pin.md

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 5: After merge, verify on prod**

1. `select name from supabase_migrations.schema_migrations where name = 'avatar_decor';` → one row (by NAME, not version).
2. Signed out, open `https://queer.guide/meet/members`: no `[data-avatar-pin]` in the DOM.
3. Signed in with flags opted in: ring visible on own profile header.

---

## Follow-ups (not in this plan)

- `InboxRailItem`, `TravelMeetCard`, `GroupPostCard`, discovery cards: need a user id at the avatar first.
- Invalidate `['avatar-decor']` when the Privacy switches save, so your own ring updates without the 5-minute stale time.
- Put the viewer's matching hanky colour first in the pin.
