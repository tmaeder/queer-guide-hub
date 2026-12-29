# Review-Inbox

In der Review-Inbox landen Fälle, die eine Maschine nicht allein entscheiden soll: doppelte Einträge, Vorschläge für Texte und Tags, neue Einträge, Meldungen von Mitgliedern. Du findest sie unter **Workspace → Review queue** (`/admin`). Diese Seite erklärt, wie du sie abarbeitest.

## Das Wichtigste

- **Eine Entscheidung ändert echte Daten.** Oft sehen Besucher*innen das Ergebnis sofort. Über den Knöpfen steht, was passiert.
- **Im Zweifel überspringen.** **Skip** ändert nichts, der Fall bleibt offen.
- **Lies die Belege, nicht nur die Empfehlung.** „Research suggests“ ist ein Vorschlag der automatischen Recherche und kann falsch sein.
- **Nicht alles lässt sich rückgängig machen.** Entscheidungen für eine ganze Seite kannst du hier nicht zurücknehmen.

## Einen Fall bearbeiten

1. Öffne die Inbox. Voreingestellt sind die Fälle, die einen Menschen brauchen („Needs review“).
2. Wähle links einen Fall. Rechts steht oben die Frage, die du beantworten sollst, zum Beispiel „Same place or separate businesses?“.
3. Prüfe die Belege und öffne die Quellen. Ist etwas am Eintrag falsch, korrigiere es zuerst über **Edit**.
4. Lies den Satz über den Knöpfen. Er sagt, was deine Entscheidung auslöst.
5. Entscheide. Die Knöpfe heißen je nach Fall anders, etwa „Publish personality“ oder „Accept exception“. Danach öffnet sich der nächste Fall.

Mit **Review 10** arbeitest du bis zu zehn Fälle am Stück ab, einen nach dem anderen. Am Ende siehst du, was gespeichert und was übersprungen wurde. Mit **Review next** machst du mit den nächsten Fällen weiter, mit **Review skipped** holst du die übersprungenen zurück.

## Was du siehst

Welche Fälle erscheinen, hängt von deiner Rolle ab. Manche sind Admins vorbehalten.

| Status im Filter | Bedeutung |
| --- | --- |
| Needs review | braucht jetzt einen Menschen |
| Cases ready | ist für eine Entscheidung vorbereitet |
| Cases in research | wird noch automatisch recherchiert |
| Blocked cases | kommt erst weiter, wenn etwas repariert ist oder neue Belege da sind |

Über **Filters** grenzt du nach Inhalt, Problem und Art der Prüfung ein und sortierst nach Priorität oder Alter. Steht „overdue“ an einem Fall, wartet er länger als vorgesehen.

## Fälle mit besonderer Vorsicht

Bei diesen Fällen kann ein Fehler Menschen schaden. Entscheide sie immer einzeln und nur mit klaren Belegen.

- **Personen zusammenführen.** Zwei Menschen können gleich heißen. Eine falsche Zusammenführung kann jemanden outen. Der gleiche Name allein reicht nie.
- **Personen veröffentlichen.** Das Profil wird öffentlich. Beschreibung und Bezug zur Community brauchen eine Quelle, die genau das sagt. Öffne die Quellen und lies nach.
- **Barrierefreiheit.** Eine falsche Angabe lässt Menschen vor einer Tür stehen, durch die sie nicht kommen. Ein freundlich klingender Text ist kein Beleg.
- **Sicherheitshinweise und Länder.** Ein falsches Land kann Orte sichtbar machen, die geschützt sein müssen.
- **Tags, die auf eine geschützte Gruppe hinweisen.** Nur Admins sehen sie, und sie lassen sich hier derzeit nur ablehnen, nicht annehmen.

## Wenn weder Ja noch Nein stimmt

Für manche Fälle gibt es eine dritte Antwort. Sie steht als aufklappbare Zeile beim Fall. Nur Admins können sie speichern.

| Antwort | Wann sie passt |
| --- | --- |
| Kein fester Ort | der Ort wechselt, es sind mehrere, oder er ist noch nicht bekannt |
| Datum nicht bestätigt | die Veranstalter*innen haben den Termin noch nicht bestätigt |
| Keine Stadt | der Eintrag ist eine Region, ein Wald oder ein anderes Gebiet |
| Keine Bildrechte | wir haben keine Erlaubnis für das Foto |

Die Frage kommt wieder, wenn sich die Grundlage ändert, zum Beispiel das Datum oder die Quelle.

## Mehrere Fälle auf einmal

Stellen alle Fälle einer Listenseite dieselbe Frage, erscheint darüber **Page actions**. Dort kannst du die ganze Seite annehmen oder ablehnen.

- Es betrifft nur die Fälle auf dieser Seite, höchstens 50. Vor dem Speichern siehst du die vollständige Liste.
- Heikle Fälle sind ausgenommen, weil sie jemanden outen oder gefährden könnten.
- **Apply suggestions** übernimmt für jeden Fall die Empfehlung der Recherche und startet ohne weitere Rückfrage. Sieh dir die Fälle vorher an.

## Rückgängig machen

Nach einer Entscheidung erscheint oben **Undo**, wenn sie sich zurücknehmen lässt. Es gilt nur für deine letzte einzelne Entscheidung. Wurde der Eintrag inzwischen geändert, kann das Zurücknehmen abgelehnt werden.

Fehlt der Knopf, korrigiere den Eintrag direkt unter **Content**.

## Wenn etwas nicht stimmt

**„This case is already decided“**
Jemand anderes oder eine Automatik war schneller. Du musst nichts tun.

**„This case is no longer pending“**
Der Fall ist erledigt, oder deine Rolle darf ihn nicht sehen.

**„List sync is paused“ oder „List sync is late“**
Die Liste ist nicht aktuell: Erledigte Fälle können noch dastehen, neue fehlen. Prüfe die Automation unter `/admin/automation`. Pausieren und fortsetzen können sie nur Admins.

**„Automatic approval on hold“**
Die Maschine entscheidet diesen Fall nicht selbst. Der Grund steht daneben.

**Ein Knopf ist grau**
Es fehlt noch etwas, zum Beispiel ein ausgewählter Eintrag. Der Hinweis steht direkt über den Knöpfen.

## Was die Maschine selbst erledigt

Über das Menü mit den drei Punkten öffnest du **Automation**. Dort steht, was in den letzten 24 Stunden automatisch entschieden wurde und wie viele Fälle je Kategorie offen sind. Schau regelmäßig hinein. Wirken Entscheidungen dort falsch, melde es, bevor weitere dazukommen.

Im selben Menü findest du **Quality** mit den Prüfungen einzelner Einträge und **Link events to venues**, um viele Events auf einmal einem Ort zuzuordnen.

## Tastenkürzel

| Taste | Wirkung |
| --- | --- |
| J / K | nächster / vorheriger Fall |
| A / R | annehmen / ablehnen |
| E | Eintrag bearbeiten |
| S | überspringen |
| U | letzte Entscheidung zurücknehmen |
| ? | alle Kürzel anzeigen |

A und R wirken sofort wie ein Klick auf den Knopf. Lies vorher, was er auslöst.
