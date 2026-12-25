import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991798211558: 18 generic event hosts the 360.ch agenda feed
 * inserted as venues are soft-archived; the queer ones and a few hosts with
 * linked events are kept. Comments are stripped, because the header names every kept
 * venue and an unstripped search would match the prose.
 */

const MIGRATION = '99991798211558_agenda_360_generic_host_venues_archive';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');

const ARCHIVE = [
  '4de199de-9eb6-465c-bf42-715196c162a7', // La Canopée
  '1da65434-5660-4aa5-a107-79d69d57729d', // Le Cube
  '1c9bb04a-c0d0-4a28-827a-9141d637837d', // Zelig
  'ef37ccd8-d099-49ed-a81a-0d029255310b', // Turnhalle
  '4e21e7b6-3385-44af-92cc-14bfb7e19329', // Süd
  '2bffd994-8385-4c3a-8fac-5f3d20b0aacd', // Alhambra
  '5430dec3-1d3f-442e-b572-686ea4637897', // Plan B
  '8404e237-740a-4b73-98b5-f17ad61b1736', // L'Usine
  'f0812aa8-64f6-4aea-a599-0688e48a81d3', // Gannet
  '83d4dae2-0089-404a-8bb7-ee2bb2816659', // Audio Club
  'bfa5fdab-ae59-4b54-939d-1a682626447c', // D!Club
  '1d8da18c-6005-4e28-8302-cda50c4e5b3b', // Christ Church
  '5a91436a-625c-43cc-bff5-75c5631a8ebc', // Parc des Bastions
  'de80e131-8dbb-450a-8b29-3595818e097b', // Le Klub
  'f77f9ee5-a51d-42d1-917f-a858b1de79b4', // Piscine du Lignon
  'ae0c1fae-e42e-4230-9087-745faee7b79c', // Vidy
  '77a82b9f-4146-4b5e-8ea0-dd16b9211da5', // RKC
  'c46a169d-3de2-463b-82e6-591d982cec56', // Loco Factory
];

const KEEP = [
  '43f5d6cf-b880-4110-9993-fdb35a59fbdd', // Lestime
  'da6a8425-f6c6-48eb-bb87-c76460af6306', // Livresse
  'c755edcb-2e12-4869-a867-f8325332ddc0', // Nathan
  '95d5804a-3868-45eb-9e9b-dbfdaef9da01', // Cruising Canyon
  '206d536e-ce03-46a0-a611-bcd189508e59', // Pink Beach Sauna
  'e51d3889-810e-4f26-bd32-4b3727d2257d', // Juragai
  'f8346084-0907-4a83-8a9c-98374e2075a9', // MAD
  '8ef5aa59-f130-49f8-a32c-b7ce6e7a9e64', // Aqualis
];

const list = sql.slice(sql.indexOf('insert into _host_archive'), sql.indexOf('do $pre$'));
const update = sql.slice(sql.indexOf('update public.venues'), sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe(MIGRATION, () => {
  it('archives exactly the 18 hand-read generic hosts', () => {
    expect(list.match(/'[0-9a-f-]{36}'/g)?.length).toBe(18);
    for (const id of ARCHIVE) expect(list).toContain(`'${id}'`);
  });

  it('never lists a kept queer venue or event host', () => {
    for (const id of KEEP) expect(list).not.toContain(id);
  });

  it('soft-archives reversibly and never deletes', () => {
    expect(update).toMatch(/review_status = 'archived'/);
    expect(update).toMatch(/seo_indexable = false/);
    expect(update).toMatch(/'before', jsonb_build_object\('review_status', v\.review_status, 'seo_indexable', v\.seo_indexable\)/);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
  });

  it('skips rows that moved since review', () => {
    expect(update).toMatch(/and v\.review_status = 'approved'/);
    expect(update).toMatch(/and v\.duplicate_of_id is null/);
    expect(update).not.toMatch(/events/);
  });

  it('postconditions raise on a still-published host, a missing snapshot, or a swept keeper', () => {
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'agenda_360_host_archive P1/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'agenda_360_host_archive P2/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'agenda_360_host_archive P3/);
    for (const id of KEEP) expect(verify).toContain(id);
  });
});
