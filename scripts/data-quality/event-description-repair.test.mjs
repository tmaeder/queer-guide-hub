import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEventDescription, eventDescriptionIssues, validateEventDescriptionEdit } from '../../supabase/functions/_shared/event-description.ts';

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
