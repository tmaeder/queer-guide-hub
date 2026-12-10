-- Legal pages for the transfer of Queer Guide to Verein Querverbindung.
--
-- DO NOT APPLY before legal review. The new versions may go live at the
-- earliest 30 days after the notice in docs/legal/2026-12-transfer-notice.md
-- has been sent to members (the Terms themselves promise 30 days' notice).
--
-- Source: the handover drafts (terms-en.md, terms-de.md,
-- operator-privacy-imprint.md) written against main @ 706dbbf and the CMS
-- rows as exported on 2026-10-24. No migration after that export touches
-- these slugs; an admin edit made in the CMS since then cannot be seen from
-- the repo, which is why the privacy and copyright edits are anchored string
-- replacements that RAISE when the anchor is gone instead of guessing
-- (the 20700301100300_disclose_first_party_analytics.sql pattern).
--
-- What this does:
--   1. terms    — full replacement with the new Terms of Service. Section ids
--                 that still exist in substance are kept, so links into the
--                 page stay valid: acceptance, description, responsibilities,
--                 content-guidelines, privacy, intellectual-property,
--                 account-termination, warranties, liability, governing-law,
--                 changes. `prohibited-activities` is gone: its list is now
--                 part of "Community rules" (content-guidelines). No link in
--                 the repo points at it.
--   2. terms/de — the German version, stored in cms_pages_translations
--                 (locale 'de'), the existing translation table. The app does
--                 NOT read that table yet (useCMSPage reads the base row only),
--                 so /de/terms keeps showing English until the frontend does.
--   3. privacy  — privacy@queer.guide in "Your Privacy Rights", and the
--                 retention periods the code actually enforces in
--                 "Data Retention" (see the block below for the sources).
--   4. dmca     — the place of jurisdiction names the operator and Zurich.
--   5. Keeps the English cms_pages_translations rows in step with the base
--      rows, as the earlier legal migrations do (the CMS editor reads them).
--
-- Deliberately NOT here, because the decision is still open:
--   - the postal address of the association (Terms "Who we are", the Privacy
--     "controller" section, the legal notice / imprint page);
--   - an EU representative under Art. 27 GDPR.
--
-- updated_at is bumped on the rows that change: the layout shows it to the
-- reader as "Last updated".

-- ── 1. Terms of Service ──────────────────────────────────────────────────────
do $$
declare
  v_html constant text := $TERMS$<h1>Terms of Service</h1>
<p class="legal-intro">We keep things straightforward. These terms exist so everyone has a good, safe experience on Queer Guide.</p>

<h2 id="who-we-are">Who we are</h2>
<p>Queer Guide ("the Service") is operated by <strong>Verein Querverbindung</strong>, an association under Swiss law (Art. 60 ff. Swiss Civil Code) with its registered seat in Zurich, Switzerland ("we", "us").</p>
<p>Contact: <a href="/contact">queer.guide/contact</a> · Legal: <a href="mailto:legal@queer.guide">legal@queer.guide</a></p>
<p>These terms apply to queer.guide and its subdomains, the Queer Guide apps, the browser extension, the command-line tool (CLI), the public API and the MCP servers.</p>

<h2 id="acceptance">Acceptance of these terms</h2>
<p>By accessing or using the Service, you agree to these terms, our <a href="/privacy">Privacy Policy</a>, our <a href="/cookies">Cookie Policy</a> and our <a href="/dmca">Copyright Policy</a>. If you don't agree, please don't use the Service.</p>

<h2 id="responsibilities">Who can use Queer Guide</h2>
<ul>
<li>You can browse most public content without an account.</li>
<li><strong>Queer Guide is an 18+ platform.</strong> It includes dating and intimate features, and you must be at least 18 years old to create an account or to see adult content.</li>
<li>You may use a chosen name or a pseudonym. You may not impersonate another person or organisation, or pretend to be part of the Queer Guide team.</li>
<li>One account per person. An account for a venue, organiser or organisation must be run by someone authorised to act for it.</li>
<li>Keep your sign-in secure. We support passkeys and two-factor codes, and we recommend using them. If you think someone else has accessed your account, tell us at <a href="mailto:security@queer.guide">security@queer.guide</a>.</li>
</ul>

<h2 id="description">What Queer Guide offers</h2>
<p>Queer Guide is an independent, community-led, ad-free guide to LGBTQ+ life worldwide. It includes:</p>
<ul>
<li>information about venues, events, travel destinations, news, people and community knowledge;</li>
<li>member features such as favourites, trip planning, profiles, friends, groups, check-ins and contributions;</li>
<li><strong>dating and intimate profiles</strong>, which you can switch on or off;</li>
<li><strong>end-to-end encrypted messages</strong>, photos and shared cards;</li>
<li>a <strong>marketplace</strong> that shows products, accommodation and tickets from third-party vendors;</li>
<li><strong>AI features</strong>: we use AI to summarise and tag content, and you can choose to use an assistant;</li>
<li>the browser extension for submitting venues, events and news, the CLI, the public API and the MCP servers.</li>
</ul>
<p>Public reading is free. Donations are voluntary. We may add, change or remove features. Where a change significantly limits a feature you rely on, we'll tell you in advance where we reasonably can.</p>

<h2 id="safety">Safety information</h2>
<ul>
<li>Venue, event and country safety information is shared in good faith and can change. It is not legal advice and it is never a promise that a place is safe. Always use your own judgement, especially in higher-risk destinations, and check current official travel advice.</li>
<li>To protect people, some content is shown only to signed-in members, for example venues, events and hotels in countries that criminalise queer people, and cruising spots everywhere. Don't copy gated content to places where it is publicly visible.</li>
<li>When meeting someone you've met through Queer Guide, meet in a public place first and tell someone you trust.</li>
<li>Queer Guide is not an emergency service. If you are in immediate danger, call your local emergency number. Our <a href="/help">support lines page</a> lists LGBTQ+ helplines by country.</li>
</ul>

<h2 id="content-guidelines">Community rules</h2>
<p>You're responsible for what you post and how you treat others. You may not:</p>
<ul>
<li>harass, bully, threaten, stalk or intimidate anyone;</li>
<li>post hateful or discriminatory content, including content targeting sexual orientation, gender identity or expression, sex characteristics, race, ethnicity, religion or disability;</li>
<li><strong>out or dox anyone</strong>: share information that reveals someone's identity, orientation, gender identity, location or other personal details without their explicit consent;</li>
<li>deliberately misgender someone or use their former name;</li>
<li>send sexual content to someone who hasn't agreed to receive it;</li>
<li>post any content that sexualises minors, or depicts real people sexually without their consent;</li>
<li>glorify violence or call for violence;</li>
<li>post false venue or event information, especially to lure people into danger;</li>
<li>post spam or commercial solicitation outside the areas meant for it;</li>
<li>infringe anyone's copyright, trademark or other rights;</li>
<li>try to gain unauthorised access to accounts or systems, upload malicious code, or exploit a vulnerability instead of reporting it under our <a href="https://github.com/tmaeder/queer-guide-hub/security/policy">security policy</a>;</li>
<li>use the Service for any unlawful purpose.</li>
</ul>
<p>Content should be respectful, inclusive and relevant to the LGBTQ+ community or allies. Adult content must be labelled as adult.</p>

<h2 id="dating">Dating and intimate features</h2>
<ul>
<li>Dating discovery is only for adults who confirm they are 18 or older and choose to switch it on.</li>
<li>When you create an account, an intimate profile is set up for you and switched on. You can hide it in your settings.</li>
<li>What you share in your dating or intimate profile is optional. You choose who can see each kink category.</li>
<li>Respect other people's boundaries. A match or a conversation is never consent to anything else.</li>
</ul>

<h2 id="your-content">Your content</h2>
<p>Content you submit stays yours. That includes venue and event entries, corrections, reviews, comments, profile information and photos.</p>
<p>When you submit content, you give Verein Querverbindung a non-exclusive, worldwide, royalty-free licence to host, display, store, reproduce, adapt (for example shorten, format or translate) and distribute it, as far as needed to run, improve and promote Queer Guide. This includes showing it in the apps and making public content available through the public API and MCP servers. Factual details you submit about venues, events and resources (such as names, addresses, opening hours or dates) may become part of the Queer Guide database.</p>
<ul>
<li><strong>Visibility:</strong> you control who can see your profile and your posts. Full profiles are visible only to signed-in members. If you set your profile to Public, a basic card (your name, photo, bio, location and website) appears in the member directory for everyone.</li>
<li><strong>Deletion:</strong> if you delete your content or your account, this licence ends, except for (a) backups, which are deleted automatically in the normal backup cycle, (b) factual details already added to the database, which we keep without any link to you, and (c) content we must keep for a legal reason or to finish handling a report.</li>
<li><strong>We don't sell your content</strong>, and we don't hand it to third parties for advertising or for training their AI models.</li>
<li><strong>Your responsibility:</strong> you confirm that you have the rights to what you post and that it doesn't violate anyone's rights or the law. Anyone recognisable in your photos must have agreed to their publication.</li>
</ul>

<h2 id="intellectual-property">Our content and data</h2>
<p>The Service and its original content, features and design are protected by copyright, trademark and other laws.</p>
<ul>
<li><strong>Editorial texts</strong> written by Queer Guide (guides, country pages, articles) are licensed under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a>, unless marked otherwise.</li>
<li><strong>The equality score and tier</strong> are licensed under CC BY-SA 4.0, as stated on the rights sources page.</li>
<li><strong>Data from other sources</strong> (for example OpenStreetMap, Wikidata, Wikipedia, GeoNames, the ILGA World Database and venue and event directories) stays under its original licence and terms. We credit our sources on the <a href="/about">About page</a>.</li>
<li><strong>The Queer Guide name and logo</strong> may only be used as set out in our <a href="/brand">brand guidelines</a> and <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/TRADEMARKS.md">trademark policy</a>.</li>
<li><strong>The source code</strong> is published at <a href="https://github.com/tmaeder/queer-guide-hub">github.com/tmaeder/queer-guide-hub</a> under the licence stated there.</li>
</ul>
<p>Full details are in our <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/DATA-LICENSE.md">data and content licence</a>.</p>

<h2 id="api">API, MCP and automated access</h2>
<p>You may read public content through our documented public REST API, the public MCP server, the CLI and Markdown responses, without an account or API key. You may also let an AI assistant read them to answer an individual question, provided it links to the Queer Guide source page.</p>
<p>Without our written permission, you may not:</p>
<ul>
<li>download, scrape or mirror the database or substantial parts of it, or use the API as a database export;</li>
<li>use Queer Guide content to build or feed a competing directory, map or app;</li>
<li>use Queer Guide content to train, fine-tune or evaluate AI or machine-learning models;</li>
<li>redistribute Queer Guide content commercially, except as a licence stated for that content allows;</li>
<li>combine Queer Guide content with other data to identify, track or profile people;</li>
<li>access member content, profiles, messages, dating information or trip plans by automated means, or try to infer them;</li>
<li>bypass sign-in, consent, age or location gates, rate limits or other technical protections, or ignore <code>429</code> and <code>Retry-After</code> responses.</li>
</ul>
<p>Cache responses, avoid bulk polling and follow the <a href="/docs">developer documentation</a>. We may change limits, or block access that harms the Service or its members. Non-profits, researchers and journalists can ask for wider access through our <a href="/contact">Contact page</a>.</p>

<h2 id="third-party">Third-party offers and links</h2>
<ul>
<li>Venues, organisers, vendors and other providers listed on Queer Guide are independent of us and responsible for their own offers and conduct.</li>
<li>If you book, buy or sign up for something through a link, your contract is with that provider. Prices, availability, taxes and cancellation terms are set by them.</li>
<li>Some links are affiliate links: we may earn a commission at no extra cost to you. Affiliate status never decides whether a place is listed.</li>
<li>Linked sites have their own terms and privacy policies.</li>
</ul>

<h2 id="donations">Donations</h2>
<p>Donations are voluntary and processed by Stripe. Reading public content never requires one. Donations are not refundable, except where a payment was made in error or the law requires a refund. Tell us within 30 days at <a href="/contact">Contact</a>.</p>

<h2 id="ai-features">AI features</h2>
<p>AI features can be wrong. Check important information, especially about safety and the law, against the linked sources. Don't enter sensitive information about other people into AI features.</p>

<h2 id="privacy">Private messages</h2>
<p>Direct, dating and group messages are end-to-end encrypted, so we can't read their content. If you report a message, the message you report, and any earlier messages from the conversation you choose to include, are revealed to our moderators so they can review them. Some information is not encrypted, for example who talks to whom and when, reactions and read receipts, system messages, and messages sent before encryption was introduced. Our <a href="/privacy">Privacy Policy</a> explains the details.</p>

<h2 id="account-termination">Reporting, moderation and appeals</h2>
<ul>
<li>You can report content and accounts from within the Service or through our <a href="/contact">Contact page</a>. We handle reports confidentially and don't tell the reported person who reported them. Copyright notices follow our <a href="/dmca">Copyright Policy</a>.</li>
<li>Depending on how serious a violation is, we may remove content, limit its visibility, warn you, restrict features, or suspend or terminate your account. For serious safety issues, we may act first to protect the community.</li>
<li>Where we reasonably can, we'll tell you what we did and why.</li>
<li>You can appeal a decision within 30 days through our <a href="/contact">Contact page</a>. Someone who wasn't involved in the original decision will review it.</li>
<li>We don't pre-screen everything users post, and we aren't obliged to. Content posted by users reflects their views, not ours.</li>
</ul>

<h2 id="warranties">Disclaimer of warranties</h2>
<p>The Service is provided "as is", without warranties of any kind. We can't guarantee it will always be available, uninterrupted or error-free, or that information on it is complete, accurate or up to date.</p>

<h2 id="liability">Limitation of liability</h2>
<p>We're liable for damage we cause intentionally or through gross negligence. To the extent permitted by law, we're not liable for other damage, in particular indirect or consequential damage, damage from information on the Service, from visiting places or events, from meeting other people, from third-party offers, or from interruptions or data loss. Nothing in these terms limits liability that cannot be excluded under Swiss law, including liability for personal injury.</p>
<p>If you violate these terms or the rights of others, you're liable to us for the resulting damage.</p>

<h2 id="ending-your-use">Ending your use</h2>
<p>You can stop using Queer Guide at any time and delete your account in your settings. We may suspend or terminate accounts that violate these terms or put other people at risk. If we ever shut down the Service, we'll give at least 60 days' notice so you can export your data.</p>

<h2 id="apps">Apps and app stores</h2>
<p>If you use our app from the Apple App Store or Google Play, these terms apply to it. Apple and Google are not parties to these terms and are not responsible for the app or its content.</p>

<h2 id="changes">Changes to these terms</h2>
<p>We may update these terms. We'll notify you of significant changes at least 30 days before they take effect, on the Service and, if you have an account, by email or in-app message. If you keep using the Service after that, you accept the updated terms. If you don't agree, you can delete your account before they take effect.</p>

<h2 id="governing-law">Governing law and jurisdiction</h2>
<p>These terms are governed by Swiss law, without regard to conflict-of-law principles and excluding the UN Convention on Contracts for the International Sale of Goods. The place of jurisdiction is Zurich, Switzerland. Where the consumer-protection or data-protection law of your home country gives you stronger rights, those continue to apply.</p>

<h2 id="languages">Languages</h2>
<p>If a translation of these terms differs from the English version, the English version prevails.</p>

<h2 id="contact">Contact</h2>
<p>Questions about these terms: <a href="mailto:legal@queer.guide">legal@queer.guide</a> or our <a href="/contact">Contact page</a>.</p>$TERMS$;
  v_n int;
begin
  if not exists (select 1 from public.cms_pages where slug = 'terms') then
    raise exception 'cms_pages row for slug=terms is missing';
  end if;

  update public.cms_pages
     set body_html = v_html,
         updated_at = now()
   where slug = 'terms'
     and position('id="who-we-are"' in coalesce(body_html, '')) = 0;
  get diagnostics v_n = row_count;
  raise notice 'terms: % row(s) replaced', v_n;
end
$$;

-- ── 2. German Terms (cms_pages_translations, locale de) ─────────────────────
do $$
declare
  v_html constant text := $TERMS$<h1>Nutzungsbedingungen</h1>
<p class="legal-intro">Wir halten es einfach. Diese Bedingungen sorgen dafür, dass alle Queer Guide gut und sicher nutzen können.</p>

<h2 id="who-we-are">Wer wir sind</h2>
<p>Queer Guide («der Dienst») wird betrieben vom <strong>Verein Querverbindung</strong>, einem Verein nach Art. 60 ff. ZGB mit Sitz in Zürich, Schweiz («wir», «uns»).</p>
<p>Kontakt: <a href="/contact">queer.guide/contact</a> · Rechtliches: <a href="mailto:legal@queer.guide">legal@queer.guide</a></p>
<p>Diese Bedingungen gelten für queer.guide und seine Subdomains, die Apps von Queer Guide, die Browser-Erweiterung, das Kommandozeilen-Tool (CLI), die öffentliche API und die MCP-Server.</p>

<h2 id="acceptance">Annahme dieser Bedingungen</h2>
<p>Wenn du den Dienst aufrufst oder nutzt, akzeptierst du diese Bedingungen, unsere <a href="/privacy">Datenschutzerklärung</a>, unsere <a href="/cookies">Cookie-Richtlinie</a> und unsere <a href="/dmca">Urheberrechtsrichtlinie</a>. Bist du nicht einverstanden, nutze den Dienst bitte nicht.</p>

<h2 id="responsibilities">Wer Queer Guide nutzen kann</h2>
<ul>
<li>Die meisten öffentlichen Inhalte kannst du ohne Konto ansehen.</li>
<li><strong>Queer Guide ist eine Plattform ab 18 Jahren.</strong> Sie enthält Dating- und intime Funktionen. Für ein Konto und für Inhalte für Erwachsene musst du mindestens 18 Jahre alt sein.</li>
<li>Du darfst einen selbst gewählten Namen oder ein Pseudonym verwenden. Du darfst dich aber nicht als andere Person oder Organisation ausgeben oder vorgeben, zum Team von Queer Guide zu gehören.</li>
<li>Pro Person ist ein Konto erlaubt. Ein Konto für ein Lokal, Veranstalter·innen oder eine Organisation muss von einer dafür berechtigten Person geführt werden.</li>
<li>Schütze deinen Zugang. Wir unterstützen Passkeys und Zwei-Faktor-Codes und empfehlen, sie zu nutzen. Vermutest du, dass jemand anderes auf dein Konto zugegriffen hat, melde dich unter <a href="mailto:security@queer.guide">security@queer.guide</a>.</li>
</ul>

<h2 id="description">Was Queer Guide bietet</h2>
<p>Queer Guide ist ein unabhängiger, von der Community getragener und werbefreier Guide zum LGBTQ+ Leben weltweit. Dazu gehören:</p>
<ul>
<li>Informationen zu Orten, Events, Reisezielen, News, Persönlichkeiten und Community-Wissen;</li>
<li>Funktionen für Mitglieder wie Favoriten, Reiseplanung, Profile, Freundschaften, Gruppen, Check-ins und Beiträge;</li>
<li><strong>Dating- und intime Profile</strong>, die du ein- und ausschalten kannst;</li>
<li><strong>Ende-zu-Ende-verschlüsselte Nachrichten</strong>, Fotos und geteilte Karten;</li>
<li>ein <strong>Marktplatz</strong> mit Produkten, Unterkünften und Tickets von Drittanbieter·innen;</li>
<li><strong>KI-Funktionen</strong>: Wir fassen Inhalte mit KI zusammen und verschlagworten sie, und du kannst einen Assistenten nutzen;</li>
<li>die Browser-Erweiterung zum Einreichen von Orten, Events und News, das CLI, die öffentliche API und die MCP-Server.</li>
</ul>
<p>Das Lesen öffentlicher Inhalte ist kostenlos. Spenden sind freiwillig. Wir können Funktionen hinzufügen, ändern oder entfernen. Schränkt eine Änderung eine Funktion, auf die du dich verlässt, wesentlich ein, informieren wir dich nach Möglichkeit vorher.</p>

<h2 id="safety">Informationen zur Sicherheit</h2>
<ul>
<li>Informationen zur Sicherheit von Orten, Events und Ländern teilen wir nach bestem Wissen, sie können sich aber ändern. Sie sind keine Rechtsberatung und nie ein Versprechen, dass ein Ort sicher ist. Verlass dich auf dein eigenes Urteil, besonders an Reisezielen mit höherem Risiko, und prüfe die aktuellen offiziellen Reisehinweise.</li>
<li>Zum Schutz von Menschen zeigen wir manche Inhalte nur angemeldeten Mitgliedern, z.B. Orte, Events und Hotels in Ländern, die queere Menschen kriminalisieren, und Cruising-Orte überall. Kopiere solche geschützten Inhalte nicht an Orte, wo sie öffentlich sichtbar sind.</li>
<li>Triff Personen, die du über Queer Guide kennengelernt hast, zuerst an einem öffentlichen Ort und informiere eine Vertrauensperson.</li>
<li>Queer Guide ist kein Notfalldienst. Bist du in unmittelbarer Gefahr, ruf die lokale Notrufnummer an. Auf unserer <a href="/help">Seite mit Hilfsangeboten</a> findest du LGBTQ+ Beratungsstellen nach Ländern.</li>
</ul>

<h2 id="content-guidelines">Community-Regeln</h2>
<p>Du bist verantwortlich für das, was du veröffentlichst, und dafür, wie du mit anderen umgehst. Nicht erlaubt ist,</p>
<ul>
<li>andere zu belästigen, zu mobben, zu bedrohen, zu stalken oder einzuschüchtern;</li>
<li>hasserfüllte oder diskriminierende Inhalte zu veröffentlichen, auch solche, die sich gegen sexuelle Orientierung, Geschlechtsidentität oder -ausdruck, Geschlechtsmerkmale, Herkunft, Religion oder Behinderung richten;</li>
<li><strong>jemanden zu outen oder zu doxxen</strong>, also Angaben zu teilen, die Identität, Orientierung, Geschlechtsidentität, Aufenthaltsort oder andere persönliche Details einer Person ohne deren ausdrückliche Einwilligung preisgeben;</li>
<li>jemanden absichtlich falsch zu gendern oder mit einem früheren Namen anzusprechen;</li>
<li>sexuelle Inhalte an Personen zu senden, die dem nicht zugestimmt haben;</li>
<li>Inhalte zu veröffentlichen, die Minderjährige sexualisieren oder reale Personen ohne deren Einwilligung sexuell darstellen;</li>
<li>Gewalt zu verherrlichen oder zu Gewalt aufzurufen;</li>
<li>falsche Angaben zu Orten oder Events zu machen, besonders um Personen in Gefahr zu locken;</li>
<li>Spam oder kommerzielle Werbung ausserhalb der dafür vorgesehenen Bereiche zu verbreiten;</li>
<li>Urheberrechte, Marken oder andere Rechte zu verletzen;</li>
<li>unbefugt auf Konten oder Systeme zuzugreifen, Schadcode hochzuladen oder Sicherheitslücken auszunutzen, statt sie gemäss unserer <a href="https://github.com/tmaeder/queer-guide-hub/security/policy">Sicherheitsrichtlinie</a> zu melden;</li>
<li>den Dienst für rechtswidrige Zwecke zu nutzen.</li>
</ul>
<p>Inhalte sollen respektvoll, inklusiv und für die LGBTQ+ Community oder Verbündete relevant sein. Inhalte für Erwachsene müssen als solche gekennzeichnet sein.</p>

<h2 id="dating">Dating und intime Funktionen</h2>
<ul>
<li>Die Dating-Suche ist nur für Erwachsene, die bestätigen, dass sie mindestens 18 Jahre alt sind, und die Funktion selbst einschalten.</li>
<li>Wenn du ein Konto erstellst, wird für dich ein intimes Profil angelegt und eingeschaltet. Du kannst es in den Einstellungen ausblenden.</li>
<li>Angaben in deinem Dating- oder intimen Profil sind freiwillig. Du bestimmst für jede Kink-Kategorie, wer sie sehen kann.</li>
<li>Respektiere die Grenzen anderer. Ein Match oder ein Gespräch ist nie eine Einwilligung in etwas anderes.</li>
</ul>

<h2 id="your-content">Deine Inhalte</h2>
<p>Was du einreichst, bleibt deins. Dazu gehören Einträge zu Orten und Events, Korrekturen, Bewertungen, Kommentare, Profilangaben und Fotos.</p>
<p>Mit dem Einreichen räumst du dem Verein Querverbindung ein einfaches (nicht exklusives), weltweites und unentgeltliches Recht ein, deine Inhalte zu hosten, anzuzeigen, zu speichern, zu vervielfältigen, anzupassen (z.B. zu kürzen, zu formatieren oder zu übersetzen) und zu verbreiten, soweit dies für Betrieb, Verbesserung und Bekanntmachung von Queer Guide nötig ist. Das umfasst die Anzeige in den Apps und das Bereitstellen öffentlicher Inhalte über die öffentliche API und die MCP-Server. Sachliche Angaben zu Orten, Events und Ressourcen (z.B. Namen, Adressen, Öffnungszeiten oder Daten) können Teil der Datenbank von Queer Guide werden.</p>
<ul>
<li><strong>Sichtbarkeit:</strong> Du bestimmst, wer dein Profil und deine Beiträge sehen kann. Vollständige Profile sind nur für angemeldete Mitglieder sichtbar. Stellst du dein Profil auf «Öffentlich», erscheint eine Kurzkarte (Name, Foto, Bio, Ort und Website) für alle im Mitgliederverzeichnis.</li>
<li><strong>Löschung:</strong> Löschst du deine Inhalte oder dein Konto, endet dieses Recht. Ausgenommen sind (a) Sicherheitskopien, die im normalen Backup-Zyklus automatisch gelöscht werden, (b) sachliche Angaben, die bereits in die Datenbank übernommen wurden und ohne Bezug zu dir weitergeführt werden, und (c) Inhalte, die wir aus rechtlichen Gründen oder zum Abschluss einer Meldung aufbewahren müssen.</li>
<li><strong>Wir verkaufen deine Inhalte nicht</strong> und geben sie nicht für Werbung oder zum Training von KI-Modellen an Dritte weiter.</li>
<li><strong>Deine Verantwortung:</strong> Du bestätigst, dass du die Rechte an deinen Inhalten hast und dass sie weder Rechte anderer noch das Gesetz verletzen. Auf deinen Fotos erkennbare Personen müssen der Veröffentlichung zugestimmt haben.</li>
</ul>

<h2 id="intellectual-property">Unsere Inhalte und Daten</h2>
<p>Der Dienst und seine eigenen Inhalte, Funktionen und Gestaltung sind durch Urheber-, Marken- und weitere Rechte geschützt.</p>
<ul>
<li><strong>Redaktionelle Texte</strong> von Queer Guide (Ratgeber, Länderseiten, Artikel) stehen unter der Lizenz <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.de">CC BY-NC-SA 4.0</a>, sofern nicht anders angegeben.</li>
<li><strong>Der Equality-Score und die Stufen</strong> stehen unter CC BY-SA 4.0, wie auf der Seite zu den Quellen der Rechtslage angegeben.</li>
<li><strong>Daten aus anderen Quellen</strong> (z.B. OpenStreetMap, Wikidata, Wikipedia, GeoNames, die ILGA World Database sowie Verzeichnisse von Orten und Events) bleiben unter ihrer ursprünglichen Lizenz und ihren Bedingungen. Unsere Quellen nennen wir auf der <a href="/about">Über-uns-Seite</a>.</li>
<li><strong>Name und Logo von Queer Guide</strong> dürfen nur gemäss unseren <a href="/brand">Markenrichtlinien</a> und der <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/TRADEMARKS.md">Markenrichtlinie im Repository</a> verwendet werden.</li>
<li><strong>Der Quellcode</strong> ist unter <a href="https://github.com/tmaeder/queer-guide-hub">github.com/tmaeder/queer-guide-hub</a> veröffentlicht, unter der dort angegebenen Lizenz.</li>
</ul>
<p>Einzelheiten regelt unsere <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/DATA-LICENSE.md">Daten- und Inhaltslizenz</a>.</p>

<h2 id="api">API, MCP und automatisierter Zugriff</h2>
<p>Öffentliche Inhalte darfst du ohne Konto und ohne API-Schlüssel über unsere dokumentierte öffentliche REST-API, den öffentlichen MCP-Server, das CLI und Markdown-Antworten lesen. Du darfst sie auch von einer KI-Assistenz lesen lassen, um eine einzelne Frage zu beantworten, sofern diese auf die Quellseite bei Queer Guide verlinkt.</p>
<p>Ohne unsere schriftliche Zustimmung ist es nicht erlaubt,</p>
<ul>
<li>die Datenbank oder wesentliche Teile davon herunterzuladen, zu scrapen oder zu spiegeln oder die API als Datenbank-Export zu nutzen;</li>
<li>Inhalte von Queer Guide für ein konkurrierendes Verzeichnis, eine Karte oder eine App zu verwenden;</li>
<li>Inhalte von Queer Guide zum Training, zur Feinabstimmung oder zur Auswertung von KI- oder Machine-Learning-Modellen zu verwenden;</li>
<li>Inhalte von Queer Guide kommerziell weiterzuverbreiten, ausser eine für diese Inhalte angegebene Lizenz erlaubt es;</li>
<li>Inhalte von Queer Guide mit anderen Daten zu verknüpfen, um Personen zu identifizieren, zu verfolgen oder Profile über sie zu erstellen;</li>
<li>automatisiert auf Inhalte von Mitgliedern, Profile, Nachrichten, Dating-Angaben oder Reisepläne zuzugreifen oder sie zu erschliessen;</li>
<li>Anmeldung, Einwilligung, Alters- oder Standortsperren, Rate-Limits oder andere technische Schutzmassnahmen zu umgehen oder Antworten mit <code>429</code> und <code>Retry-After</code> zu ignorieren.</li>
</ul>
<p>Speichere Antworten zwischen, vermeide massenhafte Abfragen und halte dich an die <a href="/docs">Entwicklerdokumentation</a>. Wir können Limits ändern oder Zugriffe sperren, die dem Dienst oder seinen Mitgliedern schaden. Gemeinnützige Organisationen, Forschende und Medienschaffende können über unsere <a href="/contact">Kontaktseite</a> einen erweiterten Zugang beantragen.</p>

<h2 id="third-party">Angebote und Links Dritter</h2>
<ul>
<li>Lokale, Veranstalter·innen, Anbieter·innen und andere, die auf Queer Guide erscheinen, sind von uns unabhängig und für ihre Angebote und ihr Verhalten selbst verantwortlich.</li>
<li>Buchst oder kaufst du etwas über einen Link oder meldest dich dort an, kommt der Vertrag mit dieser Anbieterin oder diesem Anbieter zustande. Preise, Verfügbarkeit, Steuern und Stornierungsbedingungen legen sie fest.</li>
<li>Manche Links sind Affiliate-Links: Wir können eine Provision erhalten, ohne dass es dich mehr kostet. Ob ein Ort aufgeführt wird, hängt nie davon ab.</li>
<li>Verlinkte Websites haben eigene Bedingungen und Datenschutzerklärungen.</li>
</ul>

<h2 id="donations">Spenden</h2>
<p>Spenden sind freiwillig und werden über Stripe abgewickelt. Für das Lesen öffentlicher Inhalte ist nie eine Spende nötig. Spenden werden nicht zurückerstattet, ausser eine Zahlung erfolgte irrtümlich oder das Gesetz verlangt eine Rückerstattung. Melde dich dafür innert 30 Tagen über unsere <a href="/contact">Kontaktseite</a>.</p>

<h2 id="ai-features">KI-Funktionen</h2>
<p>KI-Funktionen können sich irren. Prüfe wichtige Informationen, besonders zu Sicherheit und Rechtslage, anhand der verlinkten Quellen. Gib keine sensiblen Angaben über andere Personen in KI-Funktionen ein.</p>

<h2 id="privacy">Private Nachrichten</h2>
<p>Direkt-, Dating- und Gruppennachrichten sind Ende-zu-Ende-verschlüsselt. Wir können ihren Inhalt deshalb nicht lesen. Meldest du eine Nachricht, werden die gemeldete Nachricht und frühere Nachrichten aus dem Gespräch, die du mitschickst, unseren Moderator·innen offengelegt, damit sie sie prüfen können. Manche Angaben sind nicht verschlüsselt, z.B. wer wann mit wem schreibt, Reaktionen und Lesebestätigungen, Systemnachrichten und Nachrichten aus der Zeit vor der Verschlüsselung. Einzelheiten stehen in unserer <a href="/privacy">Datenschutzerklärung</a>.</p>

<h2 id="account-termination">Meldungen, Moderation und Einspruch</h2>
<ul>
<li>Inhalte und Konten kannst du direkt im Dienst oder über unsere <a href="/contact">Kontaktseite</a> melden. Meldungen behandeln wir vertraulich und sagen der gemeldeten Person nicht, wer sie gemeldet hat. Für Urheberrechtsverletzungen gilt unsere <a href="/dmca">Urheberrechtsrichtlinie</a>.</li>
<li>Je nach Schwere eines Verstosses können wir Inhalte entfernen, ihre Sichtbarkeit einschränken, dich verwarnen, Funktionen einschränken oder dein Konto sperren oder schliessen. Bei schweren Sicherheitsproblemen können wir zuerst handeln, um die Community zu schützen.</li>
<li>Wo es uns vernünftigerweise möglich ist, teilen wir dir mit, was wir getan haben und warum.</li>
<li>Gegen eine Entscheidung kannst du innert 30 Tagen über unsere <a href="/contact">Kontaktseite</a> Einspruch erheben. Eine Person, die an der ursprünglichen Entscheidung nicht beteiligt war, prüft ihn.</li>
<li>Wir prüfen nicht alles vorab, was Nutzer·innen veröffentlichen, und sind dazu nicht verpflichtet. Inhalte von Nutzer·innen geben deren Meinung wieder, nicht unsere.</li>
</ul>

<h2 id="warranties">Gewährleistung</h2>
<p>Der Dienst wird so bereitgestellt, wie er ist, ohne Gewährleistung. Wir können nicht garantieren, dass er immer verfügbar, unterbrechungs- und fehlerfrei ist oder dass die Informationen darin vollständig, richtig und aktuell sind.</p>

<h2 id="liability">Haftung</h2>
<p>Wir haften für Schäden, die wir vorsätzlich oder grobfahrlässig verursachen. Soweit gesetzlich zulässig, haften wir nicht für andere Schäden, insbesondere nicht für indirekte Schäden oder Folgeschäden, für Schäden aus Informationen im Dienst, aus dem Besuch von Orten oder Events, aus Begegnungen mit anderen Personen, aus Angeboten Dritter oder aus Unterbrüchen oder Datenverlust. Nichts in diesen Bedingungen beschränkt eine Haftung, die nach Schweizer Recht nicht ausgeschlossen werden kann, auch nicht die Haftung für Personenschäden.</p>
<p>Verletzt du diese Bedingungen oder Rechte anderer, haftest du uns gegenüber für den daraus entstehenden Schaden.</p>

<h2 id="ending-your-use">Beendigung der Nutzung</h2>
<p>Du kannst Queer Guide jederzeit nicht mehr nutzen und dein Konto in den Einstellungen löschen. Wir können Konten sperren oder schliessen, die gegen diese Bedingungen verstossen oder andere gefährden. Stellen wir den Dienst je ein, kündigen wir dies mindestens 60 Tage im Voraus an, damit du deine Daten exportieren kannst.</p>

<h2 id="apps">Apps und App-Stores</h2>
<p>Nutzt du unsere App aus dem Apple App Store oder von Google Play, gelten diese Bedingungen auch für die App. Apple und Google sind nicht Vertragspartei und nicht für die App oder ihre Inhalte verantwortlich.</p>

<h2 id="changes">Änderungen dieser Bedingungen</h2>
<p>Wir können diese Bedingungen anpassen. Wesentliche Änderungen teilen wir mindestens 30 Tage vor ihrem Inkrafttreten im Dienst und, wenn du ein Konto hast, per E-Mail oder Nachricht in der App mit. Nutzt du den Dienst danach weiter, gelten die geänderten Bedingungen als angenommen. Bist du nicht einverstanden, kannst du dein Konto vorher löschen.</p>

<h2 id="governing-law">Anwendbares Recht und Gerichtsstand</h2>
<p>Es gilt Schweizer Recht, unter Ausschluss des Kollisionsrechts und des Wiener Kaufrechts. Gerichtsstand ist Zürich, Schweiz. Gibt dir das Konsumenten- oder Datenschutzrecht deines Wohnsitzstaates weitergehende Rechte, bleiben diese bestehen.</p>

<h2 id="languages">Sprachfassungen</h2>
<p>Weicht eine Übersetzung dieser Bedingungen von der englischen Fassung ab, ist die englische massgebend.</p>

<h2 id="contact">Kontakt</h2>
<p>Fragen zu diesen Bedingungen: <a href="mailto:legal@queer.guide">legal@queer.guide</a> oder unsere <a href="/contact">Kontaktseite</a>.</p>$TERMS$;
begin
  insert into public.cms_pages_translations (page_id, locale, title, body_html, updated_at)
  select p.id, 'de', 'Nutzungsbedingungen', v_html, now()
    from public.cms_pages p
   where p.slug = 'terms'
  on conflict (page_id, locale) do update
     set title = excluded.title,
         body_html = excluded.body_html,
         updated_at = now()
   where cms_pages_translations.body_html is distinct from excluded.body_html;
end
$$;

-- ── 3. Privacy Policy ───────────────────────────────────────────────────────
-- Retention periods, each read from the code that enforces it:
--   sign-ins ended after 90 days unused, security logs deleted after 180 days,
--   check-in coordinates cleared after 30 days, sign-up steps deleted after
--   90 days — public.run_privacy_retention_purge
--     (99991796691347_privacy_retention_purge.sql, cron 20 4 * * *);
--   page views and interaction records deleted after 90 days —
--     prune_umami_events / prune_user_events
--     (20700301100100_analytics_retention.sql, crons umami_retention and
--     user_events_retention).
-- Searches are NOT listed: nothing deletes old search_queries rows by age.
do $$
declare
  v_rights_old constant text :=
    '<p>To exercise any of these, just email us or use our <a href="/contact">Contact page</a> — no forms, no hoops.</p>';
  v_rights_new constant text :=
    '<p>To exercise any of these, email us at <a href="mailto:privacy@queer.guide">privacy@queer.guide</a> or use our <a href="/contact">Contact page</a> — no forms, no hoops.</p>';
  v_retention_anchor constant text := '<h2 id="your-rights">';
  v_retention_marker constant text := 'is deleted on a fixed schedule';
  v_retention_block constant text :=
'<p>Some data is deleted on a fixed schedule, by automatic jobs that run every night:</p>
<ul>
<li>Sign-ins that have not been used for 90 days are ended.</li>
<li>Our security logs are deleted after 180 days.</li>
<li>The exact location of a check-in is removed after 30 days. The check-in itself (which place, and when) is kept.</li>
<li>Page views, the records of which places and articles you open or save, and the steps of the sign-up form are deleted after 90 days (see <a href="#first-party-analytics">Usage data we hold ourselves</a>).</li>
</ul>

';
  v_html text;
  v_changed boolean := false;
begin
  select body_html into v_html from public.cms_pages where slug = 'privacy';
  if v_html is null then
    raise exception 'cms_pages row for slug=privacy is missing';
  end if;

  if position(v_rights_new in v_html) = 0 then
    if position(v_rights_old in v_html) = 0 then
      raise exception 'privacy "your-rights" sentence not found — the page was edited; add privacy@queer.guide by hand';
    end if;
    v_html := replace(v_html, v_rights_old, v_rights_new);
    v_changed := true;
  end if;

  if position(v_retention_marker in v_html) = 0 then
    if position(v_retention_anchor in v_html) = 0 then
      raise exception 'privacy anchor <h2 id="your-rights"> not found — the page was edited; add the retention periods by hand';
    end if;
    v_html := replace(v_html, v_retention_anchor, v_retention_block || v_retention_anchor);
    v_changed := true;
  end if;

  if v_changed then
    update public.cms_pages set body_html = v_html, updated_at = now() where slug = 'privacy';
  end if;

  if (length(v_html) - length(replace(v_html, v_retention_marker, ''))) / length(v_retention_marker) <> 1 then
    raise exception 'privacy retention block present % times, expected once',
      (length(v_html) - length(replace(v_html, v_retention_marker, ''))) / length(v_retention_marker);
  end if;
end
$$;

-- ── 4. Copyright Policy: place of jurisdiction ──────────────────────────────
do $$
declare
  v_old constant text := 'is the registered seat of the operator in Switzerland, unless';
  v_new constant text := 'is the registered seat of the operator, Verein Querverbindung, in Zurich, Switzerland, unless';
  v_html text;
begin
  select body_html into v_html from public.cms_pages where slug = 'dmca';
  if v_html is null then
    raise exception 'cms_pages row for slug=dmca is missing';
  end if;
  if position(v_new in v_html) = 0 then
    if position(v_old in v_html) = 0 then
      raise exception 'dmca jurisdiction sentence not found — the page was edited; name the operator by hand';
    end if;
    update public.cms_pages
       set body_html = replace(v_html, v_old, v_new), updated_at = now()
     where slug = 'dmca';
  end if;
end
$$;

-- ── 5. Keep the English translation rows in step ────────────────────────────
update public.cms_pages_translations t
   set body_html = p.body_html,
       updated_at = now()
  from public.cms_pages p
 where t.page_id = p.id
   and p.slug in ('terms', 'privacy', 'dmca')
   and t.locale = 'en'
   and t.body_html is distinct from p.body_html;

-- ── Postconditions ───────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from public.cms_pages
                  where slug = 'terms' and position('id="who-we-are"' in body_html) > 0) then
    raise exception 'terms: new version not in place';
  end if;
  if exists (select 1 from public.cms_pages
              where slug = 'terms'
                and (body_html ~ '\[(DECISION|date|Street|Postcode)' or position('id="prohibited-activities"' in body_html) > 0)) then
    raise exception 'terms: placeholder or retired section left in the page';
  end if;
  if not exists (select 1 from public.cms_pages_translations t join public.cms_pages p on p.id = t.page_id
                  where p.slug = 'terms' and t.locale = 'de' and position('id="who-we-are"' in t.body_html) > 0) then
    raise exception 'terms: German version not stored';
  end if;
  if not exists (select 1 from public.cms_pages
                  where slug = 'privacy' and position('mailto:privacy@queer.guide' in body_html) > 0) then
    raise exception 'privacy: privacy@queer.guide missing';
  end if;
  if not exists (select 1 from public.cms_pages
                  where slug = 'dmca' and position('Verein Querverbindung, in Zurich' in body_html) > 0) then
    raise exception 'dmca: operator not named';
  end if;
end
$$;
