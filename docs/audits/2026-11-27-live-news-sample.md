# Live news sample audit — 2026-11-27

Checked eight deliberately selected, previously cleaned articles from eight publishers across English, French and Spanish. This is a targeted sample, not a claim about the entire archive. Read-only verification; no production content or code changed.

## Result

Wording preservation passed in all eight samples against the saved pre-cleanup snapshots: titles are identical, and normalized body differences consist only of known newsletter widgets, an RSS attribution footer, a duplicate opening headline, or whitespace. No prose substitutions or additions were found. Live displayed excerpts match the beginning of their stored bodies after whitespace normalization.

Formatting/clutter clearance did not fully pass. Four of eight excerpts still contain related-story inserts, publisher promotion or flattened social embed residue. Several articles also retain merged paragraphs after the first recovered boundaries. An Attitude image credit remains at the start of its body.

## Live browser checks

All eight pages returned HTTP 200, rendered article titles and bodies, and raised zero browser page errors. All titles matched their stored titles. All used pre-line whitespace and 30.6px line height at 17px font size. No horizontal overflow at desktop width 1440; two additional mobile checks at width 390 (Agencia Presentes and Queerty) also had no overflow. The production build observed throughout was `266174f93410ae051c3b00df475a68ef842c2f33`. Article bodies are intentionally bounded excerpts with source links; this check distinguishes that behavior from accidental truncation.

## Per-article findings

| Publisher / live article | Wording vs saved original | Remaining observations |
| --- | --- | --- |
| [Agencia Presentes](https://queer.guide/news/qui-n-cuida-nuestras-vidas-travestis-y-trans-44e5c24f) | Preserved; no prose additions/substitutions | No widget residue in visible excerpt; later source paragraphs are still merged. |
| [Attitude](https://queer.guide/news/rosie-jones-backs-charity-appeal-amid-rise-in-anti-lgbtq-bullying-ff2b6590) | Preserved; no prose additions/substitutions | Image credit remains as an opening body line; later paragraphs and a subheading are merged. |
| [Fugues](https://queer.guide/news/tip-toe-maintenant-j-avance-pas-feutr-s-juste-au-cas-8d45bb49) | Preserved; no prose additions/substitutions | No widget residue in visible excerpt; later source paragraphs are still merged. |
| [GO Magazine](https://queer.guide/news/37-years-later-and-the-ohio-lesbian-archives-is-still-saving-queer-history-744f498a) | Preserved; no prose additions/substitutions | RSS attribution footer removed; visible excerpt clear of widget residue. |
| [LGBTQ Nation](https://queer.guide/news/here-s-the-united-states-i-wish-to-be-thankful-for-0e39a92d) | Preserved; no prose additions/substitutions | Newsletter widget removed, but a Related label and unrelated story headline remain in the visible excerpt. |
| [Outsports](https://queer.guide/news/the-nfl-s-first-gay-player-scored-2-touchdowns-on-thanksgiving-day-60-years-ago-a08a1555) | Preserved; no prose additions/substitutions | Newsletter widget removed, but related-story headline and teaser remain inline in the visible excerpt. |
| [Queerty](https://queer.guide/news/the-gayest-thanksgiving-dishes-ranked-446f2aab) | Preserved; no prose additions/substitutions | Newsletter widget removed, but flattened tweet text, a pic.twitter.com URL and handle/date remain. Visible excerpt is one paragraph and ends with an orphaned list number. |
| [The Guardian - LGBT Rights](https://queer.guide/news/beau-lamarre-condon-used-his-service-weapon-to-murder-two-men-did-nsw-police-recruiters-miss-any-red-flags-1b584e62) | Preserved; no prose additions/substitutions | Duplicate opening headline removed, but a breaking-news email/app/podcast promotion remains in both body and dek. |

## Publisher cross-checks

Independently opened the current publisher originals for [Agencia Presentes](https://agenciapresentes.org/2026/11/26/quien-cuida-nuestras-vidas-travestis-y-trans/), [Attitude](https://www.attitude.co.uk/news/rosie-jones-backs-charity-appeal-anti-lgbtq-bullying-540700/) and [Fugues](https://www.fugues.com/2026/11/26/tip-toe-maintenant-javance-a-pas-feutres-juste-au-cas/). The opening reporting passages match; the publishers have additional paragraph/subheading boundaries that the live excerpts still flatten. The saved snapshots support the full stored-body before/after comparison for all eight; publisher cross-checks were limited to these three.

Evidence captured locally in `/tmp/news-live-check-20261127/` (browser text, computed styles and desktop/mobile screenshots). Firecrawl retrieval was unavailable due to insufficient credits; publisher pages were read via web browsing instead.

## Follow-up indicated by the evidence

Remove publisher-specific promotion and related-story blocks using structural source evidence. Preserve original social quotations while separating or dropping embed controls/metadata conservatively. Recover remaining paragraph boundaries from source HTML, rather than guessing sentence splits. Recheck the same sample after changes.
