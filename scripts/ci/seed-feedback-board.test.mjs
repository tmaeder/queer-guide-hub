import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'libpg-query';
import { feedbackBoardSeedSql } from './seed-feedback-board.mjs';

test('feedback fixtures refuse remote or missing database targets', () => {
  for (const url of [undefined, 'postgres://example.org/postgres', 'postgres://xqeacpakadqfxjxjcewc.supabase.co/postgres']) {
    assert.throws(() => feedbackBoardSeedSql(url));
  }
});

test('synthetic feedback is idempotent and checked through the anonymous board RPC', async () => {
  const sql = feedbackBoardSeedSql('postgres://postgres@127.0.0.1:54322/postgres');
  assert.match(sql, /on conflict\(id\) do nothing/);
  assert.match(sql, /set local role anon/);
  assert.match(sql, /from public\.get_feedback_board\(\)/);
  assert.doesNotMatch(sql, /contact_email|https:\/\/|http_post|vault|\bgrant\b|\bupdate\b/i);
  await parse(sql);
});
