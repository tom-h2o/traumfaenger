# Anmeldung über die Pforte

Stand: 29.12.2026. Status: **zum Bauen freigegeben („Skill laden und bauen“).** Live geht es erst nach „Freigeben“.
Beim Bau an den Skill `login-pforte` angepasst, Weg C (App öffnet ohne Netz).

Teil 1 beschreibt, was sich für dich ändert. Teil 2 ist für den Bau.
Stellen mit **(Vorschlag)** habe ich entschieden, nicht du.

# Teil 1: Was sich ändert

## Worum es geht

Der Traumfänger hat heute einen eigenen Login mit eigenem Passkey. Künftig meldest du dich über die Pforte
(`login.040labs.de`) an, mit demselben Konto und Passkey wie bei deinen anderen 040labs-Apps.

**Das muss danach weiter gehen:**

- Die App öffnet ohne Netz, und du kannst aufnehmen.
- Kein Traum geht verloren, auch wenn die Anmeldung mittendrin abläuft.
- Niemand außer dir sieht das Tagebuch.
- Du kannst zum alten Login zurück, falls es auf dem iPhone nicht klappt.

**Nicht dabei:**

- Getrennte Tagebücher für mehrere Personen.
- Änderungen an der Pforte oder am Paket `pforte-auth`.
- Der Mailversand der Pforte.

## Vorher und nachher

| | Heute | Mit der Pforte |
| --- | --- | --- |
| Anmelden | Face ID in der App | Knopf „Anmelden“, Face ID in der Pforte, zurück zur selben Seite |
| Angemeldet bleiben | 90 Tage, verlängert sich beim Benutzen | 30 Tage, verlängert sich beim Benutzen |
| Abmelden | nur diese App | alle 040labs-Apps in diesem Browser |
| Weiterer Passkey | im Admin-Bereich anlegen | in der Pforte anlegen |
| Passkey verloren | Wiederherstellungscode | Mail-Link der Pforte, **läuft noch nicht** |
| Gerät verloren | im Admin-Bereich aussperren, wirkt nach 30 Sekunden | **nur per Skript** mit Zugriff auf die Pforte-Datenbank, wirkt nach höchstens einer Stunde |

Apps auf dem Home-Bildschirm haben auf dem iPhone einen eigenen Speicher. Du meldest dich dort also einmal eigens an,
auch wenn du in Safari schon angemeldet bist.

## Was du siehst

**Anmeldeseite**

```
         (Logo)
       Traumfänger

  [       Anmelden       ]

  Du meldest dich über
  login.040labs.de an.
```

**Angemeldet, aber nicht freigeschaltet**

```
       Kein Zugang

  Dein Konto ist für den
  Traumfänger nicht freigeschaltet.

  [    Erneut prüfen     ]
        Abmelden
```

„Abmelden“ steht dort, damit du das Konto wechseln kannst.

**Ohne Netz oder wenn die Pforte nicht antwortet:** „Gerade nicht erreichbar“ mit den Knöpfen „Traum erzählen“ und
„Erneut prüfen“.

Weitere Änderungen:

- Im Admin-Bereich verschwindet der Abschnitt „Passkeys“ samt Wiederherstellungscode.
- Anleitung und README beschreiben den neuen Weg.
- Schlägt das Abmelden fehl, sagt die App das und bleibt offen.

## Wer hineinkommt

Die App hat nur ein Tagebuch. Wer Zugang hat, sieht alles und kann alles löschen. Deshalb kommt nur hinein, wer in der
Pforte für den Traumfänger die Rolle `admin` hat **(Vorschlag)**. Schaltest du versehentlich jemanden mit der normalen
Rolle `user` frei, sieht die Person „Kein Zugang“.

## Was du tun musst

Den Traumfänger einmal in der Datenbank der Pforte eintragen, bevor die neue Version live geht. Das geht im Browser im
SQL-Editor von Neon:

```sql
insert into apps (slug, name, url)
values ('traumfaenger', 'Traumfänger', 'https://traumfaenger.040labs.de')
on conflict (slug) do update set name = excluded.name, url = excluded.url;

insert into app_access (user_id, app_slug, role)
select id, 'traumfaenger', 'admin' from users where is_admin
on conflict (user_id, app_slug) do update set role = excluded.role;

-- Kontrolle: Hier muss deine eigene Adresse stehen, und nur sie
select u.email, a.role from app_access a join users u on u.id = a.user_id where a.app_slug = 'traumfaenger';
```

