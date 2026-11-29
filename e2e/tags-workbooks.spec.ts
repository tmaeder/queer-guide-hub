/**
 * Output-level guard for the glossary workbooks, against prod.
 *
 * WHAT THIS ASSERTS THAT NO UNIT TEST CAN
 *
 * The unit guard reads migration source and component source. It cannot tell
 * you what a crawler is actually served. The single most important property of
 * this feature is that a workbook PROMPT is public content while an ANSWER
 * never leaves its owner, and the crawler surface is where a leak would show
 * up — `functions/_lib/detail.ts` fetches with the SERVICE ROLE, which bypasses
 * RLS entirely, so RLS is not what protects the answers there. What protects
 * them is that the renderer never reads the table at all. That absence is only
 * observable from outside.
 *
 * EVERY NEGATIVE ASSERTION HERE CARRIES A POSITIVE CONTROL
 *
 * "No answer text in the HTML" is equally true of a page that rendered nothing
 * — a 404, a sign-in gate, an outage. So each case first proves the page
 * rendered its own prose, then asserts the absence. Without that pairing this
 * whole file would pass against a dead route, which is the failure mode this
 * repo has recorded repeatedly.
 *
 * ANON-READABILITY WAS MEASURED, NOT ASSUMED
 *
 * All five host terms carry `is_sensitive = false` and `verification_status`
 * in ('reviewed','auto'), so `tag_is_anon_gated` is false for each and the
 * crawler gets a real page rather than the sign-in fallback. Measured on prod
 * before this file was written — a sensitive term would serve
 * `gatedDetailResult()` and every assertion below would pass vacuously.
 *
 * THE FIRST VERSION OF THIS FILE USED THE WRONG CONTROL, AND ITS CONTROL IS
 * WHAT CAUGHT THAT.
 *
 * It asserted `data-prerendered="bot-ua"` and an `<article>`, and failed on all
 * five hosts after the merge. The reason is one line in the middleware:
 *
 *     const isBot = indexable && isBotUserAgent(...)
 *
 * The bot branch — the whole prerendered-article path — fires only for an
 * INDEXABLE page. Measured on prod, all five hosts are deindexed: four are
 * `publication_role='utility'`, which a trigger forces to
 * `seo_indexable=false`, and `consensual-non-consent-cnc` is deindexed for an
 * unrelated earlier reason (`kinktionary-verbatim-overlap-deindex`). A
 * deindexed tag therefore gets NO article at all, and the control could never
 * pass. The same was true of `/tags/hiv`, which is what proved it was not
 * about these tags.
 *
 * That is a STRONGER result than the file originally claimed — a crawler
 * receives no article body for these pages, so a prompt cannot leak into one —
 * but it has to be asserted with a control that can actually pass. So the
 * control is now the META DESCRIPTION carrying the tag's OWN prose, which
 * proves the Function ran AND resolved this specific tag.
 *
 * The article assertion is kept CONDITIONALLY, because a host term may be
 * re-indexed later: if `data-prerendered` is present, the no-prompt assertion
 * is additionally applied inside the article, where it stops being vacuous.
 */

import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL ?? 'https://queer.guide';
const CRAWLER = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

/**
 * The five host terms, the workbook each carries, and a fragment of that tag's
 * OWN description — the positive control. Taken from `unified_tags.description`
 * on prod, so a match proves the Function resolved this specific tag rather
 * than serving a generic shell.
 */
const HOSTS = [
  {
    tag: 'negotiation',
    workbook: 'contract-preparation',
    ownProse: 'discussing and establishing boundaries',
  },
  {
    tag: 'consensual-non-consent-cnc',
    workbook: 'cnc-negotiation-menu',
    ownProse: 'agrees in advance',
  },
  { tag: 'scene', workbook: 'scene-plan', ownProse: 'kink activity' },
  { tag: 'chastity', workbook: 'chastity-first-four-days', ownProse: 'sexual release' },
  { tag: 'kink-burnout', workbook: 'burnout-reset', ownProse: 'set of chores' },
] as const;

/**
 * Prompt fragments that exist ONLY in `tag_workbook_steps.prompt_md`. If any of
 * these reaches a crawler, the band has grown a server-side emission.
 *
 * Deliberately phrases a reader would never find in ordinary tag prose, so a
 * match is evidence rather than coincidence.
 */
const PROMPT_FRAGMENTS = [
  'What are you afraid this will cost you?',
  'What is off the table permanently',
  'How does either of you end this',
  'What is this four days for?',
  'Which rituals are holding something up',
  'What would make you stop early even without a safeword?',
];

async function crawl(path: string) {
  const res = await fetch(`${BASE}${path}`, { headers: { 'User-Agent': CRAWLER } });
  return { status: res.status, html: await res.text() };
}

