# Adressen einheitlich speichern: Plan

Stand: 2026-12-17. Alle Zahlen stammen aus den 49.131 Venues, die ohne Anmeldung
lesbar sind (Venues in Ländern mit Strafbarkeit fehlen). Vor jeder Phase neu messen.

## 1. Ausgangslage

`venues.address` (ebenso `events`, `hotels`, `organizations`) ist Freitext, so wie
die Quelle ihn liefert. Strukturiert und weitgehend gefüllt sind nur die Felder
daneben:

| Feld | gefüllt | Herkunft |
|---|---|---|
| `country_id` | 99 % | Trigger `derive_entity_geo_address` |
| `postal_code` | 94 % | Geocoder (`geo_address_queue` → Photon) |
| `state` | 92 % | `cities.region_name` |
| `address` (nicht leer) | 89 % | 29 `source-*`-Funktionen, Admin-UI, Uploads |

Was im Freitext steckt (43.523 Venues mit Adresse):

- Hausnummer vorne („96 Donegall Street“) 19.205, sonst hinten, unklar oder fehlend
- Stadt im Text 25.514, Postleitzahl 16.411, Landname 6.381, mehrzeilig 1.875
- 5.608 Adressen sind ein leerer String statt `NULL`

Es gibt bereits `venues.address_normalized` (nur Venues, Trigger
`venues_maintain_normalized`): kleingeschrieben, Abkürzungen vereinheitlicht
(„street“ → „st“). Das ist ein Vergleichsschlüssel für die Dublettensuche, kein
Speicherformat, und hilft bei umgekehrter Reihenfolge nicht.

Folgen heute:

