# Traumfänger

Privates Traumtagebuch als Web-App für den Homescreen. Morgens erzählst du den Traum per Stimme, Claude stellt ein bis drei Rückfragen und schreibt daraus einen Eintrag mit Stichworten ins Google Sheet.

## Stand

Stufe 1 ist gebaut:

- Anmeldung mit Passkey (Face ID), Wiederherstellungscode, Sitzung über 90 Tage
- Morgenmodus: Aufnahme, Spracherkennung, Rückfragen, fertiger Eintrag
- Die Rückfragen werden vorgelesen, sobald `ELEVENLABS_API_KEY` gesetzt ist; ohne Schlüssel erscheinen sie als Text mit einem Ton
- Beim Zuhören leuchtet der Traumfänger im Takt der Stimme
- „Kein Traum erinnert“ mit einem Tipp
- Übersicht: Träume pro Woche, wiederkehrende Traumzeichen, Liste der Einträge
- Offline: Die App öffnet ohne Verbindung, Aufnahmen warten auf dem Handy und werden beim nächsten Öffnen gesichert
- Gerätetest unter `/test`

Noch offen: Abendmodus, Flüstermodus, Stimmenauswahl und Admin-Bereich (Stufe 2), Nachtübung, Traumbilder, Wochenrückblick und Export (Stufe 3).

## Einrichtung auf Vercel

1. Projekt in Vercel mit diesem Repository verbinden.
2. Einen **privaten** Blob-Store anlegen und mit dem Projekt verbinden. Dort liegen Passkey und Wiederherstellungscode.
3. In Google Cloud ein Dienstkonto anlegen, die Sheets API aktivieren und das Sheet für die E-Mail-Adresse des Dienstkontos zum Bearbeiten freigeben.
4. Die Umgebungsvariablen aus [`.env.example`](.env.example) in Vercel eintragen.
5. App öffnen, Einrichtungscode eingeben, Passkey anlegen und den angezeigten Wiederherstellungscode sicher ablegen. Danach ist die Registrierung geschlossen.

Die App legt die Blätter „Träume“, „Nächte“ und „Verbrauch“ selbst an. Spalten findet sie über ihre Überschrift, du kannst sie im Sheet also umsortieren oder eigene ergänzen.

## Lokal entwickeln

```bash
npm install
```

```bash
TRAUM_MOCK_AI=1 SETUP_CODE=test npm run dev
```

Ohne Google- und Blob-Zugang speichert die Entwicklungsversion in `.data/`. Mit `TRAUM_MOCK_AI=1` antwortet sie mit festen Beispieltexten, sodass der ganze Ablauf ohne Schlüssel durchspielbar ist.

Nach Änderungen am Logo erzeugt `npm run icons` Symbole und iOS-Startbilder neu.

## Aufbau

| Ort | Inhalt |
| --- | --- |
| `src/app` | Seiten und API-Routen |
| `src/lib/server` | Anmeldung, Sheets, KI-Aufrufe, Speicher |
| `src/lib/client` | Aufnahme, Warteschlange auf dem Gerät, API-Aufrufe |
| `src/components` | Nachthimmel, Logo, Traumkarte |
| `scripts` | Symbole und Service Worker erzeugen |

Alle Seiten sind statische Hüllen ohne Daten. Der Service Worker hält sie vor, damit die App offline startet. Daten kommen ausschließlich über `/api`, und jede Route dort prüft Sitzung und Herkunft der Anfrage.
