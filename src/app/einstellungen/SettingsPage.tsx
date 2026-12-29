"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import { loadSpeech, play, unlockAudio, type Playback } from "@/lib/client/audio";
import { forget } from "@/lib/client/kept";
import { signOut } from "@/lib/client/pforte";
import { cachedSettings, fetchSettings, storeSettings, storeSettingsOnLeaving } from "@/lib/client/settings";
import {
  MODE_NAMES,
  MODES,
  SPEED_MAX,
  SPEED_MIN,
  VOLUME,
  type Exercise,
  type Mode,
  type Settings,
} from "@/lib/settings";
import styles from "./Settings.module.css";
import { Sheet } from "@/components/Sheet";
import { RealityChecks } from "@/components/RealityChecks";

type VoiceOption = { id: string; name: string; gender: string; description: string; german: boolean };

type Voices = { name: "loading" | "none" | "failed" } | { name: "ready"; voices: VoiceOption[] };

/** How many voices are offered before "Alle Stimmen zeigen". */
const FEW = 4;
const SAMPLE = "Guten Morgen. Erzähl mir, was du geträumt hast.";
const EXERCISES: { id: Exercise; hint: string }[] = [
  { id: "MILD", hint: "Den Traum noch einmal durchgehen und sich vornehmen, das Träumen zu bemerken." },
  { id: "SSILD", hint: "Reihum auf Sehen, Hören und Körper achten, bis der Schlaf kommt." },
];

const tempo = (value: number) => (value === 1 ? "normal" : `${Math.round(value * 100)} %`);