test.describe('workbook prompts never reach a crawler', () => {
  for (const { tag, ownProse } of HOSTS) {
    test(`/tags/${tag} serves its own prose and no workbook prompt`, async () => {
      const { status, html } = await crawl(`/tags/${tag}`);
      expect(status, `/tags/${tag} did not render`).toBe(200);

      // ── POSITIVE CONTROL ──────────────────────────────────────────────────
      // "No prompt text" is equally true of a 404, a sign-in gate or an
      // outage. This proves the Function ran AND resolved THIS tag: the meta
      // description carries the term's own definition out of the database.
      expect(html, `/tags/${tag} did not serve its own description`).toContain(ownProse);
      expect(html).toContain('<title>');

      // ── THE ASSERTION ─────────────────────────────────────────────────────
      for (const fragment of PROMPT_FRAGMENTS) {
        expect(html, `workbook prompt leaked to a crawler: "${fragment}"`).not.toContain(fragment);
      }
      // Nor any trace of the tables themselves.
      expect(html).not.toContain('tag_workbook');
      expect(html).not.toContain('get_tag_workbooks');

      // ── AND IF THIS TERM IS EVER RE-INDEXED ───────────────────────────────
      // All five are deindexed today, so the bot branch does not fire and
      // there is no article to search. Should one be re-indexed the article
      // appears and this stops being vacuous, which is why it is conditional
      // rather than deleted.
      if (html.includes('data-prerendered="bot-ua"')) {
        const article = html.slice(html.indexOf('<article'), html.indexOf('</article>'));
        expect(article.length, 'prerendered but the article is empty').toBeGreaterThan(50);
        for (const fragment of PROMPT_FRAGMENTS) {
          expect(
            article,
            `prompt leaked into the prerendered article: "${fragment}"`,
          ).not.toContain(fragment);
        }
      }
    });
  }

  test('a deindexed host term is served noindex, which is WHY it has no article', async () => {
    // Pins the mechanism the controls above depend on, so a future reader does
    // not re-add a `data-prerendered` assertion and conclude the page is
    // broken. The middleware reads: isBot = indexable && isBotUserAgent(...).
    const { html } = await crawl('/tags/negotiation');
    expect(html).toContain('noindex');
    expect(html).not.toContain('data-prerendered="bot-ua"');
  });
});

test.describe('the runner is gated and unlisted', () => {
  for (const { workbook } of HOSTS) {
    test(`/tools/workbook/${workbook} shows no prompt to an anonymous visitor`, async () => {
      const { status, html } = await crawl(`/tools/workbook/${workbook}`);
      // The SPA shell answers 200 for any in-app route; what matters is that
      // the body carries no prompt and no answer.
      expect(status).toBeLessThan(500);
      for (const fragment of PROMPT_FRAGMENTS) {
        expect(html, `the runner leaked "${fragment}" to an anonymous request`).not.toContain(
          fragment,
        );
      }
    });
  }

  test('neither /tools/workbook nor /tools/checklist is in the sitemap', async () => {
    const res = await fetch(`${BASE}/sitemap-static.xml`);
    expect(res.status).toBe(200);
    const xml = await res.text();
    // POSITIVE CONTROL: the sitemap has real entries, so the absences below
    // are not an empty document.
    expect(xml).toContain('<loc>');
    expect(xml.match(/<loc>/g)!.length).toBeGreaterThan(5);

    expect(xml).not.toContain('tools/workbook');
    expect(xml).not.toContain('tools/checklist');
  });

  test('the glossary sitemap does not list a deindexed host term', async () => {
    // All five hosts are publication_role='utility', which forces
    // seo_indexable=false, and sitemap-tags filters on it. A host term
    // appearing here would mean the role gate stopped applying.
    const res = await fetch(`${BASE}/sitemap-tags.xml`);
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('<loc>'); // control: the sitemap is populated
    for (const { tag } of HOSTS) {
      expect(xml, `${tag} is deindexed but listed in the tag sitemap`).not.toContain(
        `/tags/${tag}<`,
      );
    }
  });
});

test.describe('the reveal RPCs are not reachable anonymously', () => {
  // Both are `revoke all ... from public, anon` + `grant execute to
  // authenticated`, so an unauthenticated POST must be refused rather than
  // returning an empty result — an empty 200 here would mean anon holds EXECUTE
  // and is simply seeing no rows, which is a very different posture.
  const ANON = process.env.E2E_SUPABASE_ANON_KEY;
  const URL = process.env.E2E_SUPABASE_URL;

  test('workbook_compare refuses an anonymous caller', async () => {
    test.skip(!ANON || !URL, 'needs E2E_SUPABASE_URL + E2E_SUPABASE_ANON_KEY');
    const res = await fetch(`${URL}/rest/v1/rpc/workbook_compare`, {
      method: 'POST',
      headers: {
        apikey: ANON!,
        Authorization: `Bearer ${ANON}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        p_workbook_id: '00000000-0000-0000-0000-000000000000',
        p_other: '00000000-0000-0000-0000-000000000000',
      }),
    });
    // 401/403 (no privilege) or 404 (PostgREST hides a function anon cannot
    // execute). Never 200.
    expect([401, 403, 404]).toContain(res.status);
  });

  test('but get_tag_workbooks IS reachable anonymously — the content half', async () => {
    // The mirror. If this were also refused, the band could never render for a
    // signed-out reader and every absence above would be meaningless.
    test.skip(!ANON || !URL, 'needs E2E_SUPABASE_URL + E2E_SUPABASE_ANON_KEY');
    const res = await fetch(`${URL}/rest/v1/rpc/get_tag_workbooks`, {
      method: 'POST',
      headers: {
        apikey: ANON!,
        Authorization: `Bearer ${ANON}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_tag_id: '00000000-0000-0000-0000-000000000000' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  test('tag_workbook_answers is unreachable anonymously as a TABLE', async () => {
    // No anon grant at all, so this is refused by privilege rather than by
    // policy — a policy edit cannot re-expose it.
    test.skip(!ANON || !URL, 'needs E2E_SUPABASE_URL + E2E_SUPABASE_ANON_KEY');
    const res = await fetch(`${URL}/rest/v1/tag_workbook_answers?select=body&limit=1`, {
      headers: { apikey: ANON!, Authorization: `Bearer ${ANON}` },
    });
    expect(res.status).not.toBe(200);
  });
});
