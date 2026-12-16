import test from 'node:test';
import assert from 'node:assert/strict';
import { readWebResearch } from './read-web-research.mjs';

test('keeps a one-line indexed definition instead of discarding it with metadata', () => {
  const [source] = readWebResearch('Label (https://example.org/label)\nciteturn1search0 [wordlim: 200] Published: last year; Crawled: today; The label describes a specific concept.');
  assert.equal(source.text, 'The label describes a specific concept.');
});

test('separates result headers even when the divider touches preceding prose', () => {
  const sources = readWebResearch('Alpha (https://example.org/a)\nciteturn1search0 [wordlim: 200] Crawled: today; Alpha only.------------------------------\nBeta (https://example.org/b)\nciteturn1search1 [wordlim: 200] Crawled: today; Beta only.');
  assert.deepEqual(sources.map(s => [s.url, s.text]), [['https://example.org/a', 'Alpha only.'], ['https://example.org/b', 'Beta only.']]);
});

test('accepts an untitled result without attaching it to the previous page', () => {
  const sources = readWebResearch('Alpha (https://example.org/a)\nciteturn1search0 [wordlim: 200] Alpha only.\n(https://example.org/b)\nciteturn1search1 [wordlim: 200] Beta only.');
  assert.equal(sources.length, 2);
  assert.equal(sources[1].title, '');
  assert.equal(sources[0].text, 'Alpha only.');
});

test('retains a page-internal link marker without treating it as another search result', () => {
  const [source] = readWebResearch('Page (https://example.org/page)\nciteturn1search0 [wordlim: 200] A definition and cite3†related term.');
  assert.match(source.text, /related term/);
});

test('rejects an unparsed search citation instead of assigning its text to another URL', () => {
  assert.throws(() => readWebResearch('Page (https://example.org/page)\nciteturn1search0 [wordlim: 200] First source.\nBroken header\nciteturn1search1 Separate source.'), /Joined search results/);
});
