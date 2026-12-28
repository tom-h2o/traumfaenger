# Verlauf: Erinnerung, Klarheit und luzide Träume über Monate

Freigegeben von Tommy am 28.12.2026 („So bauen“).

## Wozu

Die App dient dem Erinnern und dem Klarträumen. Bisher zeigt sie nur die letzten
acht Wochen und 30 Tage, und nur der Wochenrückblick vergleicht Nächte mit und
ohne Nachtübung. Der Verlauf soll zeigen, ob das Üben über Monate etwas bringt.

Stand der Daten am 28.12.: 8 Träume, keiner luzid, bei keiner Nacht ist eine
Nachtübung eingetragen. Eine Seite nur für luzide Träume bliebe vorerst leer.
Deshalb zeigt der Verlauf auch die Vorstufen: Erinnerung und Klarheit.

## Was man sieht

Im Tagebuch steht neben „Traumbilder“ und „Logbuch“ ein dritter Weg „Verlauf“.
Er öffnet die Seite `/verlauf` als Blatt über dem Tagebuch; Schließen führt
zurück ins Tagebuch.

**Monat für Monat**, der neueste oben. Je Monat:

```
Dezember 2026
8 Träume · 0 luzid
Erinnert in 6 von 8 Nächten
Klarheit im Schnitt 2,7 von 5
```

**Was hilft dir?** Zwei Vergleiche über alle Nächte:

```
Nachtübung
Ohne Übung    8 Nächte · 6 erinnert · 0 luzid
MILD          noch keine Nacht
SSILD         noch keine Nacht

Vorsatz am Abend
Mit Vorsatz   4 Nächte · 2 erinnert · 0 luzid
Ohne Vorsatz  4 Nächte · 4 erinnert · 0 luzid
```

## Regeln

- **Träume** sind erzählte oder getippte Träume. Eine Nachtnotiz allein zählt
  nicht (wie in den Zahlen des Tagebuchs).
- **Luzid** ist ein Traum, bei dem „luzid“ auf ja steht. Die App setzt das beim
  Schreiben des Eintrags, „Eintrag korrigieren“ ändert es von Hand.
- **Nächte** sind Nächte, von denen die App weiß, ob ein Traum erinnert wurde
  (ja oder nein). Dieselbe Regel wie bei „In x von y Nächten“ im Tagebuch, damit
  beide Zahlen zueinander passen. Ein Monat ohne solche Nächte zeigt die Zeile
  nicht.
- **Klarheit** ist der Schnitt über die Träume des Monats, die eine Klarheit
  haben, mit einer Nachkommastelle. Ohne solche Träume entfällt die Zeile.
- **Eine Nacht ist luzid**, wenn zu ihrem Datum mindestens ein luzider Traum
  gehört.
- **Ohne Übung** heißt: nichts eingetragen oder „keine“.
- **Ehrliche Zahlen:** Jede Zeile zeigt Zählungen. Erst ab 5 Nächten steht ein
  Anteil dabei („6 von 8 erinnert, 75 %“). Hat eine Zeile weniger, steht unter
  dem Vergleich: „Unter 5 Nächten sind es zu wenige für einen Vergleich.“
- Ein Monat erscheint, sobald er einen Traum oder eine bekannte Nacht hat.
- Ohne jeden Traum und jede Nacht steht dort: „Noch nichts zu zeigen“.

## Was es nicht ist

- Keine KI, keine neuen gespeicherten Daten, keine Änderung am Google Sheet. Die
  Seite rechnet aus `/api/dreams` und `/api/nights`.
- Keine Diagramme in der ersten Fassung: bei so wenigen Nächten sagen Zahlen
  mehr als Balken.
- Kein Urteil („MILD hilft dir mehr“): Die Seite zeigt Zahlen, deuten tut Tommy.

## Wege, es zu bauen

1. **Im Browser rechnen (gewählt).** Die Seite lädt Träume und Nächte wie
   Tagebuch und Logbuch und rechnet in `src/lib/stats.ts`. Kein neuer
   Server-Code, die Rechnung ist mit einfachen Tests prüfbar.
2. Eigene Schnittstelle `/api/verlauf`. Mehr Code und ein weiterer Weg zum
   Sheet, ohne Vorteil bei dieser Datenmenge.
3. In die aufklappbaren Zahlen des Tagebuchs einbauen. Dort ist schon viel, und
   Monate brauchen Platz.

## Dem Bauenden überlassen

Die Anordnung im Einzelnen, die Stile (an Tagebuch und Logbuch angelehnt), die
Wortwahl kleiner Hinweise. Die Seite gehört in die Liste der Seiten, die ohne
Verbindung öffnen, und in die Anleitung (Kapitel Tagebuch, Kapitel Ohne
Verbindung).

## Entscheidungen von Claude, nicht von Tommy

- Die Zeile „Ohne Vorsatz“ als Gegenstück zu „Mit Vorsatz“; in der Skizze für
  Tommy stand nur „Mit Vorsatz“.
- Der Vergleich läuft über alle Nächte, nicht je Monat.
