import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MIGRATION = 'supabase/migrations/99991796930603_legal_verein_querverbindung.sql';
const sql = readFileSync(MIGRATION, 'utf8');

const bodies = [...sql.matchAll(/\$TERMS\$([\s\S]*?)\$TERMS\$/g)].map((m) => m[1]);
const [en, de] = bodies;

const ids = (html: string) => [...html.matchAll(/<h2 id="([^"]+)">/g)].map((m) => m[1]);
const headings = (html: string) =>
  [...html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)].map((m) => m[1].trim());

// Links into /terms that exist today (CMSRoutePage COMMON_REQUESTS,
// useActiveStation) or may exist in the wild.
const KEPT_IDS = [
  'acceptance',
  'description',
  'responsibilities',
  'content-guidelines',
  'privacy',
  'intellectual-property',
  'account-termination',
  'warranties',
  'liability',
  'governing-law',
  'changes',
];

const ALLOWED_EMAILS = new Set([
  'privacy@queer.guide',
  'legal@queer.guide',
  'security@queer.guide',
  'dmca@queer.guide',
]);

describe('legal migration for Verein Querverbindung', () => {
  it('carries an English and a German Terms body', () => {
    expect(bodies).toHaveLength(2);
    expect(en).toContain('<h1>Terms of Service</h1>');
    expect(de).toContain('<h1>Nutzungsbedingungen</h1>');
  });

  it('gives every section a unique id and keeps the ids existing links use', () => {
    for (const html of [en, de]) {
      const list = ids(html);
      expect(new Set(list).size).toBe(list.length);
      for (const id of KEPT_IDS) expect(list).toContain(id);
    }
    // Both languages share one anchor set, in the same order.
    expect(ids(de)).toEqual(ids(en));
  });

  it('types no section numbers into headings (the layout numbers stations)', () => {
    for (const html of [en, de]) {
      expect(headings(html).filter((h) => /^\d{1,2}\.\s/.test(h))).toEqual([]);
    }
  });

  it('leaves no draft placeholder or decision marker behind', () => {
    expect(sql).not.toMatch(
      /\[(DECISION|ENTSCHEID|CHECK|PRÜFEN|date|Datum|Street|Strasse|Postcode|PLZ)/,
    );
    expect(sql).not.toMatch(/link to be added|Link ergänzen|Draft for review|Entwurf zur Prüfung/);
  });

  it('uses only the agreed contact addresses and the 18+ age line', () => {
    const emails = new Set(sql.match(/[a-z0-9.+-]+@queer\.guide/gi) ?? []);
    for (const e of emails) expect(ALLOWED_EMAILS.has(e.toLowerCase())).toBe(true);
    const ages = [
      ...sql.matchAll(
        /\b(\d{2})\+|(\d{2}) or older|at least (\d{2}) years|mindestens (\d{2}) Jahre/g,
      ),
    ].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
    expect(ages.length).toBeGreaterThan(0);
    expect(ages.filter((a) => a !== '18')).toEqual([]);
  });

  it('guards the privacy and copyright edits instead of overwriting the pages', () => {
    expect(sql).toContain('raise exception \'privacy "your-rights" sentence not found');
    expect(sql).toContain("raise exception 'dmca jurisdiction sentence not found");
  });
});
