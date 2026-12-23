-- /blog becomes "What's new": a dated list of product updates.
--
-- The page existed as a "Blog Coming Soon" placeholder with no posts. Posts are
-- cms_pages rows with page_type 'blog_post' and parent_slug 'blog'; CMSRoutePage
-- lists them newest first and links each to /p/<slug>. New posts are added in
-- the CMS, no migration needed.
--
-- The hub update is guarded on the placeholder text, so an edit made in the CMS
-- first is kept. The post insert does nothing if the slug already exists.

update public.cms_pages
set title = 'What''s new',
    subtitle = 'Changes to Queer Guide, newest first',
    meta_title = 'What''s new | Queer Guide',
    meta_description = 'Changes and new features on Queer Guide, newest first.',
    body_html = '<p>New features and changes on Queer Guide, newest first. Found a problem or have an idea? Tell us on the <a href="/feedback">feedback board</a>.</p>',
    updated_at = now()
where slug = 'blog'
  and body_html like '%Blog Coming Soon%';

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, excerpt, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('whats-new-december-2026', 'blog_post', 'blog',
   'What''s new: December 2026',
   'Picture folders, awareness days, kink filters and faster pages',
   'Picture folders with per-member sharing, a page for every awareness day, kink and feature filters on events and venues, and faster venue and city pages.',
   'What''s new: December 2026 | Queer Guide',
   'Picture folders, awareness days, kink filters and faster pages on Queer Guide.',
   $DOC$<h2>Picture folders</h2>
<p>Your profile pictures now live in folders. Each folder has an audience, and you can share a folder with single members. Dating profiles use the same folders. Visitors see a watermarked preview; the original stays with you.</p>
<p>Public pictures can be tagged with glossary terms and shared in a tagged folder for 3 or 24 hours.</p>

<h2>Awareness days</h2>
<p>Every awareness day has its own page under <a href="/days">/days</a>, with its date in your country and the events and news linked to it.</p>

<h2>Kink and feature filters</h2>
<p>Events and venues can be filtered by features such as darkroom, sling, sauna, cruising area or dress code, and by kink. The full list is at <a href="/kinks">/kinks</a>.</p>

<h2>Safer locations</h2>
<p>Venues and events in countries that criminalise LGBTQ+ people are only shown to signed-in members. We now store only the city for these places and keep street addresses out of public reads and exports.</p>

<h2>Faster pages</h2>
<p>The venue list, city pages and the map load faster and no longer time out on large cities. Chats, filters and sticky bars stay below the iPhone status bar.</p>

<h2>Better listings</h2>
<ul>
<li>Events without their own image show a photo of the venue.</li>
<li>Venues and organisations can show photos from their own websites, after review.</li>
<li>Profile portraits show the photographer and the licence.</li>
<li>Passkey sign-in works again in the sign-in dialog.</li>
</ul>$DOC$,
   'published', 'public', '2026-12-23 09:00:00+00', now())
on conflict (slug) do nothing;
