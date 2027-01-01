// Separate from snapshot-fixtures.test.mjs: the DB snapshot workflow runs that file
// without installed packages, and this one needs PGlite.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { manifestSql } from './snapshot-fixtures.mjs';

test('entity tables with column grants are copied without their private columns', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create table venues(id int, slug text, name text, email text);
      create table organizations(id int, slug text, name text, email text);
      create table hotels(id int, slug text, name text, email text);
      grant select (id, slug, name) on venues, organizations, hotels to anon;
      create table cities(id int, slug text);
      grant select on cities to anon;
      create table profiles(id int, display_name text, phone text);
      grant select (id, display_name) on profiles to anon;
      create table private_notes(id int, body text);
    `);
    const { rows } = await db.query(manifestSql({ slugs: [], fullTables: [] }), [], {
      rowMode: 'array',
    });
    assert.deepEqual(
      rows.map(([table, columns]) => [table, columns]),
      [
        ['cities', 'id,slug'],
        ['hotels', 'id,slug,name'],
        ['organizations', 'id,slug,name'],
        ['venues', 'id,slug,name'],
      ],
    );
  } finally {
    await db.close();
  }
});