Das trägt die App ein und schaltet jedes Konto frei, das die Pforte verwalten darf. Nach meinem Stand ist das nur deins,
gesehen habe ich die Datenbank nicht. Ich teste den Text vorher an einer lokalen Pforte und sage dir, wann und wo du ihn
einfügst. An den Einstellungen in Vercel musst du nichts ändern, die Adresse der App stimmt schon.

## Deine Entscheidung: erst der Mailversand?

Heute kommst du mit dem Wiederherstellungscode immer wieder hinein und kannst ein verlorenes Gerät selbst aussperren.
Die Pforte kann beides noch nicht ohne Skript. Die Seite, auf der man dort Passkeys entfernt und andere Geräte abmeldet,
ist geplant, aber nicht gebaut.

- **a) Bauen, aber erst live gehen, wenn der Mailversand läuft (meine Empfehlung).** Dann kommst du ohne Passkey wieder
  hinein. Ein verlorenes Gerät sperrst du weiter nur per Skript aus.
- **b) Gleich live gehen.** Schneller, aber ohne Passkey brauchst du das Skript. Ein zweiter Passkey auf einem anderen
  Gerät mildert das.

Dem Bau steht die Entscheidung nicht im Weg, sie muss erst vor „Freigeben“ fallen.

## Risiken

- **Erstes Öffnen nach der Umstellung:** Einmal kann noch die alte Fassung aus dem Zwischenspeicher erscheinen und
  „Keine Verbindung“ melden. App schließen und neu öffnen genügt. Wartende Aufnahmen bleiben erhalten. Öffne die App
  deshalb gleich nach der Umstellung einmal über ihr Symbol und melde dich an. Startest du stattdessen als Erstes eine
  Aufnahme, kann die alte Fassung mittendrin wegspringen.
- **Wochenrückblick:** Deine gesprochene Antwort liegt nur im Speicher der offenen Seite, schon heute. Endet genau dann
  deine Anmeldung, springt die App künftig nicht mehr weg, sondern sagt es dir. Retten kann sie die Antwort nicht. Das ist
  sehr unwahrscheinlich, weil die Anmeldung zu Beginn des Rückblicks geprüft wird.
- **Eintrag korrigieren:** Endet deine Anmeldung genau dann, bleiben deine Änderungen stehen, und die App rät, sie vor dem
  neuen Anmelden zu kopieren.
- **iPhone:** Laut deiner Geräteprobe klappen Anmelden, Rücksprung und Angemeldetbleiben in der installierten Testseite.
  Offen sind dort noch die Erneuerung nach über einer Stunde und der nächste Tag. Beides prüfst du nach der Umstellung.
- **Andere 040labs-Apps:** Der Browser schickt den Zugang an alle Adressen unter `.040labs.de`. Eine Seite dort könnte ihn
  auf ihrem Server abgreifen und bis zu einer Stunde lang verwenden. Betreibe dort deshalb nur eigene Seiten.
- **Pforte gestört:** Ist dein Zugang gerade abgelaufen (jede Stunde), brauchst du sie zum Weitermachen. Aufnahmen
  bleiben so lange auf dem Gerät.
- **Einstellungen:** Liegt die Seite über eine Stunde offen und du änderst etwas und verlässt sie sofort, kann diese
  letzte Änderung verloren gehen.

## Ablauf bis live

1. Ich baue alles auf dem Arbeitszweig und teste es hier mit einer lokalen Pforte und Beispieldaten.
2. Du trägst die App in der Pforte ein. An der laufenden App ändert das nichts.
3. Der Mailversand der Pforte läuft, oder du entscheidest dich für Weg b.
4. Du sagst „Freigeben“, ich bringe es live.
5. Du meldest dich auf dem iPhone in der installierten App an und prüfst: einen Traum aufnehmen, nach über einer Stunde
   weitermachen, am nächsten Tag öffnen.
6. Läuft es eine Woche gut, frage ich dich, ob ich die alten Passkey-Daten löschen soll.

**Weg zurück:** Bis Schritt 6 bleiben die alten Passkey-Daten und die Einstellungen `SESSION_SECRET` und `SETUP_CODE`
liegen. Die vorige Version lässt sich also wiederherstellen, und dein alter Passkey funktioniert dann wieder.

# Teil 2: Für den Bau

## Wege, die zur Wahl standen

