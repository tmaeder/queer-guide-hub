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
