import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/99991798035960_review_research_resume.sql', 'utf8');

describe('review_research resume', () => {
  it('re-enables the registry row and recreates the job-runtime cron', () => {
    expect(sql).toMatch(
      /set enabled = true, consecutive_failures = 0\s+where slug = 'review_research'/,
    );
    expect(sql).toContain("cron.schedule('review_research', '2-59/5 * * * *'");
    expect(sql).toContain("job_enqueue_automation('review_research')");
  });
});
