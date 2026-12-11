# Contributing to queer.guide

Thank you for helping build a safer, more useful guide for LGBTQ+ people worldwide. Contributions of every kind are welcome: code, data, translations, design, documentation and feedback.

By participating you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs and ideas:** open an issue first, so we can agree on the approach before you invest time.
- **Security vulnerabilities:** do **not** open a public issue. Follow [SECURITY.md](SECURITY.md).
- **Bigger changes:** see the proposal process in [GOVERNANCE.md](GOVERNANCE.md).

## Privacy rules for every contribution

queer.guide serves people who may be at risk if their data leaks. These rules are not optional:

- **Never include real personal data** in issues, pull requests, screenshots, logs, test fixtures or seed data. Use clearly fictional examples.
- **No advertising, no cross-site tracking.** Analytics and error diagnostics stay first-party or consent-gated as described in the [Cookie Policy](https://queer.guide/cookies). Adding a new third-party service that receives user data needs prior Board approval and an update of the Privacy Policy.
- **Respect the gates.** Never weaken sign-in, age (18+), consent or country-safety gates, and never expose gated content (for example venues in criminalising countries or cruising spots) on public surfaces, the public API or the public MCP server.
- **No secrets in the repository.** API keys, tokens and credentials belong in environment variables or the secret store, never in code or commit history.
- **Do not publish abuse-prevention details.** Moderation rules, spam heuristics and rate-limit thresholds are kept out of the public repository. If your change touches them, contact the maintainers privately.
- New data fields need a stated purpose and a retention period in the pull request description.

## Developer Certificate of Origin (DCO)

We use the [Developer Certificate of Origin 1.1](https://developercertificate.org/) instead of a contributor licence agreement. You keep the copyright to your work.

By adding a `Signed-off-by` line to each commit, you certify that you wrote the contribution or otherwise have the right to submit it under the project's licences:

```
Signed-off-by: Your Name <you@example.org>
```

Git adds it for you with:

```sh
git commit -s
```

You may sign off with a chosen name or pseudonym, as long as it is one you use consistently and we can reach you under. Pull requests without sign-off cannot be merged.

## Workflow

1. Fork the repository and create a branch from `main`.
2. Keep each pull request focused on one change.
3. Add or update tests where it makes sense.
4. Make sure linting, type checks and tests pass locally.
5. Describe **what** changed and **why**, and link the related issue.
6. A maintainer reviews it. Please respond to review comments; we will do the same.

## Contributing data

Venue, event and resource data is governed by [DATA-LICENSE.md](DATA-LICENSE.md). Every imported record must keep its source and licence.

- By submitting data or editorial text, you grant Verein Querverbindung a non-exclusive, worldwide, royalty-free, perpetual licence to use, edit, publish and sublicense it as part of queer.guide, including under the licences in DATA-LICENSE.md. You keep your rights to your contribution.
- Only submit information that is public or that you have the right to share.
- Never add private addresses or other information that could identify individuals.
- Do not import data from sources whose licence or terms do not allow it. Record the permission you rely on, as in `docs/licences/`, before an import runs.
- Share-alike data (ODbL, CC BY-SA) keeps its licence. Do not mix it into records in a way that hides where it came from.

## Accessibility and inclusive language

- New UI must be keyboard-accessible and work with screen readers.
- Use inclusive, gender-neutral language in code, comments and UI text.

## Questions

Ask in GitHub Discussions or through the [Contact page](https://queer.guide/contact).
