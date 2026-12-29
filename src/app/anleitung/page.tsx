import { Sky } from "@/components/Sky";
import { Address } from "./Address";
import styles from "./Guide.module.css";
import { BackLink } from "@/components/BackLink";
import { Sheet } from "@/components/Sheet";

export const metadata = { title: "Anleitung · Traumfänger" };

type Mode = {
  id: string;
  name: string;
  /** One line under the title: what the mode is for. */
  purpose: string;
  when: string;
  open: string;
  /** The address a Shortcut opens, if the mode has one of its own. */
  path?: string;
  steps: string[];
  notes: string[];
};

const MODES: Mode[] = [
  {
    id: "morgen",
    name: "Traum erzählen",
    purpose: "Der Morgenmodus. Aus dem, was du erzählst, wird ein Eintrag im Tagebuch.",
    when: "Gleich nach dem Aufwachen, noch im Bett. Träume verblassen in den ersten Minuten.",
    open: "Von 4 bis 18 Uhr hängt er groß in der Mitte der Startseite. Sonst ist er der unterste Punkt am Faden: Tippe ihn an oder wische dorthin.",
    path: "/morgen",
    steps: [
      "Tippe auf „Aufnahme starten“. Eine kurze Ansage erinnert dich, liegen zu bleiben. Ein Tipp überspringt sie.",
      "Nach dem Ton erzählst du, was dir einfällt, gern mit geschlossenen Augen. Der Traumfänger leuchtet im Takt deiner Stimme.",
      "Wenn du alles gesagt hast, bleib einfach still: Nach etwa 10 Sekunden Stille geht es von selbst weiter. Ein Tipp irgendwo auf den Bildschirm geht sofort weiter.",
      "Die App stellt ein bis drei Rückfragen und liest sie vor. Antworte; nach ein paar Sekunden Stille kommt die nächste. „Fertig“ unten beendet das Gespräch sofort.",
      "Danach erscheint der Eintrag: Titel, Zusammenfassung und Stichworte zu Personen, Orten, Gefühlen und Seltsamem. Kurz darauf kommt die Skizze dazu.",
    ],
    notes: [
      "Hast du nachts etwas geflüstert oder abends einen Vorsatz gefasst, steht beides auf dem ersten Bildschirm, und die Rückfragen gehen darauf ein.",
      "„Deutung anfragen“ schreibt eine Deutung zum Traum. Sie ist eine Spekulation und bleibt vom Eintrag getrennt.",
      "Wechselst du mitten in der Aufnahme die App, pausiert sie. Ein Tipp setzt sie fort.",
      "Kannst du gerade nicht sprechen, tippe auf „Lieber tippen“. Dann schreibst du den Traum auf und beantwortest die Rückfragen schriftlich oder überspringst sie. Bis der Eintrag gespeichert ist, bleibt dein Text auf dem Handy.",
      "Kein Traum da? Tippe auf der Startseite unter „Traum erzählen“ auf „Kein Traum erinnert“. So stimmt die Erinnerungsquote. Vertippt? „Rückgängig“ daneben nimmt es zurück.",
      "Hast du den Traum erzählt, steht auf der Startseite ein Haken am Morgen, und statt „Kein Traum erinnert“ führt ein Knopf zu deinem Eintrag.",
    ],
  },
  {
    id: "abend",
    name: "Abend",
    purpose: "Ein paar Minuten im Bett, die die Nacht vorbereiten.",
    when: "Abends, wenn du schon liegst. Ab 15 Uhr zählt der Abend zur kommenden Nacht.",
    open: "Ab 18 Uhr hängt er groß in der Mitte der Startseite. Sonst ist er der oberste Punkt am Faden: Tippe ihn an oder wische dorthin.",
    path: "/abend",
    steps: [
      "Tippe auf „Beginnen“.",
      "Danach kannst du die Augen schließen. Erste Frage: Was hat dich heute beschäftigt? Ein Satz genügt. Wenn du ein paar Sekunden nichts mehr sagst, geht es von selbst weiter.",
      "Zweite Frage: Wovon möchtest du heute Nacht träumen?",
      "Die App macht daraus deinen Vorsatz für die Nacht, zum Beispiel „Heute Nacht fliege ich über das Meer“, und nennt deine häufigsten Traumzeichen.",
      "Gleich darauf beginnt von selbst eine kurze geführte Übung zum Einschlafen. Zwischen den Sätzen lässt die App dir Zeit. Danach legst du das Handy weg.",
    ],
    notes: [
      "Planst du eine Nachtübung, nennt dir der Abendmodus vor dem Start die Weckzeit, etwa fünf Stunden später. Den Wecker stellst du selbst in der Uhr-App, das kann die App nicht.",
      "Tippen musst du nach dem Start nicht mehr. Ein Tipp geht aber jederzeit sofort weiter, und „Überspringen“ lässt eine Frage aus.",
      "Der Tagesrückblick hilft am Morgen: Die App schlägt vor, womit ein Traum zusammenhängen könnte.",
      "Deine Antworten liegen zuerst auf dem Gerät. Fehlt abends die Verbindung oder hörst du mittendrin auf, trägt die Startseite sie ein, sobald es wieder geht.",
    ],
  },
  {
    id: "fluestern",
    name: "Flüstern",
    purpose: "Ein paar Stichworte in der Nacht, ohne richtig wach zu werden.",
    when: "Wenn du nachts aus einem Traum aufwachst und gleich weiterschlafen willst.",
    open: "Von Mitternacht bis 4 Uhr hängt er groß in der Mitte der Startseite, sonst ist er ein Punkt am Faden. Von der Startseite aus beginnt die Aufnahme sofort.",
    path: "/fluestern?los=1",
    steps: [
      "Der Bildschirm ist schwarz, damit nichts blendet. Die Aufnahme läuft schon; ein schwacher Punkt folgt deiner Stimme.",
      "Flüstere ein paar Stichworte: „Boot, Sturm, alter Schulhof“.",
      "Tippe irgendwo. Es erscheint „Notiert. Schlaf weiter.“ Leg das Handy weg.",
    ],
    notes: [
      "Am Morgen zeigt der Morgenmodus die Notiz und fragt gezielt danach. Aus Notiz und Erzählung wird ein einziger Eintrag.",
      "Die App spricht hier nicht und gibt keinen Ton von sich.",
      "Schläfst du vor dem Tippen ein, endet die Aufnahme von selbst: nach einer halben Minute Stille, spätestens nach fünf Minuten.",
      "Nach der Notiz nimmt ein Tipp auf den Bildschirm noch eine auf. Zur Startseite kommst du über „Schließen“ ganz unten.",
      "Ohne Verbindung bleibt die Aufnahme auf dem Handy und wird später gesichert.",
    ],
  },
  {
    id: "nacht",
    name: "Nachtübung",
    purpose: "Wach werden, kurz erinnern, mit einer Übung wieder einschlafen. Das erhöht die Chance auf einen Klartraum.",
    when: "Nach etwa fünf Stunden Schlaf, wenn dein Wecker klingelt. Ein- bis zweimal pro Woche genügt.",
    open: "Über den Punkt „Nachtübung“ am Faden der Startseite, oder von selbst über einen Kurzbefehl, sobald du den Wecker stoppst.",
    path: "/nacht",
    steps: [
      "Tippe irgendwo, um zu beginnen. Der Bildschirm bleibt fast schwarz.",
      "Die App fragt, an welchen Traum du dich gerade erinnerst. Erzähl leise. Wenn du eine Weile nichts mehr sagst, geht es von selbst weiter; ein Tipp oder „Weiter zur Übung“ geht sofort weiter. Was du gesagt hast, bleibt in jedem Fall erhalten.",
      "Dann beginnt die Übung. Lass die Augen zu und hör nur zu. Die Stimme wird von Satz zu Satz leiser.",
      "Die Übung endet von selbst mit „Schlaf weiter“. Du musst nichts mehr tun.",
    ],
    notes: [
      "MILD: Du gehst den Traum noch einmal durch und nimmst dir vor, beim nächsten Mal zu merken, dass du träumst.",
      "SSILD: Du achtest reihum auf Sehen, Hören und Körpergefühl, ohne etwas zu erwarten.",
      "Welche der beiden Übungen kommt, legst du einmal in den Einstellungen fest. Nachts gibt es dazu nichts zu entscheiden.",
      "Was du erzählt hast, wird im Hintergrund zu einem Eintrag. Am Morgen fragt die App, ob du schnell wieder eingeschlafen bist: gleich nach dem Traumerzählen, oder auf der Startseite, sobald der Morgen erledigt ist.",
    ],
  },
  {
    id: "woche",
    name: "Wochenrückblick",
    purpose: "Ein kurzes Gespräch über die Träume der Woche.",
    when: "Sonntags, wann du magst. Es kommt keine Benachrichtigung.",
    open: "Sonntags hängt er auf der Startseite als letzter Punkt am Faden, unter dem Morgen. An anderen Tagen findest du ihn im Tagebuch.",
    path: "/woche",
    steps: [
      "Tippe auf „Rückblick beginnen“.",
      "Die App fasst deine Woche zusammen, nennt neue und wiederkehrende Traumzeichen und vergleicht Nächte mit und ohne Nachtübung. Ein Tipp überspringt das Vorlesen.",
      "Sie stellt dir eine Frage. Antworte in Ruhe: Wenn du nichts mehr sagst, geht es von selbst weiter. Ein Tipp geht sofort weiter, „Überspringen“ lässt die Frage aus.",
      "Zum Schluss schlägt sie ein Traumzeichen vor, auf das du in der nächsten Woche achten kannst.",
    ],
    notes: [
      "Klappt das Abschicken deiner Antwort einmal nicht, bleibt sie erhalten: „Erneut versuchen“ schickt sie noch einmal, ohne dass du etwas neu sagen musst.",
      "Frühere Rückblicke stehen auf derselben Seite darunter.",
    ],
  },
];

