# Staff messages review — 2026-12-11

Reviewed all open public intake: nine feedback reports and four contact submissions. No public inbound emails remained after authorized test cleanup. Existing 148 completed reports now appear in Archive.

| Matter | Verification and action | Result |
|---|---|---|
| Profile image upload (one report) | Submitter successfully uploaded and saved avatar at 2026-12-09 21:40 UTC, seven minutes after reporting. Verified `public_image_uploads_r2` and matching `profiles.avatar_url`; current upload endpoint accepts authenticated avatar uploads. | Done, archived; review note retained. |
| Destination map (eight duplicate reports) | Fixed parent visibility and destination city selection before any stops exist. Removed 50-item cap using pagination; events include overlapping dates and complete final day. Live Chrome: zero-stop Osaka trip showed 263 markers, no console errors. Original April trip no longer exists. | Done, archived; review notes retained. |
| K House / Togayther (one contact) | Marked canonical K House permanently closed; description points to existing Togayther record. Kept separate identities. Current occupant corroborated by [G Taiwan](https://www.gtaiwan.com/en/venues/073652d7-558f-435b-9046-ec72385aa0ae/togayther). | Public closed badge and description verified; contact archived. |
| BRUSH UP (two duplicate contacts) | Added published bar listing, address, website, social links and opening hours. Corroborated by [Visit Gay Osaka](https://visitgayosaka.com/bar/gay_bar/10.html). No invented phone number, ownership claim, photos or account. | [Public listing](https://queer.guide/venues/brush-up-osaka) verified; both contacts archived. |
| Melbourne safety language (one contact) | Previous blanket safety promise already removed from description on December 4. Replaced venue-count-based safety notes with explicit limits of legal protections and [Victoria Police reporting/support guidance](https://www.police.vic.gov.au/LGBTIQA-liaison-officers). Preserved previous provenance. | Public Safety & rights text verified; contact archived. |

Final live database check: zero open feedback/correction reports; 157 completed reports; four archived contacts. No replies sent to real contacts during review. Disposable map trip and its children removed; no test messages remain.

Staff messages controls: automatic category/mailbox-based priority (safety/legal, bugs, other), unanswered before answered, oldest within priority; manual date/sender/subject/source ordering; combined text/source/status filters; successful delivery required for Answered; reversible admin-only Archive.

Validation: 31 frontend tests; rollback-only SQL archive idempotency/restore/authorization tests; ESLint; typecheck ratchet passes with 553 existing errors and no new errors; production build; live Chrome sorting/search/source filters, archive/restore and fixes. Live deployment: https://4c95204d.queer-guide.pages.dev (build `4a85ab27cd8d1f111ade06690733ca9c9e8aad92`).

## Contact follow-up

Rechecked all four original contact messages against live records. BRUSH UP explicitly requested a reply with its listing link and update instructions; publishing the listing did not complete that correspondence. Restored the December 3 contact to Inbox for reply, retaining the December 2 duplicate in Archive. No contact replies sent. Corrected the Archive footer so external archived messages are not followed by an unrelated “No messages.” internal-mail empty state; regression test reproduces the bug before the fix and passes afterwards.
