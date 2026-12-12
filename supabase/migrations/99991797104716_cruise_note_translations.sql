-- Translations for cruise port notes.
--
-- cruise_ports.note is editorial free text written in English ("Subject to
-- port approvals", "Embarkation 15:00-17:00", "For Rome"). The event page is
-- read in 11 languages and printed the English note on every one of them.
--
-- WHY A TABLE KEYED BY THE NOTE TEXT, NOT A COLUMN ON cruise_ports.
-- admin_save_cruise (99991796915209) deletes and re-inserts every port of a
-- sailing on each save, so a per-row translation column would be wiped by the
-- next CMS edit. Keyed by the source text instead:
--   * a translation survives re-saves, and applies to the same note on any
--     sailing;
--   * an EDITED note no longer matches, so the reader sees the new English
--     text rather than a stale translation of the old one.
--
-- get_cruise_sailing gains 'note_i18n' per port: {locale: text} for the
-- port's exact note, or null. English is the note itself and is not stored.
-- The function is PATCHED (one exactly-once text replacement of its live
-- definition, comments stripped first), not restated.

create table if not exists public.cruise_note_translations (
  source     text not null,
  locale     text not null check (locale in ('de','es','fr','it','pt','ru','ja','ko','zh','ar')),
  text       text not null check (btrim(text) <> ''),
  updated_at timestamptz not null default now(),
  primary key (source, locale)
);

comment on table public.cruise_note_translations is
  'Translations of cruise_ports.note, keyed by the exact English note text. An edited note stops matching and falls back to English.';

alter table public.cruise_note_translations enable row level security;

drop policy if exists cruise_note_translations_public_read on public.cruise_note_translations;
create policy cruise_note_translations_public_read on public.cruise_note_translations
  for select using (true);
drop policy if exists cruise_note_translations_admin_all on public.cruise_note_translations;
create policy cruise_note_translations_admin_all on public.cruise_note_translations
  for all using (public.has_role_jwt('admin')) with check (public.has_role_jwt('admin'));

revoke all on table public.cruise_note_translations from anon, authenticated;
grant select on table public.cruise_note_translations to anon, authenticated;
grant insert, update, delete on table public.cruise_note_translations to authenticated;

insert into public.cruise_note_translations (source, locale, text)
select v.source, l.locale, l.text
from (values
  ('Subject to port approvals', jsonb_build_object(
     'de','Vorbehaltlich der Hafengenehmigungen','es','Sujeto a la autorización de los puertos',
     'fr','Sous réserve des autorisations portuaires','it','Soggetto alle autorizzazioni portuali',
     'pt','Sujeito a autorizações portuárias','ru','При условии разрешения портов',
     'ja','寄港許可が下りることが条件','ko','항만 허가에 따라 변경될 수 있음',
     'zh','以港口批准为准','ar','رهنًا بموافقة الموانئ')),
  ('Embarkation 13:00-17:00', jsonb_build_object(
     'de','Einschiffung 13:00-17:00','es','Embarque 13:00-17:00','fr','Embarquement 13:00-17:00',
     'it','Imbarco 13:00-17:00','pt','Embarque 13:00-17:00','ru','Посадка 13:00-17:00',
     'ja','乗船 13:00-17:00','ko','승선 13:00-17:00','zh','登船 13:00-17:00','ar','الصعود 13:00-17:00')),
  ('Embarkation 15:00-17:00', jsonb_build_object(
     'de','Einschiffung 15:00-17:00','es','Embarque 15:00-17:00','fr','Embarquement 15:00-17:00',
     'it','Imbarco 15:00-17:00','pt','Embarque 15:00-17:00','ru','Посадка 15:00-17:00',
     'ja','乗船 15:00-17:00','ko','승선 15:00-17:00','zh','登船 15:00-17:00','ar','الصعود 15:00-17:00')),
  ('Embarkation 15:00-17:00; port named as Athens by the operator', jsonb_build_object(
     'de','Einschiffung 15:00-17:00; der Veranstalter nennt den Hafen „Athen“',
     'es','Embarque 15:00-17:00; el operador indica el puerto como Atenas',
     'fr','Embarquement 15:00-17:00 ; l’opérateur indique le port comme Athènes',
     'it','Imbarco 15:00-17:00; l’operatore indica il porto come Atene',
     'pt','Embarque 15:00-17:00; o operador indica o porto como Atenas',
     'ru','Посадка 15:00-17:00; оператор указывает порт как Афины',
     'ja','乗船 15:00-17:00、運営会社は港を「アテネ」と表記',
     'ko','승선 15:00-17:00, 운영사는 항구를 아테네로 표기',
     'zh','登船 15:00-17:00；运营方将港口标为雅典',
     'ar','الصعود 15:00-17:00؛ يسمّي المنظّم الميناء أثينا')),
  ('Disembarkation', jsonb_build_object(
     'de','Ausschiffung','es','Desembarque','fr','Débarquement','it','Sbarco','pt','Desembarque',
     'ru','Высадка','ja','下船','ko','하선','zh','下船','ar','النزول')),
  ('Disembarkation until 10:00', jsonb_build_object(
     'de','Ausschiffung bis 10:00','es','Desembarque hasta las 10:00','fr','Débarquement jusqu’à 10:00',
     'it','Sbarco entro le 10:00','pt','Desembarque até às 10:00','ru','Высадка до 10:00',
     'ja','10:00まで下船','ko','10:00까지 하선','zh','10:00前下船','ar','النزول حتى 10:00')),
  ('Departs 03:00 the next morning', jsonb_build_object(
     'de','Abfahrt am nächsten Morgen um 03:00','es','Zarpa a las 03:00 de la mañana siguiente',
     'fr','Départ le lendemain à 03:00','it','Partenza alle 03:00 del mattino seguente',
     'pt','Parte às 03:00 da manhã seguinte','ru','Отправление в 03:00 следующего утра',
     'ja','翌朝03:00出港','ko','다음 날 아침 03:00 출항','zh','次日凌晨03:00启航','ar','المغادرة الساعة 03:00 صباح اليوم التالي')),
  ('At anchor', jsonb_build_object(
     'de','Liegt vor Anker','es','Fondeado','fr','Au mouillage','it','All’ancora','pt','Ancorado',
     'ru','На якоре','ja','沖合に停泊','ko','정박(앵커링)','zh','锚泊','ar','راسية على المرساة')),
  ('For Rome', jsonb_build_object(
     'de','Für Rom','es','Para Roma','fr','Pour Rome','it','Per Roma','pt','Para Roma',
     'ru','Для Рима','ja','ローマ観光の拠点','ko','로마행','zh','前往罗马','ar','للوصول إلى روما')),
  ('For Rome; disembarkation', jsonb_build_object(
     'de','Für Rom; Ausschiffung','es','Para Roma; desembarque','fr','Pour Rome ; débarquement',
     'it','Per Roma; sbarco','pt','Para Roma; desembarque','ru','Для Рима; высадка',
     'ja','ローマ観光の拠点、下船','ko','로마행, 하선','zh','前往罗马；下船','ar','للوصول إلى روما؛ النزول')),
  ('For Pisa and Florence', jsonb_build_object(
     'de','Für Pisa und Florenz','es','Para Pisa y Florencia','fr','Pour Pise et Florence',
     'it','Per Pisa e Firenze','pt','Para Pisa e Florença','ru','Для Пизы и Флоренции',
     'ja','ピサ・フィレンツェ観光の拠点','ko','피사·피렌체행','zh','前往比萨和佛罗伦萨','ar','للوصول إلى بيزا وفلورنسا')),
  ('For Nice', jsonb_build_object(
     'de','Für Nizza','es','Para Niza','fr','Pour Nice','it','Per Nizza','pt','Para Nice',
     'ru','Для Ниццы','ja','ニース観光の拠点','ko','니스행','zh','前往尼斯','ar','للوصول إلى نيس')),
  ('Elba', jsonb_build_object(
     'de','Elba','es','Elba','fr','Île d’Elbe','it','Elba','pt','Elba',
     'ru','Эльба','ja','エルバ島','ko','엘바섬','zh','厄尔巴岛','ar','إلبا')),
  ('Corsica', jsonb_build_object(
     'de','Korsika','es','Córcega','fr','Corse','it','Corsica','pt','Córsega',
     'ru','Корсика','ja','コルシカ島','ko','코르시카','zh','科西嘉岛','ar','كورسيكا')),
  ('Apulia', jsonb_build_object(
     'de','Apulien','es','Apulia','fr','Pouilles','it','Puglia','pt','Apúlia',
     'ru','Апулия','ja','プーリア','ko','풀리아','zh','普利亚','ar','بوليا')),
  ('Sicily', jsonb_build_object(
     'de','Sizilien','es','Sicilia','fr','Sicile','it','Sicilia','pt','Sicília',
     'ru','Сицилия','ja','シチリア島','ko','시칠리아','zh','西西里岛','ar','صقلية')),
  ('Listed as Danzig', jsonb_build_object(
     'de','Vom Veranstalter als „Danzig“ angegeben','es','Indicado como Danzig','fr','Indiqué comme Dantzig',
     'it','Indicato come Danzica','pt','Indicado como Danzig','ru','Указан как Данциг',
     'ja','「ダンツィヒ」と表記','ko','단치히로 표기','zh','标为但泽','ar','مُدرج باسم دانتسيغ')),
  ('Listed as Bornholm; port town not named', jsonb_build_object(
     'de','Vom Veranstalter als „Bornholm“ angegeben; Hafenort nicht genannt',
     'es','Indicado como Bornholm; no se nombra la ciudad portuaria',
     'fr','Indiqué comme Bornholm ; la ville portuaire n’est pas précisée',
     'it','Indicato come Bornholm; la città portuale non è indicata',
     'pt','Indicado como Bornholm; a cidade portuária não é nomeada',
     'ru','Указан как Борнхольм; портовый город не назван',
     'ja','「ボーンホルム」と表記、港町は不明','ko','보른홀름으로 표기, 항구 도시는 명시되지 않음',
     'zh','标为博恩霍尔姆；未注明港口城镇','ar','مُدرج باسم بورنهولم؛ لم يُذكر اسم مدينة الميناء'))
) v(source, tr)
cross join lateral jsonb_each_text(v.tr) l(locale, text)
on conflict (source, locale) do update set text = excluded.text, updated_at = now();

-- Patch get_cruise_sailing: add 'note_i18n' beside 'note'.
do $patch$
declare
  v_def text := regexp_replace(pg_get_functiondef('public.get_cruise_sailing(uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  v_pat text := '''note'',\s*p\.note,';
  v_n   int;
begin
  if position('note_i18n' in v_def) > 0 then
    raise notice 'get_cruise_sailing already returns note_i18n, not patched';
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_def, v_pat, 'g');
  if v_n <> 1 then
    raise exception 'get_cruise_sailing patch anchor found % times, expected 1', v_n;
  end if;
  execute regexp_replace(v_def, v_pat,
    '''note'', p.note, ''note_i18n'', (select jsonb_object_agg(t.locale, t.text) from public.cruise_note_translations t where t.source = p.note),');
end
$patch$;

do $verify$
declare
  v_missing int;
  v_def text := regexp_replace(pg_get_functiondef('public.get_cruise_sailing(uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('note_i18n' in v_def) = 0 then
    raise exception 'cruise_note_translations: get_cruise_sailing does not return note_i18n';
  end if;
  if (select count(*) from public.cruise_note_translations) < 18 * 10 then
    raise exception 'cruise_note_translations: expected at least 180 rows, got %',
      (select count(*) from public.cruise_note_translations);
  end if;
  -- Every seeded source carries all ten locales.
  select count(*) into v_missing
    from (select source from public.cruise_note_translations group by source having count(*) <> 10) x;
  if v_missing <> 0 then
    raise exception 'cruise_note_translations: % notes lack a locale', v_missing;
  end if;
  if has_table_privilege('anon', 'public.cruise_note_translations', 'INSERT') then
    raise exception 'cruise_note_translations: anon can write';
  end if;
end
$verify$;
