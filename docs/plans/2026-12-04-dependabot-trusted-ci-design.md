# Dependabot auto-merge after CI

Approved by user on 2026-12-04. Replace the blocked `pull_request_target`
trigger with a default-branch `workflow_run` after successful CI. A scheduled
scan was considered but delays updates and performs unnecessary polling.

The privileged job executes only a pinned GitHub Script action and inline
default-branch code. It checks out no code, downloads no artifacts and installs
no dependencies. It uses the existing GitHub token, with write permissions
limited to this job and Actions read access to verify the originating run.
No PAT, repository security policy or branch-protection changes.

Fetch current run and PR metadata from GitHub. Require successful completed
PR CI from the expected workflow and repository, the official Dependabot bot
identity, an open non-draft PR against the default branch, a same-repository
head and an exact successful commit match. Enable squash auto-merge through
the normal CLI with `--match-head-commit`; all required reviews and checks
remain enforced. Existing auto-merge settings remain unchanged.

Manual dispatch inspects a CI run in dry-run mode only. Fixture tests exercise
the real inline script and reject forged identities, forks, failed or stale
CI, unexpected workflows, closed/draft PRs and non-default-branch execution.
After protected merge, dispatch the dry run on the live default branch and
verify successful startup. No synthetic Dependabot PR is created for testing.

Richard Merländer remains pending user source review; content data is outside
this change. Respect the separate SEO release hold before merging.
