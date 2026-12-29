import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as eventDescription from '../../supabase/functions/_shared/event-description.ts';
import { extractJsonCandidates } from '../../supabase/functions/_shared/json-extract.ts';
const { cleanEventDescription, eventDescriptionIssues, validateEventDescriptionEdit } = eventDescription;

test('event cleanup preserves explicit links, email contacts, numbers and meaningful prose', () => {
  const source = '<p>Doors open at 19:30. Tickets cost 12.50.</p><p><a href="https://example.org/tickets/123">Book here</a> or <a href="mailto:team@example.org">email team</a>.</p>';
  const text = cleanEventDescription(source);
  assert.ok(text.includes('19:30')); assert.ok(text.includes('12.50'));
  assert.ok(text.includes('https://example.org/tickets/123')); assert.ok(text.includes('team@example.org'));
  assert.equal(cleanEventDescription(text), text);
  assert.equal(text.includes('<a'), false);
});
test('recovered event scanner keeps quote-aware parsing and excludes hidden/source controls', () => {
  const text = cleanEventDescription('<p title="a > b">Live music at 20.</p><div hidden>DO NOT KEEP</div><script>DO NOT KEEP</script><p>Read more</p>');
  assert.equal(text, 'Live music at 20.');
});
test('description repair still refuses changed numbers, dropped contacts and invented editorial claims', () => {
  const source = 'Doors open at 19:30. Tickets cost 12.50. Book https://example.org/tickets/123';
  const edit = description => ({ description, language: 'en', review: false });
  assert.deepEqual(validateEventDescriptionEdit(source, edit(source)), []);
  assert.ok(validateEventDescriptionEdit(source, edit(source.replace('19:30', '20:30'))).includes('numeric_fact_changed'));
  assert.ok(validateEventDescriptionEdit(source, edit(source.replace('https://example.org/tickets/123', ''))).includes('contact_removed'));
  assert.ok(validateEventDescriptionEdit(source, edit(source + ' Accessibility is not specified.')).includes('editorial_commentary'));
  assert.deepEqual(validateEventDescriptionEdit(source, { ...edit(source), review: true }), ['editorial_review']);
});
test('edition conflicts remain reviewable; historical context stays qualified', () => {
  assert.ok(eventDescriptionIssues('This edition will run on 20 June 2025.', 'Pride 2026').includes('edition_conflict'));
  assert.equal(eventDescriptionIssues('Founded in 2001. This edition runs on 20 June 2026.', 'Pride 2026').includes('edition_conflict'), false);
});

test('explicit creation-year history does not conflict with the current event edition', () => {
  const title = 'Paris Tournament 2027';
  const source = '<p>The 20th Tournoi International de Paris (TIP) takes place from 14 to 16 May 2027.</p><p>Created in 2004 by the Fédération Sportive LGBT+, this inclusive multisport tournament promotes participation and respectful competition regardless of identity.</p>';
  const cleaned = cleanEventDescription(source);
  assert.equal(eventDescriptionIssues(cleaned, title, 'en').includes('edition_conflict'), false);
  assert.equal(cleanEventDescription(cleaned), cleaned);
  assert.deepEqual(validateEventDescriptionEdit(source, {description: cleaned, language:'en', review:false}, title), []);
});

test('creation-year exception does not cover ambiguous edition wording or other wrong-year schedules', () => {
  const title = 'Paris Tournament 2027';
  for (const description of [
    'Created in 2004, the tournament will take place in May 2026.',
    'Created in 2004, the tournament takes place in May 2026.',
    'Created in 2004, the tournament returns in 2026.',
    'Created in 2004, the 2026 tournament welcomes everyone.',
    'Created for the 2026 edition.',
    'Created in 2026 edition.',
    'Created in 2026 for the tournament.',
    'Created in 2026–27.',
    'Created in 2004, the tournament returns in 2004.',
  ]) assert.ok(eventDescriptionIssues(description, title, 'en').includes('edition_conflict'), description);
});

test('unknown language metadata requires verification, while prose validation stays independent', () => {
  const text = 'Line-up: Alex B2B Morgan.';
  assert.deepEqual(eventDescriptionIssues(text, '', null), ['needs_english']);
  assert.deepEqual(eventDescriptionIssues(text, '', 'fr'), ['needs_english']);
  assert.deepEqual(eventDescriptionIssues(text, '', 'en'), []);
  assert.deepEqual(eventDescriptionIssues(text), []);
  assert.ok(eventDescriptionIssues('Bienvenue avec notre équipe pour notre communauté.', '', 'en').includes('needs_english'));
});

