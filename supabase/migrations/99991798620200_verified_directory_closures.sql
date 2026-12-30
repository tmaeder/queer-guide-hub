select set_config('app.actor','migration:verified_directory_closures',true);

-- Keep historical premises. SchwuZ e.V. continues to organise events elsewhere.
with sources(slug,city,source) as (values
 ('schwuz-10','Berlin','https://www.berlin.de/en/clubs/8871999-4469452-schwuz.en.html'),
 ('schwuz-no-1-1','Berlin','https://www.rbb24.de/kultur/beitrag/2026/04/schwuz-partyreihe-rebranding-wechselnde-locations-queer.html'),
 ('schwuz-no-2-1','Berlin','https://www.tagesspiegel.de/berlin/nach-der-schliessung-des-schwuz-vor-einem-jahr-wenn-die-raume-es-hergeben-ziehen-wir-auch-ins-rote-rathaus-16217856.html'),
 ('schwuz-no-3-1','Berlin','https://www.tagesspiegel.de/berlin/nach-der-schliessung-des-schwuz-vor-einem-jahr-wenn-die-raume-es-hergeben-ziehen-wir-auch-ins-rote-rathaus-16217856.html'),
 ('schwuz-no-4-1','Berlin','https://www.tagesspiegel.de/berlin/nach-der-schliessung-des-schwuz-vor-einem-jahr-wenn-die-raume-es-hergeben-ziehen-wir-auch-ins-rote-rathaus-16217856.html'),
 ('the-glory','London','https://camra.org.uk/pubs/glory-bethnal-green-155603'),
 ('therapy-nyc','New York','https://nyontap.com/bars/1624/therapy/'),
 ('therapy-3','New York','https://nyontap.com/bars/1624/therapy/'),
 ('barrage-2','New York','https://nyontap.com/bars/367/barrage/'),
 ('bedlam-1','New York','https://newyork.gaycities.com/bars/302071-bedlam-bar-lounge'),
 ('l39','Basel','https://tageswoche.ch/stadtleben/basler-schwulenszene-verliert-ihr-aeltestes-stammlokal/'),
 ('magnusbar-1','Zürich','https://zurich.gaycities.com/bars/1434-magnus-bar'),
 ('gay-aqua-sauna','Wallisellen','https://wunderkammer-glattpark.ch/wp-content/uploads/2017/08/2017-08-18-im-zauberwald-mit-pickel-zuercher-unterlaender.pdf#page=1')
)
update public.venues v set closure_status=case when v.slug like 'schwuz-no-%' then 'relocated' else 'permanently_closed' end,
 closure_source=s.source,updated_at=now()
from sources s where v.slug=s.slug and v.city=s.city and v.duplicate_of_id is null
 and v.review_status='approved' and v.closure_status='open' and v.closed_at is null
 and v.closure_source is null and v.verified_at is null
 and not exists(select from public.events e where e.venue_id=v.id and e.status is distinct from 'cancelled'
   and coalesce(e.end_date,e.start_date)>=current_date);

with sources(qid,source) as (values
 ('Q5374149','https://healthweb-back.health.ny.gov/funding/single_source/c31310gg.htm'),
 ('Q5528669','https://www.rte.ie/news/ireland/2017/0518/876090-glen/'),
 ('Q3545271','https://exhibits.gerberhart.org/exhibits/show/chicago-lgbtq-history-1924-197/henry-gerber'),
 ('Q4645334','https://consecratedlife.archchicago.org/documents/1168101/1196410/OFR%2BUpdate%2B6-15-17%2B-%2BPDF/2ed6ffaa-5cb7-4608-91da-dcace66f5205'),
 ('Q6772838','https://www.eqca.org/about/'),
 ('Q21188217','https://en.wikipedia.org/wiki/Gay_Voter%27s_League')
)
update public.organizations o set is_defunct=true,status='archived',updated_at=now(),
 field_provenance=o.field_provenance||jsonb_build_object('is_defunct',
 jsonb_build_object('source','editorial','url',s.source,'date',current_date,'before_status',o.status))
from sources s where o.field_provenance#>>'{name,qid}'=s.qid and o.status='active'
 and o.duplicate_of_id is null and not o.is_defunct and o.claimed_by is null
 and not exists(select from public.events e where e.organizer_id=o.id and e.status is distinct from 'cancelled'
   and coalesce(e.end_date,e.start_date)>=current_date);