const TOPICS = [
  { id: "bedienung", name: "Bedienung" },
  ...MODES.map(({ id, name }) => ({ id, name })),
  { id: "tagebuch", name: "Tagebuch" },
  { id: "einstellungen", name: "Einstellungen" },
  { id: "kurzbefehle", name: "Kurzbefehle" },
  { id: "offline", name: "Ohne Verbindung" },
  { id: "daten", name: "Deine Daten" },
];

/**
 * The guide is opened from the settings and from the first screen of each
 * mode. Closing leads back to whichever it was; from the start screen it
 * simply closes.
 */
const OPENED_FROM: Record<string, string> = {
  "/": "",
  ...Object.fromEntries(MODES.flatMap((mode) => (mode.path ? [[mode.path.split("?")[0], mode.name]] : []))),
};

function List({ items }: { items: string[] }) {
  return (
    <ul className={styles.notes}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export default function Page() {
  return (
    <>
      <Sky />
      <Sheet parent="/einstellungen" parentName="Einstellungen" from={OPENED_FROM}>
        <h1>Anleitung</h1>

        <section className="card stack">
          <h2>Kurz gesagt</h2>
          <p>
            Traumfänger ist dein privates Traumtagebuch. Du schreibst nichts, du sprichst: Die App
            hört zu, fragt nach und macht daraus einen Eintrag.
          </p>
          <ol className={styles.day}>
            <li>
              <span className="amber">Abends</span> fasst du einen Vorsatz für die Nacht.
            </li>
            <li>
              <span className="amber">Nachts</span> flüsterst du Stichworte oder machst die
              Nachtübung. Beides ist freiwillig.
            </li>
            <li>
              <span className="amber">Morgens</span> erzählst du den Traum.
            </li>
            <li>
              <span className="amber">Sonntags</span> schaust du auf die Woche zurück.
            </li>
          </ol>
          <p className="dim small">
            Die Startseite zeigt die Nacht als Faden, oben der Abend, unten der Morgen. Groß in der
            Mitte hängt, was zur Uhrzeit passt. Wische am Faden entlang oder tippe einen Punkt an,
            um etwas anderes zu öffnen. Was in dieser Nacht schon erledigt ist, trägt am Faden einen
            Haken.
          </p>
        </section>

        <nav className="chips" aria-label="Themen">
          {TOPICS.map((topic) => (
            <a key={topic.id} href={`#${topic.id}`} className={`chip ${styles.jump}`}>
              {topic.name}
            </a>
          ))}
        </nav>

        <section id="bedienung" className={`card stack ${styles.topic}`}>
          <h2>So bedienst du die App</h2>
          <List
            items={[
              "Tippen heißt „fertig“. Solange die App zuhört, kannst du irgendwo auf den Bildschirm tippen, auch mit geschlossenen Augen.",
              "Am Morgen, am Abend, in der Nachtübung und im Wochenrückblick musst du nicht tippen: Die App merkt, wenn du nichts mehr sagst, und macht von selbst weiter. Beim Traumerzählen am Morgen wartet sie dafür am längsten, und nach nur ein paar Worten wartet sie länger als nach einer ganzen Erzählung.",
              "Am Morgen sagt dir ein einzelner leiser Ton, dass die App nicht mehr zuhört. Vorher prüft sie, ob in der Aufnahme wirklich Worte sind: Ein Geräusch allein beendet nichts.",
              "Nur im Flüstermodus tippst du weiterhin, wenn du fertig bist.",
              "Bleibt die Stimme einmal stumm, tippe einmal auf den Bildschirm. Das iPhone hält den Ton manchmal an, etwa nach einem Anruf, und ein Tipp weckt ihn wieder.",
              "Spricht die App gerade, überspringt ein Tipp das Vorlesen.",
              "Tagebuch, Einstellungen, Anleitung und die ersten Bildschirme der Modi liegen als Blatt über der Startseite. Zieh ein Blatt von ganz oben nach unten, und es schließt sich. Bist du weiter unten in einer Liste, blättert dasselbe Ziehen nur zurück nach oben.",
              "Unten in der Mitte schwebt immer derselbe Knopf: „Schließen“ führt zur Startseite. Steht dort ein Name mit Pfeil, etwa „Tagebuch“, führt er eine Ebene zurück.",
              "Diese Anleitung öffnest du ganz oben in den Einstellungen. Auf dem ersten Bildschirm jedes Modus steht außerdem „Wie geht das?“: Das schlägt gleich das passende Kapitel auf, und der Knopf unten führt dich wieder zurück in den Modus.",
              "Schließen heißt zurückgehen: Was du geschlossen hast, liegt nicht mehr hinter dir. Ein Wischen vom linken Bildschirmrand holt es also nicht wieder hervor.",
              "Bis sechs Uhr früh bleibt die App so dunkel wie in der Nacht, auch wenn du dann schon deinen Traum erzählst.",
              "Auch ein groß gezeigtes Traumbild schließt sich, wenn du es nach unten ziehst.",
              "Bleibt die App lange im Hintergrund, etwa über Nacht, öffnet sie sich wieder mit der Startseite, passend zur Uhrzeit.",
              "Hast du etwas gespeichert oder gelöscht, steht das kurz in einer Zeile über dem Knopf unten und verschwindet von selbst.",
              "Lässt sich eine Seite einmal nicht laden, steht dort „Erneut versuchen“. Ein Tipp darauf lädt sie neu.",
              "Oben rechts steht in jedem laufenden Modus „Beenden“. Damit hörst du mittendrin auf. Was du bis dahin erzählt hast, geht nicht verloren: Es wird beim nächsten Öffnen der Startseite zum Eintrag.",
              "Leuchtet der Traumfänger im Takt deiner Stimme, hört die App zu.",
              "Der Bildschirm bleibt an, solange ein Modus läuft. Die Lautstärke stellst du am Gerät ein; abends und nachts spricht die App von sich aus leiser.",
              "Das iPhone fragt, ob die App das Mikrofon nutzen darf. Ohne diese Erlaubnis geht es nicht.",
            ]}
          />
        </section>

        {MODES.map((mode) => (
          <section key={mode.id} id={mode.id} className={`card stack ${styles.topic}`}>
            <div>
              <h2>{mode.name}</h2>
              <p className="dim">{mode.purpose}</p>
            </div>
            <dl className={styles.facts}>
              <dt>Wann</dt>
              <dd>{mode.when}</dd>
              <dt>Öffnen</dt>
              <dd>{mode.open}</dd>
            </dl>
            <h3 className={styles.sub}>Ablauf</h3>
            <ol className={styles.steps}>
              {mode.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <h3 className={styles.sub}>Gut zu wissen</h3>
            <List items={mode.notes} />
            {mode.path && (
              <BackLink to={mode.path.split("?")[0]} className="btn btn-tonal btn-wide">
                {mode.name} öffnen
              </BackLink>
            )}
          </section>
        ))}

        <section id="tagebuch" className={`card stack ${styles.topic}`}>
          <h2>Tagebuch und Einträge</h2>
          <List
            items={[
              "Im Tagebuch steht jeder Traum als eine Zeile, der neueste oben, nach Monaten geordnet. Ein Tipp auf eine Zeile öffnet den Eintrag: mit Skizze, Deutung und dem, was du wörtlich erzählt hast. Dort kannst du auch ein neues Bild zeichnen lassen. Weil das neue Bild das alte ersetzt, fragt die App vorher einmal nach.",
              "Im Eintrag blätterst du durch Wischen zur Seite: nach links zum älteren Eintrag, nach rechts zum neueren. Der Knopf unten führt trotzdem geradewegs zurück ins Tagebuch.",
              "„Eintrag korrigieren“ ganz unten im Eintrag ändert Titel, Zusammenfassung, Stichworte, „luzid“ und das, was du erzählt hast. Hat die Spracherkennung etwas falsch verstanden, streich es dort. Danach kann die App den Eintrag aus dem korrigierten Text neu schreiben; Deutung und Bild bleiben.",
              "Mit „Suchen“ findest du einen Traum über ein Wort aus Titel, Text oder Stichworten.",
              "Die Zeile „Diese Woche“ klappt die Zahlen auf: wie viele Träume du pro Woche festgehalten hast und in wie vielen Nächten du dich erinnert hast. Darunter stehen deine Traumzeichen: Personen, Orte und Seltsames, die in den letzten 30 Tagen mehrfach vorkamen. Je öfter, desto heller der Stern. Tippst du eines an, zeigt die Liste nur die Träume dazu.",
              "Kommst du aus einem Eintrag zurück, steht die Liste dort, wo du sie verlassen hast.",
              "Steht bei einem Eintrag „Noch nicht ausformuliert“, konnte die App ihn beim Speichern nicht schreiben. Ein Tipp holt das nach, verloren ist nichts.",
              "Ein Tipp auf ein Traumbild im Eintrag oder unter „Traumbilder“ zeigt es groß. In der Großansicht blätterst du durch Wischen oder mit den Pfeilen zum nächsten Bild.",
              "„Traumbilder“ (oben im Tagebuch) zeigt alle Bilder auf einen Blick.",
              "Das Logbuch (oben im Tagebuch) zeigt Nacht für Nacht alles, was die App festgehalten hat: Träume, Nachtübung, Nachtnotizen, Abend und Wochenrückblicke. Das Neueste steht oben, auch innerhalb einer Nacht: erst der Traum vom Morgen, darunter, was davor war. Jeden Punkt kannst du dort einzeln löschen.",
              "Der Verlauf (oben im Tagebuch) zeigt Monat für Monat, wie viele Träume du festgehalten hast, wie viele davon luzid waren, in wie vielen Nächten du dich erinnert hast und wie klar die Erinnerung im Schnitt war. Darunter vergleicht er deine Nächte: mit und ohne Nachtübung, mit und ohne Vorsatz am Abend. Ein Traum, den du nachts vor der Übung erzählst, zählt bei der Nachtübung mit. Erst ab fünf Nächten nennt er einen Anteil; darunter sind es zu wenige für einen Vergleich.",
              "Löschen ist endgültig und gilt auch für das Google Sheet. Bei einem Traum verschwindet das Bild mit. Einen Eintrag kannst du auch ganz unten in seiner Ansicht löschen.",
            ]}
          />
          <a href="/traeume" className="btn btn-tonal btn-wide">
            Tagebuch öffnen
          </a>
        </section>

        <section id="einstellungen" className={`card stack ${styles.topic}`}>
          <h2>Einstellungen und Admin-Bereich</h2>
          <List
            items={[
              "Stimme: Wähle eine Stimme und hör sie dir vorher an.",
              "Sprachausgabe: an oder aus, getrennt für Morgen, Abend und Nacht, jeweils mit eigenem Tempo. Ist sie aus, zeigt die App die Texte nur an.",
              "Morgenansage, Standardübung für die Nacht und Traumbilder lassen sich ebenfalls ein- und ausschalten.",
              "Realitätschecks: Dreimal am Tag, zwischen 9 und 21 Uhr und zu zufälligen Zeiten, fragt eine kurze Mitteilung, ob du gerade träumst. Schau dann wirklich nach, etwa auf deine Hände. Das geht nur in der App vom Home-Bildschirm und gilt für das Gerät, auf dem du es einschaltest. „Probe schicken“ zeigt, ob es ankommt.",
              "Die festen Audiotexte, also Ansagen und Übungen, erzeugt die App von selbst für deine Stimme und merkt sie sich auf dem Handy. Im Admin-Bereich kannst du sie vorab erzeugen und anhören.",
              "Dort findest du auch den Verbrauch des Monats und den Export aller Daten als Datei.",
            ]}
          />
          <BackLink to="/einstellungen" className="btn btn-tonal btn-wide">
            Einstellungen öffnen
          </BackLink>
        </section>

        <section id="kurzbefehle" className={`card stack ${styles.topic}`}>
          <h2>Kurzbefehle: die App von selbst öffnen</h2>
          <p className="dim">
            Die App kann sich nicht selbst starten. Das übernimmt die Kurzbefehle-App des iPhones
            mit der Aktion „URL öffnen“. Tippe eine Adresse an, um sie zu kopieren.
          </p>
          <dl className={styles.shortcuts}>
            <dt>Aktionstaste am Morgen</dt>
            <dd>
              <Address path="/morgen" />
            </dd>
            <dt>Aktionstaste in der Nacht: Die Aufnahme beginnt sofort</dt>
            <dd>
              <Address path="/fluestern?los=1" />
            </dd>
            <dt>Automation „Wenn Wecker gestoppt wird“, für den Wecker der Nachtübung</dt>
            <dd>
              <Address path="/nacht" />
            </dd>
            <dt>Abends, zum Beispiel als Automation zur Schlafenszeit</dt>
            <dd>
              <Address path="/abend" />
            </dd>
          </dl>
          <p className="dim small">
            Es kann sein, dass ein Kurzbefehl die Adresse in Safari öffnet statt in der App auf dem
            Home-Bildschirm. Dann meldest du dich dort einmal eigens an. Der{" "}
            <a href="/test">Gerätetest</a> zeigt, wie es bei dir ist.
          </p>
        </section>

        <section id="offline" className={`card stack ${styles.topic}`}>
          <h2>Ohne Verbindung</h2>
          <List
            items={[
              "Die App öffnet auch ohne Netz, und du kannst aufnehmen.",
              "Die Aufnahme bleibt auf dem Handy. Die Startseite zeigt dann „1 Aufnahme wartet“.",
              "Sobald du die App mit Verbindung wieder öffnest, wird sie gesichert und zum Eintrag. Rückfragen gibt es in diesem Fall keine.",
              "Tagebuch, Traumbilder, Logbuch, Verlauf, Einstellungen und Wochenrückblick brauchen eine Verbindung.",
            ]}
          />
        </section>

        <section id="daten" className={`card stack ${styles.topic}`}>
          <h2>Wo deine Daten liegen</h2>
          <List
            items={[
              "Die App ist nur für dich. Du meldest dich über login.040labs.de an, mit demselben Passkey wie bei deinen anderen 040labs-Apps, also mit Face ID.",
              "Die Anmeldung hält 30 Tage und verlängert sich, solange du die App benutzt. Läuft sie mitten in einer Aufnahme ab, bleibt die Aufnahme auf dem Handy, bis du wieder angemeldet bist.",
              "Abmelden in den Einstellungen gilt in diesem Browser für alle 040labs-Apps. Leg am besten auf einem zweiten Gerät einen weiteren Passkey an, das geht ebenfalls auf login.040labs.de.",
              "Geht ein Gerät verloren, lässt es sich nicht in der App aussperren, sondern nur in der Pforte, dem Dienst hinter login.040labs.de. Danach kann es noch bis zu einer Stunde Zugang haben.",
              "Einträge, Nächte, Wochenrückblicke und Einstellungen stehen in deinem Google Sheet. Du kannst dort jederzeit lesen und ändern.",
              "Traumbilder und erzeugte Audiotexte liegen in einem privaten Speicher der App und sind nur angemeldet abrufbar.",
              "Zum Verarbeiten gehen die Aufnahmen an die Spracherkennung von Google, der erzählte Text an Claude und die Sätze, die vorgelesen werden, an ElevenLabs. Für das Bild erhält Google nur eine kurze Beschreibung der Szene ohne Namen.",
              "Aufnahmen werden vom Handy gelöscht, sobald der Eintrag gespeichert ist.",
            ]}
          />
        </section>
      </Sheet>
    </>
  );
}