export function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [voices, setVoices] = useState<Voices>({ name: "loading" });
  const [all, setAll] = useState(false);
  /** The voice that was chosen when the page opened: it leads the list, and the list stays as it is. */
  const [lead, setLead] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "failed">("");
  const [leaving, setLeaving] = useState<"" | "busy" | "failed">("");
  const [previewing, setPreviewing] = useState<string | null>(null);
  const playback = useRef<Playback | null>(null);
  /** Only the newest change is written; a slider sends many in a row. */
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A change that is not written yet. */
  const unsaved = useRef<Settings | null>(null);

  useEffect(() => {
    fetchSettings()
      .then((loaded) => {
        setSettings(loaded);
        setLead(loaded.voiceId);
      })
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        const kept = cachedSettings();
        setSettings(kept);
        setLead(kept.voiceId);
        setStatus("failed");
      });
    getJson<{ voices: VoiceOption[] }>("/api/voices")
      .then(({ voices }) => setVoices({ name: "ready", voices }))
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return;
        setVoices({ name: error instanceof ApiError && error.status === 503 ? "none" : "failed" });
      });
    // Leaving within the short wait must not lose the last change.
    const saveNow = () => {
      if (pending.current) clearTimeout(pending.current);
      if (unsaved.current) storeSettingsOnLeaving(unsaved.current);
      unsaved.current = null;
    };
    window.addEventListener("pagehide", saveNow);
    return () => {
      playback.current?.stop();
      window.removeEventListener("pagehide", saveNow);
      saveNow();
    };
  }, []);

  function change(next: Settings) {
    setSettings(next);
    setStatus("saving");
    if (pending.current) clearTimeout(pending.current);
    unsaved.current = next;
    pending.current = setTimeout(() => {
      unsaved.current = null;
      storeSettings(next)
        .then(() => setStatus("saved"))
        .catch((error) => {
          if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
          setStatus("failed");
        });
    }, 600);
  }

  async function preview(key: string, voice: string, mode: Mode, speed: number) {
    // First thing in the tap: iOS allows sound only then.
    unlockAudio("speaker");
    playback.current?.stop();
    if (previewing === key) return setPreviewing(null);
    setPreviewing(key);
    const audio = await loadSpeech(SAMPLE, { mode, voice: voice || undefined, speed });
    if (!audio) return setPreviewing(null);
    playback.current = play(audio, VOLUME[mode]);
    await playback.current.done;
    setPreviewing((current) => (current === key ? null : current));
  }

  /** Ends the session in the Pforte, which then opens by itself. Only after that is anything forgotten here. */
  async function leave() {
    setLeaving("busy");
    try {
      await signOut();
      forget();
    } catch {
      setLeaving("failed");
    }
  }

  if (!settings) {
    return (
      <Sheet>
        <h1>Einstellungen</h1>
        <p className="dim loading" role="status">Lädt …</p>
      </Sheet>
    );
  }

  const list = voices.name === "ready" ? voices.voices : [];
  // Sorting by the current choice would move the rows under the finger with every tap.
  const chosenFirst = [...list].sort((a, b) => Number(b.id === lead) - Number(a.id === lead));
  const few = chosenFirst.slice(0, FEW);
  // A voice chosen further down stays in view when the list is short again.
  const chosenBelow = chosenFirst.slice(FEW).filter((voice) => voice.id === settings.voiceId);
  const shown = all ? chosenFirst : [...few, ...chosenBelow];
  const speaks = voices.name === "ready";

  return (
    <Sheet>
      <h1>Einstellungen</h1>

      <a href="/anleitung" className={styles.guide}>
        <span>
          Anleitung
          <span className="dim small">Wie die App funktioniert, Schritt für Schritt</span>
        </span>
        <svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true">
          <path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>

      <p key={status} className={`toast ${status === "failed" ? "error" : ""}`} data-leaves={status === "saved" ? "" : undefined} role="status">
        {status === "saving" && "Speichert …"}
        {status === "saved" && "Gespeichert."}
        {status === "failed" && "Das Speichern hat nicht geklappt. Prüfe die Verbindung."}
      </p>

      <section className="card stack">
        <h2>Stimme</h2>
        {voices.name === "loading" && <p className="dim" role="status">Stimmen werden geladen …</p>}
        {voices.name === "none" && (
          <p className="dim">
            Es ist noch keine Sprachausgabe eingerichtet. Hinterlege den ElevenLabs-Schlüssel in
            Vercel, dann erscheinen hier die Stimmen. Bis dahin zeigt die App alle Texte nur an.
          </p>
        )}
        {voices.name === "failed" && (
          <p className="error">Die Stimmen konnten nicht geladen werden.</p>
        )}
        {speaks && list.length === 0 && (
          <p className="dim">In deinem ElevenLabs-Konto ist keine Stimme verfügbar.</p>
        )}
        {shown.map((voice) => {
          const chosen = voice.id === settings.voiceId;
          return (
            <div key={voice.id} className={styles.voice} data-chosen={chosen}>
              <button
                className={styles.pick}
                aria-pressed={chosen}
                onClick={() => change({ ...settings, voiceId: voice.id, voiceName: voice.name })}
              >
                <span className={styles.name}>{voice.name}</span>
                <span className="dim small">
                  {[voice.gender, voice.description, voice.german ? "" : "Deutsch nicht bestätigt"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              <button
                className="btn btn-quiet"
                onClick={() => preview(`stimme:${voice.id}`, voice.id, "morgen", settings.speed.morgen)}
                aria-label={`${voice.name} anhören`}
              >
                {previewing === `stimme:${voice.id}` ? "Stopp" : "Anhören"}
              </button>
            </div>
          );
        })}
        {!all && list.length > FEW && (
          <button className="btn btn-tonal" onClick={() => setAll(true)}>
            Alle {list.length} Stimmen zeigen
          </button>
        )}
        {speaks && settings.voiceId && (
          <p className="dim small">
            Nach einem Wechsel der Stimme oder des Tempos erzeugt die App die festen Audiotexte neu,
            sobald sie sie braucht. Im{" "}
            <a href="/admin" className="amber">
              Admin-Bereich
            </a>{" "}
            geht das auch vorab.
          </p>
        )}
      </section>

      <section className="card stack">
        <h2>Sprachausgabe</h2>
        {MODES.map((mode) => (
          <div key={mode} className="stack" style={{ gap: "0.35rem" }}>
            <div className="row spread">
              <span id={`sprache-${mode}`}>{MODE_NAMES[mode]}</span>
              <button
                className="switch"
                role="switch"
                aria-checked={settings.speech[mode]}
                aria-labelledby={`sprache-${mode}`}
                onClick={() =>
                  change({ ...settings, speech: { ...settings.speech, [mode]: !settings.speech[mode] } })
                }
              />
            </div>
            {settings.speech[mode] && (
              <div className={styles.tempo}>
                <label className="dim small" htmlFor={`tempo-${mode}`}>
                  Tempo: {tempo(settings.speed[mode])}
                </label>
                <input
                  id={`tempo-${mode}`}
                  type="range"
                  min={SPEED_MIN}
                  max={SPEED_MAX}
                  step={0.05}
                  value={settings.speed[mode]}
                  onChange={(event) =>
                    change({
                      ...settings,
                      speed: { ...settings.speed, [mode]: Number(event.target.value) },
                    })
                  }
                />
                {speaks && (
                  <button
                    className="btn btn-quiet"
                    onClick={() => preview(`tempo:${mode}`, settings.voiceId, mode, settings.speed[mode])}
                  >
                    {previewing === `tempo:${mode}` ? "Stopp" : "Anhören"}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        <div className="row spread">
          <span id="morgenansage">
            Morgenansage
            <br />
            <span className="dim small">Die kurze Einleitung, bevor die Aufnahme beginnt</span>
          </span>
          <button
            className="switch"
            role="switch"
            aria-checked={settings.briefing}
            aria-labelledby="morgenansage"
            onClick={() => change({ ...settings, briefing: !settings.briefing })}
          />
        </div>
        <p className="dim small">
          Abend und Nacht sind bewusst leiser. Die Lautstärke selbst stellst du am Gerät ein.
        </p>
      </section>

      <section className="card stack">
        <h2>Nachtübung</h2>
        <p className="dim small">Welche Übung die Nachtübung mit dir macht. Nachts musst du dann nichts entscheiden.</p>
        <div className="segments" role="group" aria-label="Standardübung">
          {EXERCISES.map(({ id }) => (
            <button
              key={id}
              aria-pressed={settings.exercise === id}
              onClick={() => change({ ...settings, exercise: id })}
            >
              {id}
            </button>
          ))}
        </div>
        <p className="dim small">{EXERCISES.find(({ id }) => id === settings.exercise)?.hint}</p>
      </section>

      <section className="card stack">
        <h2 id="traumbilder">Traumbilder</h2>
        <div className="row spread">
          <span id="traumbilder-was" className="dim small">
            Zu jedem Traum wird ein Bild gezeichnet
          </span>
          <button
            className="switch"
            role="switch"
            aria-checked={settings.images}
            aria-labelledby="traumbilder"
            aria-describedby="traumbilder-was"
            onClick={() => change({ ...settings, images: !settings.images })}
          />
        </div>
      </section>

      <RealityChecks />

      <nav className="stack" aria-label="Weiteres">
        <a href="/admin" className="btn btn-tonal btn-wide">
          Admin-Bereich
        </a>
        <a href="/test" className="btn btn-tonal btn-wide">
          Gerätetest
        </a>
        <button className="btn btn-quiet btn-wide" onClick={leave} disabled={leaving === "busy"}>
          Abmelden
        </button>
        <p className="dim small">Das meldet dich in diesem Browser von allen 040labs-Apps ab.</p>
        {leaving === "failed" && (
          <p className="error" role="alert">
            Das Abmelden hat nicht geklappt, du bist noch angemeldet. Dafür braucht die App eine Verbindung.
          </p>
        )}
      </nav>
    </Sheet>
  );
}
