-- Shared editorial copy for calendar, day guides, homepage and crawler metadata.
-- Checked against the primary sources stored on each row on 2026-12-02.
begin;
with editorial(slug, summary, body, sources, glossary_slug) as (values
  ('world-aids-day', 'A day of remembrance and solidarity with people living with HIV. Every 1 December, communities honour lives lost to AIDS-related illness and challenge the stigma that still surrounds HIV.', 'World AIDS Day connects remembrance with action. First observed in 1988, it brings communities together to recognise people who have died of AIDS-related illness and to support people living with HIV today.

Vigils, red-ribbon campaigns and community gatherings make space for grief, solidarity and conversations about access to HIV prevention, treatment and care. The day is observed worldwide; local programmes often extend beyond 1 December.

You can mark the day by attending a vigil, listening to people living with HIV, or supporting a community HIV organisation. Respect people’s privacy: nobody owes others disclosure of their HIV status.', '[{"url": "https://www.who.int/campaigns/world-aids-day", "label": "WHO: World AIDS Day", "checked": "2026-12-02"}]'::jsonb, null),
  ('transgender-day-of-remembrance', 'Observed on 20 November to honour trans people whose lives were lost to anti-trans violence. A time for mourning, community care and solidarity with those who continue to face violence.', 'Transgender Day of Remembrance began in 1999 when trans advocate Gwendolyn Ann Smith organised a vigil in memory of Rita Hester, a trans woman killed in 1998. It developed into an annual observance honouring trans people lost to violence.

The day centres mourning and the lives of those remembered. Vigils and memorial gatherings offer space for communities to grieve together and reflect on the conditions that allow anti-trans violence to continue.

Follow the lead of local trans organisers when attending a vigil. Ask before taking photographs or sharing anyone’s identity, and consider supporting trans-led community services. It is also fine to mark the day privately or step away when the subject feels overwhelming.', '[{"url": "https://glaad.org/tdor/", "label": "GLAAD: Transgender Day of Remembrance", "checked": "2026-12-02"}]'::jsonb, null),
  ('transgender-day-of-visibility', 'Every 31 March, a day to recognise trans and non-binary lives, creativity and contributions, while standing against discrimination. Visibility is a personal choice, never an obligation.', 'Transgender Day of Visibility creates space for trans people’s achievements, everyday lives and community. Rachel Crandall-Crocker founded the observance to give trans people a day of recognition alongside the mourning associated with Transgender Day of Remembrance.

Community events, conversations and creative work can challenge narrow portrayals of trans lives. Recognition also means listening to the barriers trans and non-binary people describe, rather than treating visibility alone as equality.

Take part by supporting trans-led projects, reading or sharing work by trans creators, or joining a local gathering. Ask permission before sharing someone’s story or photographs. Nobody needs to come out or be publicly visible to belong.', '[{"url": "https://transstudent.org/tdov/", "label": "Trans Student Educational Resources: Visibility Day", "checked": "2026-12-02"}]'::jsonb, null),
  ('idahobit', 'A worldwide day of action against homophobia, biphobia and transphobia on 17 May. Local gatherings connect the demand for equal rights with solidarity across borders.', 'IDAHOBIT stands for the International Day Against Homophobia, Biphobia and Transphobia. Its date recalls 17 May 1990, when the World Health Organization removed homosexuality from its classification of diseases.

The observance is a decentralised mobilisation: communities choose the issues and forms of action that matter locally. Talks, cultural events, demonstrations and public statements connect everyday experiences of discrimination with demands for change.

You can join an activity led by a local LGBTQ+ organisation, share campaign resources, or support work against discrimination. Public participation is not safe or possible for everyone; private learning and support are meaningful ways to take part too.', '[{"url": "https://may17.org/faq/", "label": "IDAHOBIT: purpose, history and participation", "checked": "2026-12-02"}]'::jsonb, 'homophobia'),
  ('coming-out-day', 'Marked on 11 October, Coming Out Day recognises LGBTQ+ visibility and the importance of being accepted. Whether, when and to whom someone comes out remains their own decision.', 'The first National Coming Out Day took place in the United States on 11 October 1988. Jean O’Leary and Robert Eichberg organised it on the first anniversary of the 1987 March on Washington for Lesbian and Gay Rights.

The day offers an opportunity to recognise LGBTQ+ experiences and build environments where people can be themselves. Coming out can happen many times, in different settings, and it can mean different things to different people.

There is no deadline and no duty to disclose. You can mark the day by listening without judgement, respecting someone’s chosen language and privacy, or finding a supportive community. Never share another person’s identity without their permission.', '[{"url": "https://exhibits-prod.library.cornell.edu/HRC/feature/national-coming-out-day", "label": "Cornell University Library: Coming Out Day archives", "checked": "2026-12-02"}]'::jsonb, 'coming-out'),
  ('bi-visibility-day', 'Every 23 September, a day to celebrate bisexual lives and community, challenge bi erasure, and recognise experiences that can be overlooked both within and beyond LGBTQ+ spaces.', 'Bi Visibility Day, also known as Celebrate Bisexuality Day, has been marked on 23 September since 1999. It gives bisexual people and communities a dedicated moment of recognition.

The day challenges the idea that bisexuality disappears depending on someone’s current relationship. Events and conversations also make space for biromantic experiences and the different ways people describe attraction and belonging.

Attend a bi community event, explore work by bi writers and artists, or help make your own group more welcoming. Let people define themselves; do not infer someone’s orientation from the gender of their partner.', '[{"url": "https://bivisibilityday.com/", "label": "Bi Visibility Day: background and community events", "checked": "2026-12-02"}]'::jsonb, null),
  ('lesbian-visibility-day', 'A day to recognise lesbian lives, relationships and contributions on 26 April. It brings attention to representation, community and the experiences too often left out of wider conversations.', 'Lesbian Visibility Day is observed each year on 26 April. It creates space to recognise lesbians in public life and everyday communities, and to challenge the erasure and discrimination they experience.

The date also sits within wider Lesbian Visibility Week programmes. The day has a fixed annual date; the surrounding week’s schedule depends on the organiser and year. Community events can include conversations, performances and opportunities to connect.

You can mark the day by reading lesbian authors, supporting lesbian-led projects, or joining a gathering that welcomes you. Listen to the range of experiences within lesbian communities and respect how people name their own identities.', '[{"url": "https://ilga.org/news/lesbian-visibility-day-health-wellbeing/", "label": "ILGA World: Lesbian Visibility Day", "checked": "2026-12-02"}, {"url": "https://www.lesbianvisibilityweek.com/", "label": "Lesbian Visibility Week: community programme", "checked": "2026-12-02"}]'::jsonb, 'lesbian'),
  ('intersex-awareness-day', 'Observed on 26 October to recognise intersex people and their rights. The date recalls a 1996 demonstration in Boston and draws attention to dignity, bodily autonomy and self-determination.', 'Intersex Awareness Day recalls a demonstration outside an American Academy of Pediatrics conference in Boston on 26 October 1996. Intersex activists Morgan Holmes and Max Beck joined allies to make their experiences heard.

The day centres intersex people’s voices and the right to make decisions about their own bodies. Intersex describes variations in sex characteristics; it does not determine a person’s gender identity or sexual orientation.

Learn from intersex-led organisations, share their resources with permission, and support their priorities. Avoid asking people to disclose private medical details. Intersex Awareness Day on 26 October is distinct from Intersex Day of Solidarity on 8 November.', '[{"url": "https://intersexday.org/en/intersex-awareness-day/", "label": "Intersex Day: the 1996 demonstration", "checked": "2026-12-02"}, {"url": "https://intersexday.org/en/", "label": "Intersex Day: community voices and resources", "checked": "2026-12-02"}]'::jsonb, 'intersex'),
  ('spirit-day', 'On the third Thursday of October, wearing purple signals support for LGBTQ+ young people. Spirit Day turns a visible gesture into a conversation about bullying, acceptance and belonging.', 'Spirit Day is an annual stand against the bullying of LGBTQ+ young people. Purple clothing, displays and online messages offer a shared sign of support, including for trans and non-binary youth.

The observance falls on the third Thursday of October, so its calendar date changes each year. GLAAD coordinates resources and participation across schools, workplaces, media and community groups.

Wear purple if you wish, and pair the gesture with something practical: listen to young people, review how your group responds to bullying, or share support resources. Ask permission before including young people in photographs or public campaigns.', '[{"url": "https://glaad.org/spiritday/", "label": "GLAAD: Spirit Day", "checked": "2026-12-02"}, {"url": "https://glaad.org/reference/calendar/", "label": "GLAAD: recurring community dates", "checked": "2026-12-02"}]'::jsonb, null),
  ('zero-discrimination-day', 'A UNAIDS observance on 1 March calling for equal dignity, rights and opportunity. It connects the challenge to HIV-related stigma with the wider demand to end discrimination.', 'Zero Discrimination Day is observed on 1 March. UNAIDS uses the day to draw attention to discrimination and the barriers it creates in people’s lives, including for people living with HIV.

The observance reaches beyond any one identity. It asks communities and institutions to consider who is excluded, whose voice is missing, and what needs to change so that people can participate on equal terms.

Choose a practical step in your school, workplace or community: listen to people affected by exclusion, improve access to information, or support an organisation working for equality. Let the people affected help define the change.', '[{"url": "https://www.unaids.org/en/zero-discrimination-day", "label": "UNAIDS: Zero Discrimination Day", "checked": "2026-12-02"}]'::jsonb, null),
  ('stonewall-anniversary', 'On 28 June, communities remember the 1969 Stonewall uprising in New York. Resistance to a police raid became a turning point in LGBTQ+ organising and the history of Pride.', 'In the early hours of 28 June 1969, police raided the Stonewall Inn in New York’s Greenwich Village. Patrons and people nearby resisted; confrontations and demonstrations continued over several nights.

Stonewall was a catalyst for a growing rights movement, not the beginning of all queer activism. The anniversary is a chance to understand that resistance in context and recognise the organising that came before and after it.

Mark the date by exploring historical accounts, visiting an archive or exhibition, or joining a community discussion. Use the history timeline to follow the wider movement rather than reducing the uprising to a single person or moment.', '[{"url": "https://www.nps.gov/articles/000/stonewall-national-monument-landscape-976163.htm", "label": "National Park Service: Stonewall history", "checked": "2026-12-02"}]'::jsonb, 'stonewall-uprising'),
  ('lgbt-history-month', 'A month for discovering the people, movements and everyday lives that shaped queer history. Dates vary: February in the UK, May for Germany’s Queer History Month, and October in the United States and Canada.', 'LGBT+ History Month makes room for stories often missing from mainstream history: community organising, creative work, resistance and everyday queer lives. Exhibitions, talks and education projects bring those histories into the present.

The US observance began in 1994 through teacher Rodney Wilson and other educators and community members. Schools OUT established the UK programme. These are related initiatives with their own organisers and calendars, rather than one worldwide month.

The calendar lists the regional dates held by Queer Guide. Germany’s entry refers to the Queer History Month programme, which began in Berlin; it does not imply a single nationally mandated observance. Other countries and local programmes may use different dates.

Explore an archive, attend a history walk, or learn about someone whose experience differs from your own. Follow the history timeline and personalities directory to keep learning throughout the year.', '[{"url": "https://lgbthistorymonth.com/background", "label": "Equality Forum: US history and origins", "checked": "2026-12-02"}, {"url": "https://lgbtplushistorymonth.co.uk/", "label": "Schools OUT: UK LGBT+ History Month", "checked": "2026-12-02"}, {"url": "https://www.queerhistory.de/", "label": "Queer History Month: Berlin programme", "checked": "2026-12-02"}, {"url": "https://www.canada.ca/en/department-national-defence/maple-leaf/defence/2022/10/lgbt-history-month-importance-defence-team.html", "label": "Government of Canada: October history month", "checked": "2026-12-02"}]'::jsonb, null)
)
update public.observances o
set summary = e.summary,
    body = e.body,
    sources = e.sources,
    tag_id = coalesce(o.tag_id, (select id from public.unified_tags where slug = e.glossary_slug)),
    updated_at = now()
from editorial e
where o.slug = e.slug and o.status = 'published';

do $verify$
begin
  if (select count(*) from public.observances where status = 'published' and body is not null and sources @> '[{"checked":"2026-12-02"}]'::jsonb) < 12 then
    raise exception 'Expected all 12 published observances to have sourced background copy';
  end if;
end $verify$;
commit;
