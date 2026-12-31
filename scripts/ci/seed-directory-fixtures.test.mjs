import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { directoryFixtureSql } from './seed-directory-fixtures.mjs';

test('directory route controls are loopback-only, idempotent and preserve existing rows', async () => {
  assert.throws(() => directoryFixtureSql('postgres://db.example.test/test'), /loopback/);
  const db = new PGlite();
  try {
    await db.exec(`
      create table cities(id uuid, country_id uuid, slug text);
      insert into cities values(gen_random_uuid(), gen_random_uuid(), 'london');
      create table organizations(id uuid primary key,name text,slug text unique,status text,
        website text,website_domain text,address text,description text,editorial_long text,primary_venue_id uuid);
      create table venues(id uuid primary key,name text,slug text unique,category text,review_status text,
        address text,description text,website text,organization_id uuid,is_featured boolean,data_source text,images text[],city_id uuid,country_id uuid);
      insert into venues(id,name,slug) values(gen_random_uuid(),'Existing','lehighton');
    `);
    const sql = directoryFixtureSql('postgres://127.0.0.1/test');
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query(`select v.name,v.is_featured,v.images,o.website_domain,o.editorial_long from venues v left join organizations o
      on o.id=v.organization_id and o.primary_venue_id=v.id order by v.slug`);
    assert.equal(rows.length, 5);
    assert.equal(rows.filter(r => r.is_featured && r.images?.length).length, 1);
    assert.equal(rows.find(r => r.name === 'Demask').website_domain, 'demask.com');
    assert.ok(rows.find(r => r.name === 'Demask').editorial_long);
    assert.ok(rows.some(r => r.name === 'Existing'));
  } finally {
    await db.close();
  }
});