- **A) Paket nutzen, aber ohne seine Startprüfung (gewählt).** Server: `authenticate` und `createMeHandler`. Browser:
  der Baustein `pforte-offline.ts` aus dem Skill `login-pforte` und `signOut` aus dem Paket. Die Offline-Nutzung bleibt, das Paket muss nicht geändert werden.
- **B) `PforteProvider` um die App.** Der vorgesehene Weg, aber er zeigt ohne Netz nur „Gerade nicht erreichbar“. Damit
  ginge nachts und morgens ohne Verbindung nichts mehr.
- **C) Das Paket zuerst für Next.js erweitern.** Sauberer, sobald eine zweite Next.js-App kommt. Für eine App ein eigenes
  Projekt zu viel.

## Paket

- `pforte-auth` hat noch keinen Git-Tag, obwohl seine Anleitung `v0.1.0` nennt. Wie die Testseite wird es auf den Commit
  `29e1cb12371f72dd349e387a78d981a33e9014e1` festgelegt.
- Neue `.npmrc` mit `allow-git=root`. Installation und `npm ci` sind mit Node 22 und npm 10 ausprobiert.
- `@simplewebauthn/browser` und `@simplewebauthn/server` entfallen.

## Server

**Neues Modul `src/lib/server/pforte.ts`** mit dem Kürzel `traumfaenger`:

- Es ruft `authenticate` mit einer neu gebauten `GET`-Anfrage auf: geprüfte Adresse aus `requestOrigin` plus `cookie`.
  So hängt nichts davon ab, wie Next.js `request.url` bildet. Den `Origin` prüft weiterhin `api()`.
- Zugang hat nur die Rolle `admin`.
- **Schutz des echten Tagebuchs:** Ist `PFORTE_TEST_USER` oder `PFORTE_URL` gesetzt und zugleich ein Google Sheet oder Blob-Speicher
  verbunden, antwortet die App mit einem `ConfigError`. Vorschauen haben beides, dort bleibt die Variable ungesetzt.
  Man kann sich in Vorschauen also nicht anmelden.

**`api()` in `src/lib/server/api.ts`** ersetzt `hasSession`:

| Ergebnis der Prüfung | Antwort |
| --- | --- |
| Rolle `admin` | weiter |
| `no_token` | 401 `no_token` |
| `no_access` oder Rolle `user` | 403 `no_access` |
| `unreachable` | 503 `unreachable` |
| `misconfigured` | 500 `misconfigured` |

Der Browser erkennt an diesen Codes, was zu tun ist. Bei `no_access` erneuert er ebenfalls einmal, eine frische
Freischaltung wirkt also sofort. 503 heißt in der App sonst „keine Stimme eingerichtet“; der Baustein unterscheidet das am
Code, bevor die Sprachausgabe es sieht.

**Neue Route `/api/me`** über `createMeHandler`, ebenfalls mit neu gebauter Anfrage. Der Pfad ist vom Paket vorgegeben.
Die Antwort geht unverändert durch, auch die Rolle.

**Entfällt:** `src/app/api/auth/*`, `passkeys.ts`, `auth-state.ts`, `session.ts`. Die Datei `auth/state.json` im
Blob-Speicher bleibt unberührt. `/api/reality-check` ruft Vercel selbst auf, daran ändert sich nichts.

## Browser

**`src/lib/client/pforte.ts`** ist der Baustein aus dem Skill und der einzige Ort, an dem der Zugang erneuert wird:
`accessStatus`, `ownFetch`, `openLogin`, `signOut`, `keepFresh`. Zwei Abweichungen von der Vorlage: Eine zu kleine Rolle löst
ebenfalls eine Erneuerung aus, und `ownFetch` wartet auf die Pforte nicht länger, als die Anfrage selbst dauern darf. Sonst
hielte eine hängende Pforte das Gespräch am Morgen auf.

**`src/lib/client/api.ts`:** `send` nutzt `ownFetch`, ebenso die direkten Aufrufe in `audio.ts`, `settings.ts` und der Export.

| Grund | Folge |
| --- | --- |
| `signed-out`, `no-access` | `ApiError` 401. Die Seite führt zu `/anmelden`, das den Unterschied zeigt |
| `unreachable` | `ApiError` 0, die App verhält sich wie ohne Netz |

- **Nie wegspringen, solange etwas nicht gesichert ist.** Der Morgen springt nur, wenn noch nicht erzählt wird. Endet die
  Anmeldung währenddessen, zeigt er „Deine Aufnahme ist sicher“ mit dem Knopf „Anmelden“. Der Abend läuft weiter wie ohne
  Netz. Wochenrückblick und Korrektur bleiben mit eigenem Hinweis stehen.
