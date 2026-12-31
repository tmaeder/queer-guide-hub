import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

describe('exact venue count uses allowed columns and RLS', () => {
  it('counts large visible sets while private columns and whole-row aggregates remain denied', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE authenticated;
        CREATE TABLE public.venues (id int PRIMARY KEY, city_id int, duplicate_of_id int,
          review_status text, email text, visible boolean);
        INSERT INTO venues SELECT n, 1, NULL, NULL, 'synthetic@example.invalid', true
          FROM generate_series(1,1242) n;
        INSERT INTO venues VALUES (1243,1,NULL,NULL,NULL,false),
          (1244,1,1,NULL,NULL,true), (1245,1,NULL,'archived',NULL,true), (1246,2,NULL,NULL,NULL,true);
        ALTER TABLE venues ENABLE ROW LEVEL SECURITY;
        CREATE POLICY visible ON venues FOR SELECT TO authenticated USING (visible);
        GRANT SELECT(id,city_id,duplicate_of_id,review_status,visible) ON venues TO authenticated;
        SET ROLE authenticated;
      `);
      expect(
        (
          await db.query(
            "SELECT count(*)::int n FROM venues WHERE city_id=1 AND duplicate_of_id IS NULL AND (review_status IS NULL OR review_status <> 'archived')",
          )
        ).rows,
      ).toEqual([{ n: 1242 }]);
      await expect(db.query('SELECT count(venues.*) FROM venues')).rejects.toMatchObject({
        code: '42501',
      });
      await expect(db.query('SELECT email FROM venues')).rejects.toMatchObject({ code: '42501' });
    } finally {
      await db.close();
    }
  }, 20000);
});
