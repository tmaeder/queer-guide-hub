# Governance

queer.guide is a community-led, privacy-first project. This document explains who decides what, and how.

## Steward

The project is stewarded by **Verein Querverbindung**, an association under Swiss law (Art. 60 ff. ZGB) with its seat in Zurich.

The association holds:

- the code repositories and the GitHub organisation (the repository currently lives under the personal account `tmaeder` and is to be transferred)
- the domain `queer.guide` and all related domains
- the name and logo "queer.guide" (see [TRADEMARKS.md](TRADEMARKS.md))
- the production infrastructure and all personal data processed by the official service

Contributors keep the copyright to their contributions. The code is licensed under the
[GNU Affero General Public License v3.0](LICENSE), the data and content under the terms in
[DATA-LICENSE.md](DATA-LICENSE.md).

## Transition to the association

Queer Guide was built by Tobias Mäder before Verein Querverbindung was founded in Zurich on 9 December 2026. Until the transfer is complete:

- Tobias Mäder grants Verein Querverbindung a licence to use, operate and further develop the existing code, content and brand, and the right to publish the code under the licence in [LICENSE](LICENSE). **[to be confirmed in a written agreement]**
- Domain, GitHub repository, Supabase, Cloudflare and other accounts are transferred to the association, or held in trust for it, as set out in that agreement.

## Roles

| Role | Who | Responsibilities |
|---|---|---|
| **Contributor** | Anyone who opens an issue, a pull request or a discussion | Follows the [Code of Conduct](CODE_OF_CONDUCT.md) and [CONTRIBUTING.md](CONTRIBUTING.md) |
| **Maintainer** | Appointed by the Board | Reviews and merges pull requests, triages issues, cuts releases, for one or more areas (e.g. web app, maps, search, mobile, data) |
| **Security team** | At least two maintainers named by the Board | Handles vulnerability reports according to [SECURITY.md](SECURITY.md) |
| **Community moderators** | Named by the Board, not necessarily maintainers | Enforce the Code of Conduct |
| **Board (Vorstand)** | Elected by the General Assembly of Verein Querverbindung | Sets direction and priorities, appoints and removes maintainers and moderators, decides on licences, trademarks and anything affecting user privacy |

The current maintainers are listed in [MAINTAINERS.md](MAINTAINERS.md).

## How decisions are made

1. **Everyday changes** (bug fixes, small features, docs): one approving review by a maintainer of the affected area, no open objections. Maintainers may not approve their own pull requests.
2. **Significant changes** (new features, new dependencies or third-party services, changes to data models or public APIs): proposed in an issue labelled `proposal`, open for at least **7 days**, then decided by the maintainers by lazy consensus. If a maintainer objects and no agreement is reached, the Board decides.
3. **Reserved decisions**, always decided by the Board:
   - anything that changes which personal data is collected, how long it is kept, or who it is shared with
   - adding a third-party service that processes user data
   - licence changes and trademark questions
   - appointing or removing maintainers and moderators

## Privacy is a hard constraint

No decision process can override the project's privacy principles. Any change that weakens user privacy, introduces tracking, or sends user data to a third party without an explicit, documented legal basis and Board approval will be rejected, regardless of its technical merit.

## Becoming a maintainer

Contributors who have made sustained, high-quality contributions for at least three months and who know the Code of Conduct can be nominated by any maintainer. The Board decides. Maintainers who are inactive for six months may be moved to emeritus status, with thanks.

## Changing this document

Changes to this document are proposed as a pull request and require Board approval.