- Dubletten mit gleicher Adresse werden nicht erkannt, wenn Straße, Ort und PLZ
  verschieden angeordnet sind (Belfast „Kremlin“, PR #6857).
- Die Anzeige wiederholt Stadt und PLZ, die schon in eigenen Feldern stehen, und
  das in wechselnder Reihenfolge.
- Geocoding und Routing bekommen Text mit Querstraßen, Stockwerken und Landnamen.

## 2. Wie weit kommt eine einfache Zerlegung?

Probe: Adresse an Komma, Semikolon und Zeilenumbruch teilen, Teile entfernen, die
nur Stadt, PLZ, Bundesland oder Land sind, und den Rest in Straße und Hausnummer
teilen.

| Ergebnis | Anteil |
|---|---|
| ein Teil, Nummer vorne | 30,8 % |
| ein Teil, Nummer hinten | 15,0 % |
| mehrere Teile übrig | 35,5 % |
| ohne Hausnummer | 11,5 % |
| Nummer unklar (Japan, Bereiche) | 3,6 % |
| nur ein Ort | 3,5 % |

Zerlegbar nach Land: US 78 %, CH 79 %, DE 70 %, CA 69 %, GB 38 %, FR 29 %, IT 26 %,
ES 24 %, AU 23 %, MX 18 %, JP 12 %, BR 8 %.

Schluss: Regeln tragen für Nordamerika und den deutschsprachigen Raum. Für
Frankreich („2, Rue de …“), Spanien („C. Butibamba, 9“), Brasilien und Japan
nicht. Wer allein mit Regeln zerlegt, schreibt in diesen Ländern falsche Straßen.

## 3. Zielbild

Neue Spalten auf `venues`, `events`, `hotels`, `organizations`:

| Spalte | Inhalt |
|---|---|
| `street` | Straßenname, wie im Land üblich geschrieben |
| `house_number` | Text, auch „62A“, „447-449“, „1-6-17“ |
| `address_extra` | Stockwerk, Einheit, Gebäude, Querstraße („5F“, „(Harvard St)“) |
| `address_raw` | Originaltext der Quelle, wird nie überschrieben |
| `address_parse` | jsonb: Verfahren, Version, Konfidenz, Zeitpunkt |

`postal_code`, `city`, `state` und `country_id` bleiben die Strukturfelder für den
Rest der Adresse.

`address` bleibt zunächst bestehen, damit kein Leser bricht. Ziel ist, dass
`address` aus den Komponenten erzeugt wird (siehe 3.2).

### 3.1 Speichern ist einheitlich, anzeigen ist landesüblich

Einheitlich heißt: gleiche Felder für alle Länder. Die Anzeige folgt der Ordnung
des Landes (Hausnummer vor der Straße in US/GB/FR, danach in DE/CH/IT/ES; PLZ vor
oder nach dem Ort). Dafür eine fertige Vorlagensammlung pro Land verwenden, z. B.
die OpenCage `address-formatting`-Vorlagen. Lizenz und Paket vor Phase 4 prüfen.
Eine Funktion für Frontend und Crawler-HTML (`functions/_lib/detail.ts`), damit
beide dasselbe zeigen.

### 3.2 Ein Trigger wie bei Telefonnummern

`address_canonical_guard()` (BEFORE INSERT OR UPDATE, `zz`-Name, damit er nach
`trg_*_geo_derive` läuft) nach dem Muster von `phone_canonical_guard`:

1. Leerer String → `NULL`.
2. Wenn `address` sich ändert: Originaltext nach `address_raw`, Zerlegung
   versuchen, Komponenten nur bei ausreichender Konfidenz schreiben.
3. Nichts verwerfen: Was sich nicht zerlegen lässt, bleibt vollständig in
   `address_raw`, und `address_parse` hält den Grund fest.
4. Die private Adress-Sperrliste (`private_address_blocklist`) prüft auch die
   Komponenten, nicht nur den Freitext.

Der Trigger muss alle ~20 Schreibwege abdecken (29 `source-*`-Funktionen, Admin,
Uploads). Deshalb Trigger statt Code in jedem Schreiber; eine Abdeckung pro
Schreiber würde drei von vier offen lassen.

## 4. Woher die Zerlegung kommt

Reihenfolge der Quellen, die beste gewinnt:

1. **Strukturierte Quelldaten.** Manche Quellen haben Straße und Hausnummer
   getrennt und kleben sie selbst zusammen. Beispiel `source-osm-venue`
   (`index.ts:110`): `[addr:housenumber, addr:street].join(' ')`, also auch für
   deutsche Adressen „59 Möhnestraße“. JSON-LD-Quellen liefern dagegen nur
   `streetAddress` als einen Text; dort hilft das nicht. Zuerst `NormalizedItem`
   (`_shared/source-adapter.ts`) um `street` / `house_number` erweitern und die
   Komponenten bis zum Commit durchreichen. Das ist dieselbe Vertragslücke wie
   bei der Barrierefreiheit (CLAUDE.md, „Accessibility contract gap“).
2. **Geocoder-Antwort.** `backfill-venue-cities` fragt bereits Photon/Nominatim
   und bekommt `street`, `housenumber`, `postcode` zurück, nutzt davon aber nur
   die PLZ. Komponenten übernehmen, wenn die Hausnummer zur gespeicherten passt
   (die Funktion prüft das schon: `houseNumberContradicts`).
3. **Regel-Parser in SQL**, nur für Länder mit gemessener Trefferquote (US, CA,
   DE, AT, CH, NL, BE, Nordeuropa). Andere Länder: keine Regelzerlegung.
4. **Unzerlegt lassen.** Lieber `street IS NULL` als eine falsche Straße.

Ein schwerer Parser wie libpostal passt nicht in eine Edge-Funktion (Modelle
~2 GB). Nur prüfen, falls die Quellen 1-3 nach Phase 3 zu wenig abdecken.

## 5. Phasen

| Phase | Inhalt | Schreibt Daten? |
|---|---|---|
| 0 | Messen auf allen Zeilen (service_role), inkl. gesperrter Venues, Events, Hotels, Orgs | nein |
| 1 | Spalten anlegen, leere Strings → `NULL`, `address_raw` befüllen | ja, nur additiv |
| 2 | Quellvertrag erweitern, Commit-Funktionen schreiben Komponenten | neue Zeilen |
| 3 | Backfill aus Geocoder-Antworten und Regel-Parser, in Batches ≤ 300 (Such-Trigger) | ja, nur leere Komponenten |
| 4 | Anzeige aus Komponenten, landesübliche Vorlagen, Frontend + Crawler | nein |
| 5 | Dublettensuche vergleicht Komponenten statt `dedup_street_key` | Merges |
| 6 | (zurückgestellt, Entscheidung 1) `address` aus Komponenten ableiten | ja |

Jede schreibende Phase: Probelauf auf Prod in einer Transaktion mit erzwungenem
Rollback, Stichprobe von Hand lesen, Postconditions im Migrations-`DO`-Block.

## 6. Prüfen, dass es hält

Sentinel `address_signals()` (service_role), in `check-pipeline-health.mjs`:

- `empty_string_address` = 0 (harte Invariante)
- `trigger_attached` je Tabelle, getrennt gemeldet, damit ein fehlender Trigger
  nicht wie ein sauberer Bestand aussieht
- Anteil mit Komponenten je Land (nur Warnung, Fortschritt)
- `components_contradict_raw`: Hausnummer in Komponenten nicht im Originaltext
  (harte Invariante, fängt Parserfehler)

Unit-Tests mit echten Adressen pro Land (Fixtures aus der Messung), Regressions-
fälle aus diesem Plan: Belfast Kremlin, „2, Rue de la République“,
„C. Butibamba, 9“, „中央区西心斎橋1-6-17“, „Bars“.

## 7. Risiken

- **Falsche Zerlegung ist schlimmer als keine.** Eine falsche Straße führt
  Besucher an den falschen Ort. Deshalb Konfidenz-Schwelle und Länderliste.
- **Private Adressen.** Mehr Strukturfelder sind mehr Stellen, an denen eine
  Privatadresse landen kann; die Sperrliste muss alle prüfen.
- **Gesperrte Venues.** Komponenten erben dieselbe RLS wie die Zeile; Suchindex
  und Crawler-HTML dürfen für Anonyme nichts Neues zeigen.
- **Schreibwellen.** Jedes UPDATE auf `venues` stößt einen Such-Reindex an.
  Backfill in kleinen Batches, und der Trigger schreibt nur bei echter Änderung.
- **Mehrere Schreiber.** Ein Trigger, der nur auf `UPDATE OF address` hört,
  verpasst Schreiber, die andere Spalten setzen; Muster wie beim Telefon-Trigger
  (ungescoped, früher Ausstieg bei unveränderter Zeile).

## 8. Entscheidungen (2026-12-17)

1. **Originaltext bleibt vorerst sichtbar.** `address_raw` wird gespeichert und
   `address` wird nicht aus den Komponenten abgeleitet. Phase 6 entfällt bis auf
   Weiteres. Phase 4 zeigt die zusammengesetzte Adresse nur dort, wo die
   Zerlegung sicher ist, sonst den Originaltext.
2. **Reihenfolge der Länder nach Anzahl Venues.** Für den Regel-Parser kommen nur
   Länder in Frage, in denen die Probe in Abschnitt 2 trägt; innerhalb davon nach
   Anzahl: US (11.501), DE (2.901), CH (1.237), CA (896), dann die kleineren
   Länder mit Hausnummer hinten (NL, BE, AT, Nordeuropa) nach erneuter Messung.
   Länder mit niedriger Quote (FR 4.085, ES 2.559, GB 2.425, JP, BR, IT, MX, AU)
   bekommen Komponenten nur aus Quelldaten oder Geocoder, ebenfalls nach Anzahl.
3. **Events übernehmen die Adresse ihrer Venue.** Ein Event mit `venue_id` zeigt
   die Adresse der Venue und speichert keine eigene Zerlegung. Eigene Komponenten
   nur für Events ohne Venue. Grobe Größen (PostgREST-Schätzung, anon-lesbar):
   91.418 Events, davon ~20.569 mit Venue (~5.688 davon zusätzlich mit eigenem
   Adresstext) und ~19.592 ohne Venue, aber mit Adresstext. In Phase 0 genau
   messen, und prüfen, ob eigener Event-Text und Venue-Adresse sich
   widersprechen (dann falsche Venue-Verknüpfung, nicht Adressproblem; siehe
   `event_venue_link_signals()`). Der Originaltext des Events bleibt in
   `address_raw` erhalten.

## 9. Phase 0: Messung (2026-12-19)

Skript: `scripts/data-quality/measure-address-phase0.mjs` (nur lesend), Rohdaten:
`scripts/data-quality/out/address-phase0-2026-12-19.json`. Gemessen mit dem
Parser, den der Backlog-Treiber wirklich benutzt (`src/lib/addressParse.ts`).

**Einschränkung:** gemessen mit dem öffentlichen Schlüssel. Gesperrte Einträge
(Länder mit Strafbarkeit) fehlen, ebenso alles, was RLS für Anonyme ausblendet:
von `hotels` sind nur 324 Zeilen lesbar, von `organizations` 8.995. Für die volle
Zahl das Skript mit `SUPABASE_SERVICE_ROLE_KEY` laufen lassen.

### Stand seit dem Plan

Eine andere Sitzung hat am 2026-12-18 Teile von Phase 1 bis 3 für **Venues**
umgesetzt (Migrationen `99991797638347`, `99991797638358`):

- `venues.street` / `house_number` / `address_extra` existieren auf Prod.
- Ein Trigger macht leere Strings in diesen Feldern zu `NULL` und leert sie, wenn
  sich `address` ändert. Die Sperrliste für Privatadressen prüft die neuen Felder.
- Ingest: `NormalizedItem.location` hat die Felder, `source-osm-venue` liefert sie.
- Backlog-Treiber `backfill-venue-address-parts.mjs`: noch **nicht angewendet**,
  alle 49.107 lesbaren Venues haben `street IS NULL`.

Offen gegenüber dem Plan: `address_raw` / `address_parse`, leere `address`-Strings
(nicht die neuen Felder), Events, Hotels, Organisationen, Sentinel.

### Ergebnisse

| Tabelle | Zeilen | mit Adresse | `''` | Parser zerlegt |
|---|---|---|---|---|
| venues | 49.107 | 43.492 | **5.615** | 16.396 (37,7 %) |
| events ohne Venue | 73.729 | 29.818 | 0 | 20.994 (70,4 %) |
| organizations (anon) | 8.995 | 5.695 | 0 | 2.408 (42,3 %) |
| hotels (anon) | 324 | 12 | 0 | 3 |

Venues, Ablehnungsgründe: Segment nicht zuordenbar 10.918, keine Hausnummer
7.852, kein Länderregel 5.342 (u. a. JP, TH), PLZ im Text widerspricht
`postal_code` 2.883.

Venues nach Land (Anzahl, zerlegt): US 11.495 / 58 %, FR 4.082 / 28 %,
DE 2.920 / 60 %, ES 2.558 / 32 %, GB 2.423 / 36 %, JP 1.307 / 0 %,
CH 1.236 / 79 %, BR 1.206 / 15 %, IT 1.120 / 32 %, CA 894 / 77 %.

Venues nach Quelle (Anzahl, zerlegt): gayout 13.985 / 25 %, spartacus 4.438 /
59 %, unknown 4.231 / 27 %, agendaq 3.017 / 14 %, lavenderatlas 2.265 / 23 %,
tripadvisor 2.195 / 35 %, outxout 2.194 / 63 %, refuge-restrooms 1.802 / 80 %,
nude-places 1.373 / 1 %, prideplaces 600 / 92 %.

Events mit Venue (20.603): eigener Text gleich dem der Venue 9.258, einer enthält
den anderen 4.417, gleiche Hausnummer 5.296, **verschieden 966 (4,7 %)**, Venue
nicht lesbar 604.

### Befunde

1. **Viele Venue-„Adressen“ sind keine Adressen.** Häufigste Texte: „Paris“ 80,
   „Bars“ 69, „Centre Médico-Social“ 55, „Restaurants“ 27, „Danceclubs“ 23,
   „Leather & Fetish Shops“ 22, „Turkey“ 24, dazu Gebäudenamen ohne Straße
   („Maison Départementale de la Solidarité“). Das sind Kategorien, Städte oder
   Einrichtungsnamen aus den Quellen. Sie müssen vor jeder Zerlegung als
   „keine Adresse“ erkannt werden, sonst gewinnt bei Events (Entscheidung 3) die
   schlechtere Angabe.
2. **Die 966 abweichenden Events sind meist Venues ohne echte Adresse.**
   Beispiele: Event „8288 Santa Monica Boulevard“, Venue „Restaurants“; Event
   „133 Turk St, San Francisco“, Venue „Bars“. Entscheidung 3 braucht deshalb
   eine Regel: Übernahme der Venue-Adresse nur, wenn die Venue eine echte hat,
   sonst gibt die Event-Adresse der Venue ihre Adresse (Review, nicht automatisch).
3. **2.883 Venues mit PLZ-Widerspruch** zwischen Text und `postal_code`. Entweder
   ist die geocodierte PLZ falsch oder der Text gehört zu einem anderen Ort.
   Eigene Prüfung vor dem Backfill; nicht zerlegen.
4. **Quelle bestimmt die Qualität.** prideplaces (92 %), refuge-restrooms (80 %),
   outxout (63 %) sind sauber; gayout (25 %, größte Quelle), agendaq (14 %) und
   nude-places (1 %) liefern meist keine Straßenadresse. Für Phase 2 lohnt der
   Blick in deren Rohdaten am meisten.
5. **Events ohne Venue zerlegen sich besser** (70 %) als Venues, vor allem US
   (92 %) und CH (96 %).

### Nächste Schritte

1. ~~Klasse „keine Adresse“ messen und in `addressParse.ts` als eigene Ablehnung
   führen.~~ Erledigt, siehe Abschnitt 10.
2. Backlog-Treiber für die Länder mit hoher Quote anwenden, nach Anzahl (Entscheidung
   2): US, DE, CH, CA zuerst, je mit Stichprobe von Hand. Stichprobe und
   Parser-Korrekturen erledigt (Abschnitt 11); das Schreiben steht aus und
   braucht den Supabase-Zugang.
3. Leere `address`-Strings (5.615) zu `NULL`.
4. Messung mit Service-Key wiederholen (gesperrte Zeilen, Hotels, Orgs).
5. ~~Reihenfolge Straße/Hausnummer pro Land aus den Adressvorlagen lesen statt aus
   eigenen Listen.~~ Erledigt, siehe Abschnitt 12.

## 10. Klasse „keine Adresse“ (2026-12-20)

`parseAddress` lehnt jetzt zuerst mit `not_an_address` ab, unabhängig vom Land.
Die Prüfung steht in `classifyNonAddress` (`src/lib/addressParse.ts`) und gibt
eine von vier Arten zurück:

| Art | Bedeutung | Beispiele |
|---|---|---|
| `place` | nur Ortsnamen (eigene Stadt/Region/Land der Zeile oder aus der Ortsliste des Aufrufers) | „Paris“, „Berlin, Germany“, „Turkey“ |
| `category` | Kategorie einer Quelle (alle gemessenen stammen von spartacus) | „Bars“, „Leather & Fetish Shops“ |
| `placeholder` | Platzhalter | „None“, „Various locations“, „Unnamed Road“ |
| `no_street` | Name ohne Ziffer und ohne Straßenwort | „Centre Médico-Social“, Strände, Stadtteile |

Bewusst vorsichtig:

- Nur Text **ohne Ziffer** wird je so eingeordnet. Eine Zeile, die der Parser
  zerlegt, hat immer eine Hausnummer, also kann die neue Prüfung **keine bisher
  zerlegte Adresse verlieren**.
- Nummer-Ersatz (`s/n`, `z/n`, `bb`) und ein Straßenwort in rund 20 Sprachen
  (auch deutsche/niederländische/nordische Wortenden wie „-strasse“, „-gracht“)
  heißen „Straße ohne Nummer“, nicht „keine Adresse“.
- Text mit nicht-lateinischer Schrift wird nicht eingeordnet (die Wortlisten
  können ihn nicht beurteilen).
- Links und Markup behalten ihre eigene Ablehnung.

Handgelesen: rund 300 zufällige `no_street`-Fälle in drei Runden; nach jeder
Runde wurden fehlende Straßenwörter ergänzt (Ronda, Mews, Sokak, Thanon …). In
der letzten Stichprobe (120) sind etwa 8 reine Straßennamen ohne Typwort und
ohne Nummer („Lange Geer“, „Presidente José Evaristo Uriburu“), der Rest ist
wirklich keine Adresse (Strände, Einrichtungen, Stadtteile, Campingplätze). Auch
die Straßennamen ohne Nummer sind als Adresse nicht nutzbar.

### Messung (anon-Schlüssel, `address-phase0-2026-12-20.json`)

| Tabelle | keine Adresse | place | category | placeholder | no_street |
|---|---|---|---|---|---|
| venues | 4.987 | 1.677 | 208 | 28 | 3.074 |
| events ohne Venue | 1.172 | 188 | 0 | 2 | 982 |
| organizations | 650 | 389 | 24 | 6 | 231 |
| hotels | 9 | 1 | 0 | 0 | 8 |

Events mit Venue: Bei **733** hat die Venue keine echte Adresse (category 571,
place 107, no_street 55). Die Zahl der abweichenden Paare fällt damit von 966
auf **341**. Für Entscheidung 3 heißt das: Übernahme der Venue-Adresse nur, wenn
`classifyNonAddress` für die Venue `null` liefert. Sonst ist die Event-Adresse
die bessere und ein Kandidat, um der Venue ihre Adresse zu geben (Review).

## 11. Schritt 2: Stichprobe US, DE, CH, CA (2026-12-20)

Trockenlauf des Parsers über alle Venues der vier Länder ohne `street` (Lesen mit
dem anon-Schlüssel, gesperrte Venues fehlen also). Nichts geschrieben.

Die erste Stichprobe (50–70 Zeilen pro Land, von Hand gelesen) fand sechs
systematische Fehler. Alle sind behoben und mit je einem Test aus der echten Zeile
abgesichert (Mutationstest: jede Korrektur wird von einem Test gefangen):

| Fehler | Beispiel | Jetzt |
|---|---|---|
| Richtung als Teil der Hausnummer | „2675 N Pearl St“ → Nr. „2675 N“ | Straße „N Pearl St“, Nr. „2675“ |
| Zeilenumbruch nicht als Trennung | „2015 San Pedro Ave⏎San Antonio, TX …“ → Straße „San Pedro Ave San Antonio“ | Straße „San Pedro Ave“ |
| „FL“ (Florida) als „floor“ gelesen | „…, Miami, FL 33137“ → Zusatz „FL 33137“ | als Bundesstaat + PLZ erkannt |
| Querstraßen-Notiz im Straßennamen | „138 W 25th St (btwn 6th & 7th Ave)“, „Sunset Blvd. at Laherty“ | Notiz im Zusatz |
| Postfach als Straße | „Postfach 21 04 06“ | abgelehnt |
| Kaputte Kodierung übernommen | „Schiffbr�cke 67“ | abgelehnt |

Außerdem abgelehnt: ein nacktes Straßenwort („100 Avenue“). Die Parser-Version
im Treiber ist jetzt `address-parse@2`.

Eine zweite, neue Stichprobe (165 Zeilen) war fehlerfrei. Was übernommen wird, wie
es im Text steht: Tippfehler („Flughafenstrass“), Großschreibung („VOGESENSTR.“),
und Zeilen mit falschem Land („Ailinger Str. 76“ unter CH). Der Originaltext
bleibt nach Entscheidung 1 gespeichert.

| Land | Venues ohne Straße | zerlegt | Quote |
|---|---|---|---|
| US | 12.536 | 6.577 | 52,5 % |
| DE | 3.303 | 1.751 | 53,0 % |
| CH | 1.337 | 977 | 73,1 % |
| CA | 1.039 | 677 | 65,2 % |

Stichprobe und Ablehnungsgründe: `scripts/data-quality/out/venue-address-parts-sample-2026-12-20.json`.

Schreiben (braucht den Supabase-Zugang, Treiber liest ihn aus dem macOS-Schlüsselbund
oder `SUPABASE_PAT`), ein Land nach dem anderen, jeweils erst den Bericht lesen:

```
npx tsx scripts/data-quality/backfill-venue-address-parts.mjs --country CH
npx tsx scripts/data-quality/backfill-venue-address-parts.mjs --country CH --apply
```

Jede Zeile wird nur geschrieben, wenn `street` noch leer ist und `address` noch
genau dem gelesenen Text entspricht; die Zerlegung wird in
`enrichment_status.address_parts` vermerkt.

## 12. Eine Quelle für die Reihenfolge pro Land (2026-12-20)

Die Darstellung (`src/lib/addressFormat.ts`) nimmt die Schreibweise pro Land aus
den OpenCage-Vorlagen (`@fragaria/address-formatter`, alle Länder). Der Parser
hatte dagegen eigene Listen (rund 60 Länder), und `mapbox-geocoding/photon.ts`
eine dritte (11 Länder). Jetzt gibt es nur noch eine Quelle:

- `streetNumberOrder(cc)` in `addressFormat.ts` fragt die Vorlage mit einer festen
  Probe-Adresse ab und schaut, wo die Nummer landet. Ergebnis `number_first`,
  `number_last` oder `null` (Vorlage hat keine verlässliche Straßenzeile, z. B.
  Thailand, Irak).
- Der Parser nutzt diese Funktion. Damit können Zerlegung und Darstellung nicht
  mehr verschiedener Meinung sein.
- Die Edge Function kann `src/` nicht importieren und bekommt eine erzeugte Kopie
  (`supabase/functions/_shared/street-number-order.ts`, erzeugt mit
  `scripts/generate-street-number-order.mjs`). Ein Test schlägt fehl, sobald die
  Kopie von den Vorlagen abweicht.

Abgleich mit den alten Listen: einzige echte Abweichung war Israel (alte Liste:
Nummer vorne, Vorlage: hinten, „HaYarkon St 115“). Die Daten bestätigen die
Vorlage (182 von 310 israelischen Adressen schreiben die Nummer hinten); Zeilen
in der anderen Reihenfolge werden abgelehnt, nicht falsch zerlegt.

Neu gilt die Reihenfolge für rund 80 weitere Länder. Ausnahme: Japan und
Südkorea nummerieren Blöcke und Grundstücke statt Häuser einer Straße
(„Shinjuku 2-chome 16-3“) und bleiben abgelehnt, was immer die Vorlage sagt.
Die Stichproben der neuen Länder fanden weitere Fehler, jetzt behoben:

| Fehler | Beispiel | Jetzt |
|---|---|---|
| Nummernzeichen im Straßennamen | „Kore Şehitleri Cad. No 29“, „Bulevardul 21 decembrie 1989 nr 8“ | Zeichen entfernt |
| zweite Nummer = Stockwerk | „Ogut Sokak No. 6 K. 3“ | abgelehnt |
| Zahl am Anfang bei „Nummer hinten“ | „67 Bulevardul 21 Decembrie 1989“ | abgelehnt |
| Stockwerk, Ecke, Klammer, Viertel im Straßennamen | „1/F“, „street corner 19“, „(Bahariye Cad.)“, „Hürriyet Mah.“ | abgelehnt |

Für US, DE, CH, CA ändert sich dadurch fast nichts (je null bis eine Zeile
weniger zerlegt). Die neuen Länder kommen erst dran, wenn sie nach Entscheidung 2
an der Reihe sind, jedes mit eigener Stichprobe von Hand vor dem Schreiben.

## 13. Abkürzungen in `street` ausschreiben (2026-12-21)

Ziel ist eine einheitliche Schreibweise auf der Seite: „Oranienburger Strasse“
statt „Oranienburger Str.“ oder „Oranienburger Straße“, „13th Street“ statt
„13th St“. Die Regeln stehen in `src/lib/streetAbbrev.ts` und schreiben nur
eindeutige Fälle aus:

| Länder | Regel | Beispiel |
|---|---|---|
| DE, AT, CH, LI | „Str.“ als eigenes Wort, mit Bindestrich, angehängt oder am Anfang (mit Punkt) | „Hauptstr.“ → „Hauptstrasse“, „Str. d. Einheit“ → „Strasse d. Einheit“ |
| DE, AT, CH, LI | ausgeschriebenes „Straße“ → „Strasse“, auch im Wortinneren | „Augsburger Straße“ → „Augsburger Strasse“, „Straßenbahnweg“ → „Strassenbahnweg“ |
| US, CA | nur das letzte Typwort, ggf. vor einer Himmelsrichtung (N, SW …) | „Richmond St W“ → „Richmond Street W“ |

**Entscheidung 2026-12-22:** eine Schreibweise auf der ganzen Seite, „Strasse“
ohne ß, auch in Deutschland und Österreich (wo amtlich „Straße“ gilt). Nur das
Straßenwort ändert sich; ein anderes ß im Namen bleibt („Große Freiheit“,
„Preißlerstraße“ → „Preißlerstrasse“).

Bewusst **nicht**: ein „St“ am Anfang oder in der Mitte (Saint: „St Laurent
Blvd“ → „St Laurent Boulevard“), Straßen ganz in Großbuchstaben, andere Länder.

Treiber: `scripts/data-quality/normalize-street-abbreviations.mjs`, Probelauf
als Standard, `--apply` schreibt in Batches à 300, geschützt auf den gelesenen
Wert, alter Wert in `enrichment_status.street_abbrev`. `--from-address` zeigt
vorab, was die Regeln nach dem Backfill (Abschnitt 11) täten.

### Vorschau (anon-Schlüssel, `street-abbrev-2026-12-21-preview-from-address.json`)

Von 10.162 zerlegbaren Straßen in den sechs Ländern würden 4.766 ausgeschrieben:
US 4.108 von 6.574, CA 368 von 677, DE 265 von 1.751, CH 16 von 978, AT 9 von
174, LI 0 von 8. Alle 4.766 Änderungen wurden gelesen und auf auffällige Muster
geprüft (Typwort am Anfang, „St“ vor dem Typwort, Zahl am Ende): kein Fehler
gefunden. „St Clair St“ → „St Clair Street“ und „E. St. Louis St.“ → „E. St.
Louis Street“ zeigen, dass das führende „St“ stehen bleibt.

### Vorschau mit „Strasse“ überall (`street-abbrev-2026-12-22-preview-from-address.json`)

DE/AT/CH/LI: von 2.913 zerlegbaren Straßen würden 1.205 geändert, DE 1.109,
AT 74, CH 22, LI 0. Davon 915 nur ß → ss (`de:ss`), 161 „Str.“ als Wort, 128
angehängt, 1 am Anfang.

**Reihenfolge:** erst nach dem Backfill (Abschnitt 11, Nächste Schritte 2), dann
pro Land mit eigenem Probelauf und `--apply`.

**Neue Schreibvorgänge (2026-12-22):** Der Trigger `trg_venues_zz_street_spelling`
(Migration `99991797979759`) wendet dieselben Regeln bei jedem Schreiben von
`venues.street` an, egal ob aus dem Import, dem Editor oder dem Backfill. Die
SQL-Fassung `normalize_street_spelling()` ist ein Zwilling von
`src/lib/streetAbbrev.ts`; `streetSpellingSqlParity.test.ts` lässt alle
Testfälle durch beide laufen und schlägt bei jedem Unterschied fehl. Bestehende
Zeilen ändert der Trigger erst, wenn sie neu geschrieben werden; den Bestand
bereinigt weiterhin das Skript.