test('real worker verifies unknown English metadata before native completion and preserves the pending fast path', async () => {
  const filename = new URL('../../supabase/functions/event-description-cleanup/index.ts', import.meta.url);
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const scenario of [
    { stage: 'editorial', language: null, expectedState: 'done', expectedModels: 1, applied: 1 },
    { stage: 'editorial', language: null, expectedState: 'review', expectedModels: 1, applied: 0, verified: false },
    { stage: 'pending', language: null, expectedState: 'editorial', expectedModels: 0, applied: 0 },
    { stage: 'editorial', language: 'en', expectedState: 'done', expectedModels: 0, applied: 1 },
  ]) {
    const description = 'Line-up: Alex B2B Morgan. Doors open at 19:30. Tickets cost 12.50.\nhttps://one.example.com/a\nhttps://two.example.com/b\nhttps://three.example.com/c\nhttps://four.example.com/d';
    const item = { id: '00000000-0000-4000-8000-000000000001', title: 'Club night', description,
      content_language: scenario.language, start_date: null,
      ...(scenario.stage === 'editorial' ? { source_repair_evidence: { case_id: 'case', lease_token: 'lease' } } : {}),
    };
    const calls = [], models = [], budgets = [];
    const db = { async rpc(name, args) {
      calls.push({ name, args });
      if (['claim_event_description_jobs', 'claim_event_description_review_repairs'].includes(name)) return { data: [item], error: null };
      if (name === 'event_description_cached_edit') return { data: null, error: null };
      if (name === 'remember_event_description_edit' || name === 'release_review_source_verification') return { data: true, error: null };
      if (name === 'apply_event_description_cleanup') {
        // Match the native SQL contract: done requires verified English metadata.
        const accepted = args.p_patches.filter(p => p.state === 'done' && (p.language ?? p.expected.content_language) === 'en');
        return { data: accepted.length, error: null };
      }
      throw new Error('Unexpected RPC ' + name);
    } };
    const dependencies = {
      '../_shared/supabase-client.ts': {
        getServiceClient: () => db, requireInternalOrAdmin: async () => ({}),
        jsonResponse: (data, status) => new Response(JSON.stringify(data), { status }),
        errorResponse: (error, status) => new Response(JSON.stringify({ error }), { status }),
        corsResponse: () => new Response('ok'),
      },
      '../_shared/event-description.ts': eventDescription,
      '../_shared/openai-client.ts': { chatCompletion: async (_db, args) => {
        models.push(args);
        return { content: JSON.stringify(args.callerFn.endsWith(':verify')
          ? { faithful: true, english: scenario.verified !== false, practical_details_preserved: true }
          : { description, language: 'en', review: false }) };
      } },
      '../_shared/cf-model-map.ts': { CF_MODEL_STRONG: 'synthetic-model' },
      '../_shared/llm-budget.ts': { consumeLlmBudget: async (_db, _caller, amount) => {
        budgets.push(amount); return { allowed: true, degraded: false };
      } },
      '../_shared/json-extract.ts': { extractJsonCandidates },
      '../_shared/report-api-error.ts': { withErrorReporting: (_name, handler) => handler },
    };
    let handler;
    runInNewContext(compiled, { exports: {}, Response, console,
      Deno: { serve: value => { handler = value; } },
      require: name => { if (!(name in dependencies)) throw new Error('Unexpected import ' + name); return dependencies[name]; },
    }, { filename: filename.pathname, timeout: 1000 });
    const response = await handler(new Request('https://example.org/cleanup', { method: 'POST',
      body: JSON.stringify({ stage: scenario.stage, source_repair: true }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.applied, scenario.applied);
    const patch = calls.find(c => c.name === 'apply_event_description_cleanup').args.p_patches[0];
    assert.equal(patch.state, scenario.expectedState);
    assert.equal(patch.description, description);
    assert.equal(models.length, scenario.expectedModels);
    assert.deepEqual(budgets, scenario.expectedModels ? [1] : []);
    if (scenario.expectedModels && scenario.expectedState === 'done') assert.equal(patch.language, 'en');
    if (scenario.verified === false) assert.ok(patch.issues.includes('faithfulness_review'));
    assert.equal(calls.filter(c => c.name === 'release_review_source_verification').length, scenario.stage === 'editorial' ? 1 : 0);
  }
});

test('language detection ignores contact URLs and emails while retaining real foreign prose', () => {
  const contacts = 'https://one.example.com/a https://two.example.com/b https://three.example.com/c https://four.example.com/d';
  assert.deepEqual(eventDescriptionIssues('Line-up: Alex B2B Morgan. ' + contacts), []);
  assert.deepEqual(eventDescriptionIssues('Line-up: Alex. soundcloud.com/alex soundcloud.com/morgan soundcloud.com/chris soundcloud.com/sam'), []);
  assert.deepEqual(eventDescriptionIssues('Tickets: a@example.com b@example.com c@example.com d@example.com'), []);
  assert.deepEqual(eventDescriptionIssues('Book here https://example.org/東京大阪京都横浜札幌名古屋'), []);
  assert.ok(eventDescriptionIssues('Bienvenue avec notre équipe pour notre communauté. ' + contacts).includes('needs_english'));
  assert.ok(eventDescriptionIssues('東京大阪京都横浜札幌名古屋').includes('needs_english'));
});