- `goToSignIn()` bleibt, führt nach `/anmelden?weiter=…` und vergisst wie heute die gemerkten Seiten.
- **`KeepSignedIn`** im Layout ruft `keepFresh()` auf: beim Zurückkehren und alle 5 Minuten. Das deckt ab, was sich nicht
  selbst erneuern kann: Bilder und Anfragen beim Verlassen der Seite.

**Startseite, Anmeldeseite und Gerätetest** fragen `accessStatus({ role: "admin" })`. Rolle `user` zählt als kein Zugang,
sonst liefen Anmeldeseite und App im Kreis.

**Anmeldeseite:** „Anmelden“ öffnet `<Pforte>/?return=<volle Adresse der Zielseite>`, nur auf Tippen, nie von selbst. Damit
ist eine Endlosschleife ausgeschlossen. „Erneut prüfen“ fragt noch einmal nach dem Zugang. Die Prüfung von `weiter` bleibt:
nur Ziele in dieser App.

**Bilder:** Die Komponente `PrivateImage` an den vier Stellen (Tagebuch, Traumbilder, einzelner Traum, Großansicht) erneuert
nach einem Ladefehler einmal den Zugang und lädt das Bild genau einmal neu.

**Abmelden:** zuerst `signOut()`, danach die gemerkten Seiten vergessen. Schlägt es fehl, bleibt alles, wie es war.

**Service Worker:** unverändert. Weil er Seiten zuerst aus dem Zwischenspeicher zeigt, ruft die alte Fassung nach der
Umstellung einmal `/api/auth/status` auf und bekommt 404. Das nehmen wir hin (siehe Risiken). `/anmelden` bleibt offline verfügbar, `/api/` fasst er nicht an.

## Entwicklung

- Ohne Pforte: `TRAUM_MOCK_AI=1 PFORTE_TEST_USER='{"id":"dev-1","name":"Test","role":"admin"}' npm run dev`
- Mit Ersatz-Pforte: `tests/mock-pforte.mjs` und `PFORTE_URL=http://localhost:3998`.
- Mit lokaler echter Pforte: `PFORTE_URL=http://localhost:5173`, die App dort mit ihrer `http://localhost`-Adresse eingetragen.
- `SETUP_CODE` und `SESSION_SECRET` verschwinden aus `.env.example` und README, in Vercel bleiben sie bis zum Aufräumen.

## Prüfen

**Automatisch (Vitest):**

- `api()` mit echt signierten Token gegen eine kleine lokale Schlüsseladresse: gültig, abgelaufen, falsch signiert,
  andere App, Rolle `user`, Schlüssel nicht erreichbar, fremder `Origin`.
- Testnutzer mit verbundenem Sheet oder Blob wird abgelehnt.
- `send`: Erneuerung mit Wiederholung samt Audio-Inhalt, Sitzung zu Ende, kein Zugang, Pforte nicht erreichbar oder hängend.
- Warteschlange: Bei beendeter Sitzung und bei gestörter Pforte bleiben alle Aufnahmen erhalten.

**Im Browser, mit echter lokaler Pforte und virtuellem Passkey:**

- anmelden und zur gewünschten Seite zurückkommen, abmelden
- Zugang abgelaufen: eine Seite öffnen, einen Traum sichern, Bilder ansehen
- Sitzung beendet, während eine Aufnahme wartet: anmelden, danach wird sie hochgeladen
- nicht freigeschaltet, dann freigeschaltet
- Pforte aus
- Anmeldung endet, während die Morgenaufnahme läuft: die App bleibt stehen, die Aufnahme bleibt erhalten
- der SQL-Text aus Teil 1

Der Service Worker läuft nur im fertigen Build, und der lehnt Beispieldaten ab. Das Öffnen und Aufnehmen ohne Netz prüfe
ich deshalb getrennt mit einem lokalen Build und `APP_ORIGIN=http://localhost:<Port>`, alles andere mit `next dev`.

Dazu Lint, Typprüfung, Build, CI und eine unabhängige Durchsicht mit Blick auf Sicherheit.

**Nach der Freigabe:** `/` und `/anmelden` antworten mit 200, `/api/me` und `/api/dreams` ohne Anmeldung mit 401.

## Dem Bau überlassen

Namen, Aufteilung der Tests, genaue Texte in Anleitung und README.
