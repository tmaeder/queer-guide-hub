// Local launchd worker. Run from a Supabase CLI directory linked to production.
// The model sees editorial text only. SQL and credentials stay outside Codex.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  qualityInput,
  qualityOutput,
  qualityPrompt,
} from '../supabase/functions/cms-ai/quality.ts';

const fallback = `exists (
  select from cron.job j cross join api_private.cms_quality_limit l
  where j.jobname='cms_saved_quality' and not j.active
  and not exists (select from cron.job_run_details d where d.jobid=j.jobid and d.start_time>l.stopped_at)
)`;
const eligible = `state='pending' and due_at<=now() and protected_revision is null
  and source_table <> 'community_submissions' and source <> '{}'::jsonb and ${fallback}`;

function query(sql) {
  if (readFileSync('supabase/.temp/project-ref', 'utf8').trim() !== 'xqeacpakadqfxjxjcewc')
    throw Error();
  const file = join(dir, 'query.sql');
  writeFileSync(file, sql, { mode: 0o600 });
  try {
    return JSON.parse(
      execFileSync(
        'supabase',
        ['db', 'query', '--linked', '--agent=no', '-o', 'json', '-f', file],
        { timeout: 45000, stdio: 'pipe', encoding: 'utf8' },
      ),
    );
  } finally {
    rmSync(file, { force: true });
  }
}

function review(source) {
  const input = qualityInput(source);
  const prompt = JSON.stringify(input.text);
  if (prompt.length > 32000) throw Error();
  const env = { HOME: process.env.HOME, PATH: process.env.PATH };
  const config = { env, cwd: dir, stdio: 'pipe', encoding: 'utf8', timeout: 150000 };
  const login = spawnSync('codex', ['login', 'status'], config);
  if (login.status !== 0 || !(login.stdout + login.stderr).includes('ChatGPT')) throw Error();
  const out = join(dir, 'output.json');
  execFileSync(
    'codex',
    [
      'exec',
      '--ignore-user-config',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--disable',
      'shell_tool',
      '-c',
      'web_search="disabled"',
      '-c',
      'forced_login_method="chatgpt"',
      '-c',
      'model_reasoning_effort="low"',
      '-o',
      out,
      '-',
    ],
    { ...config, input: qualityPrompt + '\nUse no tools. Only output JSON. Record:\n' + prompt },
  );
  const result = qualityOutput(JSON.parse(readFileSync(out, 'utf8')), input);
  if (!result) throw Error();
  return { ...result, provider: 'codex' };
}

const dir = mkdtempSync(join(tmpdir(), 'cms-quality-'));
try {
  if (process.argv.includes('--test')) {
    const result = review({ title: 'Local community breakfast', website: 'invalid' });
    if (!result.issues.some((i) => i.field === 'website')) throw Error();
    console.log('Synthetic review passed');
  } else {
    const [job] =
      query(`select source,version,source_table,source_id from public.cms_quality where ${eligible}
      and length(source::text)<=32000 order by random() limit 1`);
    if (!job) console.log('Standby');
    else {
      const output = review(job.source);
      const encode = (value) => Buffer.from(value).toString('hex');
      const saved =
        query(`update public.cms_quality set checked_at=now(),updated_at=now(),due_at=null,
        output=convert_from(decode('${encode(JSON.stringify(output))}','hex'),'UTF8')::jsonb
        where source_id=convert_from(decode('${encode(job.source_id)}','hex'),'UTF8')::uuid
        and source_table=convert_from(decode('${encode(job.source_table)}','hex'),'UTF8')
        and version=convert_from(decode('${encode(job.version)}','hex'),'UTF8')::uuid and ${eligible}
        returning state`);
      console.log(saved[0]?.state ?? 'Skipped stale review');
    }
  }
} catch (error) {
  if (process.argv.includes('--test')) console.error(error.stderr?.slice(-400));
  console.error('Quality unavailable. Pending records retained.');
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
