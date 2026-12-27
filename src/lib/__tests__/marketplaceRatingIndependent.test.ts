/** Category and protection level of a product move independently (migration *_marketplace_rating_independent_of_category). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(DIR).find((f) =>
  f.endsWith('_marketplace_rating_independent_of_category.sql'),
)!;
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

describe('marketplace rating trigger', () => {
  let db: PGlite;
  const row = async (n: number) =>
    (
      await db.query<Record<string, string | null>>(
        `select subcategory, content_rating r, content_rating_floor f, content_rating_override o from marketplace_listings where id='${id(n)}'`,
      )
    ).rows[0];
  const set = (n: number, sql: string) =>
    db.exec(`update marketplace_listings set ${sql} where id='${id(n)}'`);
  const as = (uid: string, staff: boolean) =>
    db.exec(`select set_config('t.uid','${uid}',false), set_config('t.staff','${staff}',false)`);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create schema auth; create type app_role as enum('admin','moderator','editor');
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('t.uid',true),'')::uuid$$;
      create function has_any_role_jwt(app_role[]) returns boolean language sql as $$select current_setting('t.staff',true)='true'$$;
      create function marketplace_content_rating(s text, t text, d text) returns text language sql immutable as $$
        select case when s='sex_toys' or t like '%dildo%' then 'explicit' when s='fetish_gear' then 'adult' when s='swimwear' then 'suggestive' else 'sfw' end $$;
      create table marketplace_listings(id uuid primary key, title text, description text, subcategory text,
        content_rating text, content_rating_floor text, status text default 'active');
      create function marketplace_listings_content_rating() returns trigger language plpgsql as $$ begin
        new.content_rating := public.marketplace_content_rating(new.subcategory,new.title,new.description); return new; end $$;
      create trigger zzzz_marketplace_content_rating before insert or update on marketplace_listings
        for each row execute function marketplace_listings_content_rating();
      create table entity_review_queue(id int, entity_type text default 'marketplace', field text default 'subcategory', status text,
        model text, proposed_value jsonb, entity_id uuid, reviewer_id uuid, reviewed_at timestamptz, reviewer_note text);
      insert into marketplace_listings(id,title,subcategory) values
        ('${id(1)}','MILITARY DRESS','fetish_gear'),('${id(2)}','Nipple pinchers','Jewelry'),('${id(3)}','Leggings','fetish_gear'),
        ('${id(4)}','Shirt','apparel'),('${id(5)}','Dress','fetish_gear'),('${id(6)}','Ring','fetish_gear');
      insert into entity_review_queue(id,status,model,proposed_value,entity_id,reviewed_at) values
        (1,'open','extract','{"from_rating":"adult"}','${id(1)}',null),
        (2,'open','merchant','{"from_rating":"adult"}','${id(3)}',null),
        (3,'approved','extract','{"from_rating":"explicit"}','${id(2)}','2026-12-27');`);
    await db.exec(readFileSync(join(DIR, file), 'utf8'));
  }, 60_000);
  afterAll(() => db.close());

  it('closes text-only proposals and gives back a level a machine lowered', async () => {
    const q = await db.query<{ id: number; status: string }>(
      'select id,status from entity_review_queue order by id',
    );
    expect(q.rows.map((r) => r.status)).toEqual(['rejected', 'open', 'approved']);
    expect(await row(2)).toMatchObject({ r: 'explicit', f: 'explicit' });
    expect(await row(4)).toMatchObject({ r: 'sfw', f: null });
  });

  it('a new category keeps the level, and can still raise it', async () => {
    await set(1, `subcategory='apparel'`);
    expect(await row(1)).toMatchObject({ subcategory: 'apparel', r: 'adult', f: 'adult' });
    await set(1, `subcategory='sex_toys'`);
    expect((await row(1)).r).toBe('explicit');
  });

  it('staff set the level without touching the category, and can clear it again', async () => {
    await as(id(99), true);
    await set(3, `content_rating_override='sfw'`);
    expect(await row(3)).toMatchObject({ subcategory: 'fetish_gear', r: 'sfw' });
    await set(3, `content_rating_override=null`);
    expect((await row(3)).r).toBe('adult');
    await as('', false);
  });

  it('drops the staff level when the text becomes stricter, keeps it otherwise', async () => {
    await set(5, `content_rating_override='sfw'`);
    await set(5, `description='new words'`);
    expect(await row(5)).toMatchObject({ r: 'sfw', o: 'sfw' });
    await set(5, `title='Dress with dildo'`);
    expect(await row(5)).toMatchObject({ r: 'explicit', o: null });
  });

  it('a member cannot set the level', async () => {
    await as(id(7), false);
    await set(6, `content_rating_override='sfw', content_rating_floor='explicit'`);
    expect(await row(6)).toMatchObject({ r: 'adult', f: null, o: null });
    await as('', false);
  });
});
