import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'

// On the job runtime the run id arrives in job-runner's X-Automation-Run-Id
// header, not the body. If review-research read only body.run_id,
// record_admin_review_research_run would insert a second run row beside the one
// job_finish closes, on every run.
Deno.test('review-research takes its run id through automationRunId', async () => {
  const src = (await Deno.readTextFile(new URL('./index.ts', import.meta.url)))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
  assert(
    /import\s*\{\s*automationRunId\s*\}\s*from\s*'\.\.\/review-automation\/run-id\.ts'/.test(src),
    'review-research must import automationRunId',
  )
  assertEquals((src.match(/runId\s*=\s*automationRunId\(\s*body\s*,\s*req\s*\)/g) ?? []).length, 1)
  assertEquals(/body\.run_id/.test(src), false, 'review-research must not read body.run_id directly')
  assert(/p_run_id:\s*runId/.test(src), 'the run id must still reach record_admin_review_research_run')
})
