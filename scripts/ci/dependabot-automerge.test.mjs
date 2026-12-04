import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/dependabot-automerge.yml', 'utf8'));
const step = workflow.jobs.automerge.steps[0];
const execute = new (Object.getPrototypeOf(async function () {}).constructor)(
  'github', 'context', 'core', 'require', step.with.script,
);
const repository = 'tmaeder/queer-guide-hub';
const sha = 'a'.repeat(40);

async function inspect({ changeRun, changePR, changeContext, candidates = [{ number: 42 }] } = {}) {
  const run = {
    event: 'pull_request', status: 'completed', conclusion: 'success',
    repository: { full_name: repository }, head_repository: { full_name: repository },
    path: '.github/workflows/ci.yml', head_sha: sha,
  };
  const pr = {
    number: 42, state: 'open', draft: false,
    user: { login: 'dependabot[bot]', id: 49699333, type: 'Bot' },
    base: { repo: { full_name: repository }, ref: 'main' },
    head: { repo: { full_name: repository }, sha }, auto_merge: null,
  };
  const context = {
    repo: { owner: 'tmaeder', repo: 'queer-guide-hub' }, ref: 'refs/heads/main',
    eventName: 'workflow_run',
    payload: { repository: { default_branch: 'main' }, workflow_run: { id: 123 } },
  };
  changeRun?.(run);
  changePR?.(pr);
  changeContext?.(context);
  const commands = [];
  const logs = [];
  const associated = () => {};
  const github = {
    rest: {
      actions: { getWorkflowRun: async (args) => {
        assert.equal(args.run_id, 123);
        return { data: run };
      } },
      pulls: { get: async (args) => {
        assert.equal(args.pull_number, 42);
        return { data: pr };
      } },
      repos: { listPullRequestsAssociatedWithCommit: associated },
    },
    paginate: async (method, args) => {
      assert.equal(method, associated);
      assert.equal(args.commit_sha, sha);
      return candidates;
    },
  };
  await execute(github, context, { info: (message) => logs.push(message) }, (name) => {
    assert.equal(name, 'node:child_process');
    return { execFileSync: (...args) => commands.push(args) };
  });
  return { commands, logs };
}

test('trusted job has no checkout, artifacts, installs, PAT or target trigger', () => {
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.on.workflow_run, { workflows: ['CI'], types: ['completed'] });
  assert.equal(workflow.on.pull_request_target, undefined);
  assert.deepEqual(workflow.jobs.automerge.permissions, {
    actions: 'read', contents: 'write', 'pull-requests': 'write',
  });
  assert.equal(workflow.jobs.automerge.steps.length, 1);
  assert.match(step.uses, /^actions\/github-script@[a-f0-9]{40}$/);
  assert.deepEqual(step.env, {
    GH_REPO: '${{ github.repository }}', GH_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
  });
  assert.doesNotMatch(step.with.script, /\$\{\{|--admin|downloadArtifact|checkout/);
});

test('official bot and exact successful head enable protected auto-merge', async () => {
  const { commands } = await inspect();
  assert.deepEqual(commands, [['gh', ['pr', 'merge', '42', '--auto', '--squash',
    '--match-head-commit', sha], { stdio: 'inherit' }]]);
});

for (const [name, changePR] of [
  ['human author', (pr) => { pr.user.login = 'human'; }],
  ['forged bot ID', (pr) => { pr.user.id = 123; }],
  ['non-bot account', (pr) => { pr.user.type = 'User'; }],
  ['fork', (pr) => { pr.head.repo.full_name = 'attacker/fork'; }],
  ['deleted head repository', (pr) => { pr.head.repo = null; }],
  ['foreign base repository', (pr) => { pr.base.repo.full_name = 'other/repo'; }],
  ['unexpected base branch', (pr) => { pr.base.ref = 'release'; }],
  ['new untested head', (pr) => { pr.head.sha = 'b'.repeat(40); }],
  ['closed PR', (pr) => { pr.state = 'closed'; }],
  ['draft', (pr) => { pr.draft = true; }],
  ['existing auto-merge setting', (pr) => { pr.auto_merge = { merge_method: 'MERGE' }; }],
]) {
  test(`does not mutate ${name}`, async () => {
    assert.deepEqual((await inspect({ changePR })).commands, []);
  });
}

for (const [name, changeRun] of [
  ['failed CI', (run) => { run.conclusion = 'failure'; }],
  ['unfinished CI', (run) => { run.status = 'in_progress'; }],
  ['push run', (run) => { run.event = 'push'; }],
  ['foreign repository', (run) => { run.repository.full_name = 'other/repo'; }],
  ['fork CI', (run) => { run.head_repository.full_name = 'attacker/fork'; }],
  ['deleted run head repository', (run) => { run.head_repository = null; }],
  ['unexpected workflow', (run) => { run.path = '.github/workflows/untrusted.yml'; }],
  ['malformed head', (run) => { run.head_sha = '--admin'; }],
]) {
  test(`rejects ${name}`, async () => {
    assert.deepEqual((await inspect({ changeRun })).commands, []);
  });
}

test('manual dispatch always stays dry even for a qualifying bot PR', async () => {
  const { commands, logs } = await inspect({ changeContext(context) {
    context.eventName = 'workflow_dispatch';
    context.payload.inputs = { run_id: '123' };
  } });
  assert.deepEqual(commands, []);
  assert.ok(logs.some((message) => message.includes('qualifies')));
});

test('non-default-branch code and invalid run IDs fail closed', async () => {
  await assert.rejects(inspect({ changeContext(context) { context.ref = 'refs/heads/unsafe'; } }), /default branch/);
  await assert.rejects(inspect({ changeContext(context) { context.payload.workflow_run.id = 'bad'; } }), /Invalid CI run ID/);
});

test('no associated PRs is a successful no-op', async () => {
  assert.deepEqual((await inspect({ candidates: [] })).commands, []);
});
