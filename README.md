# Traumfänger

Privates Traumtagebuch als Web-App für den Homescreen. Morgens erzählst du den Traum per Stimme, Claude stellt ein bis drei Rückfragen und schreibt daraus einen Eintrag mit Stichworten ins Google Sheet.

## Stand

Alle Teile der App sind gebaut:

- **Anmeldung** mit Passkey (Face ID), Wiederherstellungscode, Sitzung über 90 Tage
- **Morgenmodus:** Morgenansage, Aufnahme, Spracherkennung, ein bis drei vorgelesene Rückfragen, fertiger Eintrag mit Stichworten, Skizze und Deutung auf Wunsch. Eine Nachtnotiz und der Vorsatz vom Abend werden aufgegriffen.
- **Abendmodus:** Tagesrückblick, Wunsch für die Nacht, Vorsatz, Traumzeichen, Weckzeit für die Nachtübung, geführte Übung zum Einschlafen
- **Nachtübung:** geflüsterter Traum, danach MILD oder SSILD auf fast schwarzem Bildschirm
- **Flüstermodus:** Stichworte nachts festhalten, ohne dass der Bildschirm blendet
- **Traumbilder:** eine Skizze pro Traum im immer gleichen Stil, privat gespeichert
- **Wochenrückblick:** sonntags als Karte auf der Startseite, gespeichert im Blatt „Wochen“
- **Übersicht:** Träume pro Woche, Erinnerungsquote, wiederkehrende Traumzeichen, Liste der Einträge
- **Einstellungen:** Stimme mit Probehören, Sprachausgabe und Tempo je Modus, Standardübung, Traumbilder
- **Admin-Bereich:** feste Audiotexte für die gewählte Stimme erzeugen, Verbrauch, Passkeys, Export
- **Offline:** Die App öffnet ohne Verbindung, Aufnahmen warten auf dem Handy und werden beim nächsten Öffnen gesichert
- **Anleitung** unter `/anleitung`: erklärt alle Modi, die Bedienung und die Kurzbefehle
- **Gerätetest** unter `/test`

Die Sprachausgabe braucht `ELEVENLABS_API_KEY`. Ohne Schlüssel zeigt die App alle Texte nur an. Die festen Texte (Ansagen und Übungen) entstehen erst im Admin-Bereich, nachdem in den Einstellungen eine Stimme gewählt wurde.

## Einrichtung auf Vercel

1. Projekt in Vercel mit diesem Repository verbinden.
2. Einen **privaten** Blob-Store anlegen und mit dem Projekt verbinden. Dort liegen Passkey, Wiederherstellungscode, die erzeugten Audiotexte und die Traumbilder.
3. In Google Cloud ein Dienstkonto anlegen, die Sheets API aktivieren und das Sheet für die E-Mail-Adresse des Dienstkontos zum Bearbeiten freigeben.
4. Die Umgebungsvariablen aus [`.env.example`](.env.example) in Vercel eintragen.
5. App öffnen, Einrichtungscode eingeben, Passkey anlegen und den angezeigten Wiederherstellungscode sicher ablegen. Danach ist die Registrierung geschlossen.

Die App legt die Blätter „Träume“, „Nächte“, „Traumzeichen“, „Wochen“, „Einstellungen“ und „Verbrauch“ selbst an. Spalten findet sie über ihre Überschrift, du kannst sie im Sheet also umsortieren oder eigene ergänzen. Das Blatt „Traumzeichen“ schreibt die App nach jedem Eintrag neu; eigene Änderungen dort gehen verloren.

## Kurzbefehle auf dem iPhone

Die App kann sich nicht selbst öffnen. Das übernehmen Kurzbefehle mit der Aktion „URL öffnen“:

| Anlass | Adresse |
| --- | --- |
| Aktionstaste am Morgen | `/morgen` |
| Aktionstaste in der Nacht | `/fluestern?los=1` (die Aufnahme beginnt sofort) |
| Automation „Wenn Wecker gestoppt wird“ für den Wecker der Nachtübung | `/nacht` |

Den Wecker für die Nachtübung stellst du selbst in der Uhr-App. Der Abendmodus nennt dir die passende Zeit.

## Lokal entwickeln

```bash
npm install
```

```bash
TRAUM_MOCK_AI=1 SETUP_CODE=test npm run dev
```

Ohne Google- und Blob-Zugang speichert die Entwicklungsversion in `.data/`. Mit `TRAUM_MOCK_AI=1` antwortet sie mit festen Beispieltexten, sodass der ganze Ablauf ohne Schlüssel durchspielbar ist.

Tests laufen mit:

```bash
npm test
```

## Auslieferung

Vercel liefert nur den Branch `main` aus. Gearbeitet wird auf einem anderen Branch; jeder Push dort wird von der GitHub-Prüfung „Prüfen“ (Lint, Typen, Tests, Build) geprüft. Erst wenn sie grün ist und die Änderung freigegeben wurde, kommt sie auf `main` und damit in die App.

Nach Änderungen am Logo erzeugt `npm run icons` Symbole und iOS-Startbilder neu. `npm run reference` erzeugt das Referenzbild neu, das den Stil der Traumbilder vorgibt.

## Aufbau

| Ort | Inhalt |
| --- | --- |
| `src/app` | Seiten und API-Routen |
| `src/lib/server` | Anmeldung, Sheets, KI-Aufrufe, Sprachausgabe, Bilder, Speicher |
| `src/lib/client` | Aufnahme, Wiedergabe, Warteschlange auf dem Gerät, API-Aufrufe |
| `src/lib/clips.ts` | Die festen Texte der Ansagen und Übungen |
| `src/components` | Nachthimmel, Logo, Traumkarte, Traumbild |
| `scripts` | Symbole, Referenzbild und Service Worker erzeugen |

Alle Seiten sind statische Hüllen ohne Daten. Der Service Worker hält sie vor, damit die App offline startet. Daten kommen ausschließlich über `/api`, und jede Route dort prüft Sitzung und Herkunft der Anfrage.
