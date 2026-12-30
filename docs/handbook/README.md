# Admin handbook · Admin-Handbuch

For people who run queer.guide. Every page exists in German and English with the same structure.
Für alle, die queer.guide betreuen. Jede Seite gibt es auf Deutsch und Englisch, gleich aufgebaut.

| Page · Seite | Deutsch | English |
| --- | --- | --- |
| Review-Inbox · Review inbox | [de/review.md](de/review.md) | [en/review.md](en/review.md) |
| SOS | [de/sos.md](de/sos.md) | [en/sos.md](en/sos.md) |

Admins, moderators and editors read it in the app under **Workspace → Handbook** (`/admin/handbook`), which shows these files.
Im Admin-Bereich steht es unter **Workspace → Handbook** (`/admin/handbook`). Dort werden diese Dateien angezeigt.

Members have their own guide to SOS in the app at `/sos` (source: `src/components/safety/sosGuideContent.ts`).

## How it stays current

`pages.json` lists, for every page, the files whose behaviour it describes, with a fingerprint of each
file from the last time someone checked the page against it.

- `node scripts/handbook.mjs` lists pages whose sources have changed since then. It exits with 1 if there are any.
- `node scripts/handbook.mjs --accept <page>` stores the new fingerprints. Run it only after you have read
  the changes and corrected **both** languages where needed.

A changed source does not mean the page is wrong, only that someone has to look.
A scheduled Claude session does this once a week and opens a draft pull request.
Nothing goes into the handbook without a review.

## Adding a page

1. Write `de/<page>.md` and `en/<page>.md` with the same headings in the same order.
2. Add the page to `pages.json` with its sources. A source is one of:
   - `{ "file": "path" }`: a whole file
   - `{ "json": "path", "key": "a.b" }`: one part of a JSON file, such as the texts of one feature
   - `{ "dir": "path", "match": "regex" }`: every file in a folder whose content matches. Use this for
     migrations, because a new one can change a feature without touching an old file.
   Use only headings, paragraphs, lists without nesting, tables, notes (`>`), bold, code and links:
   that is what `/admin/handbook` can show. Leave a blank line between blocks.
3. Run `--accept <page>` and add the page to the table above.

This repository is public. Do not write names, keys, member data or ways around a safeguard here.
