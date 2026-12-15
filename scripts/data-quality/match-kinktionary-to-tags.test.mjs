import test from 'node:test';
import assert from 'node:assert/strict';
import { matchKinktionaryTerms } from './match-kinktionary-to-tags.mjs';

const term = (name) => ({ term: name, section: 'roles', href: `/kinktionary/roles/${name}` });
const tag = (id, name, extra = {}) => ({
  id, name, slug: name.toLowerCase().replaceAll(' ', '-'), status: 'active',
  description: 'An original description of this specific community concept.',
  ...extra,
});
const run = (terms, tags, aliases = []) => matchKinktionaryTerms({ terms: terms.map(term) }, tags, aliases);

test('follows all merge hops and refuses a cycle or broken target', () => {
  const result = run(['Old', 'Cycle', 'Broken'], [
    tag('1', 'Old', { status: 'merged', merged_into_id: '2' }),
    tag('2', 'Middle', { status: 'merged', merged_into_id: '3' }), tag('3', 'Current'),
    tag('4', 'Cycle', { status: 'merged', merged_into_id: '5' }),
    tag('5', 'Loop', { status: 'merged', merged_into_id: '4' }),
    tag('6', 'Broken', { status: 'merged', merged_into_id: 'absent' }),
  ]);
  assert.equal(result.merged[0].slug, 'current');
  assert.equal(result._summary.active_coverage, 1);
  assert.equal(result.unresolved.length, 2);
});

test('rejected and pending aliases never count as coverage', () => {
  for (const review_status of ['auto', 'pending', 'rejected']) {
    const result = run(['Footjob'], [tag('1', 'Foot Worship')], [
      { alias_name: 'Footjob', alias_slug: 'footjob', canonical_tag_id: '1', review_status },
    ]);
    assert.equal(result.absent.length, 1);
    assert.equal(result._summary.active_coverage, 0);
  }
});

test('a deprecated duplicate can resolve through an approved live alias', () => {
  const result = run(['Genderfluid'], [
    tag('1', 'Genderfluid', { status: 'deprecated' }), tag('2', 'Gender Fluid'),
  ], [{ alias_slug: 'genderfluid', canonical_tag_id: '2', review_status: 'approved' }]);
  assert.equal(result.alias[0].slug, 'gender-fluid');
  assert.equal(result._summary.active_coverage, 1);
});

test('same-name collisions and ambiguous aliases need reading', () => {
  const result = run(['Shared', 'Other'], [
    tag('1', 'Shared', { slug: 'first' }), tag('2', 'Shared', { slug: 'second' }),
  ], [
    { alias_slug: 'other', canonical_tag_id: '1', review_status: 'approved' },
    { alias_slug: 'other', canonical_tag_id: '2', review_status: 'approved' },
  ]);
  assert.equal(result.unresolved.length, 2);
  assert.equal(result._summary.active_coverage, 0);
});

test('word resemblance and removed parentheticals never prove equivalence', () => {
  const result = run(['Footjob', 'Top (Rope)'], [tag('1', 'Foot Worship'), tag('2', 'Top')]);
  assert.equal(result.absent.length, 2);
});

test('a link-only body and review flags are not a validated definition', () => {
  const result = run(['Example'], [tag('1', 'Example', {
    description: null, short_description: null,
    long_description: '<p>For related reading, see <a href="/tags/other">another guide with a long title</a>.</p>',
    human_reviewed: true, source_review_status: 'required_missing',
  })]);
  assert.equal(result._summary.covered_without_description, 1);
  assert.equal(result._summary.covered_without_body, 1);
  assert.equal(result.active[0].needs_semantic_review, true);
});

test('counts every source page even when two names resolve to one concept', () => {
  const result = run(['Example', 'Alternative'], [tag('1', 'Example')], [
    { alias_slug: 'alternative', canonical_tag_id: '1', review_status: 'approved' },
  ]);
  assert.equal(result._summary.terms, 2);
  assert.equal(result._summary.active_coverage, 2);
  assert.equal(result._summary.unique_active_tags, 1);
});

test('automated semantic checks do not assert human review or resolve missing evidence', () => {
  const result = run(['Example'], [tag('1', 'Example', {
    human_reviewed: false, source_review_status: 'required_missing',
    automatic_semantic_review: { passed: true }, automatic_final_edit: { passed: true },
  })]);
  assert.equal(result.active[0].semantic_review_method, 'automated');
  assert.equal(result._summary.covered_needing_semantic_review, 0);
  assert.equal(result._summary.covered_needing_human_review, 1);
  assert.equal(result._summary.covered_needing_source_review, 1);
});
