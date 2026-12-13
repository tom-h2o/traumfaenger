"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { loadClip, play, unlockAudio, type Playback } from "@/lib/client/audio";
import { registerPasskey } from "@/lib/client/auth";
import type { Clip } from "@/lib/clips";
import { formatDate } from "@/lib/dream";
import { MODE_NAMES, MODES, VOLUME } from "@/lib/settings";
import styles from "./Admin.module.css";

type ClipStatus = "fehlt" | "erzeugt" | "veraltet";
type ClipInfo = Clip & { status: ClipStatus; version: string | null };
type ClipOverview = { voiceChosen: boolean; voiceName: string; clips: ClipInfo[] };
type UsageLine = { service: string; model: string; calls: number; input: number; output: number };
type Usage = {
  month: string;
  lines: UsageLine[];
  quota: { used: number; limit: number; resetsAt: string | null } | null;
};
type Passkey = { id: string; createdAt: string; current: boolean };

/** What one character costs with the fast speech model; the larger models cost twice as much. */
const CREDITS_PER_CHARACTER = 0.5;

const TONES: Record<ClipStatus, string | undefined> = { erzeugt: "good", veraltet: "warn", fehlt: undefined };
const number = (value: number) => value.toLocaleString("de-DE");
const message = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

function Clips() {
  const [overview, setOverview] = useState<ClipOverview | null>(null);
  const [error, setError] = useState("");
  /** The text being generated right now, and how far a whole run has come. */
  const [working, setWorking] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const playback = useRef<Playback | null>(null);
  const cancelled = useRef(false);

  const load = useCallback(
    () =>
      getJson<ClipOverview>("/api/clips")
        .then(setOverview)
        .catch((caught) => {
          if (caught instanceof ApiError && caught.unauthenticated) return goToSignIn();
          setError(message(caught, "Die Audiotexte konnten nicht geladen werden."));
        }),
    [],
  );

  useEffect(() => {
    void load();
    return () => {
      cancelled.current = true;
      playback.current?.stop();
    };
  }, [load]);

  async function generate(ids: string[]) {
    setError("");
    cancelled.current = false;
    if (ids.length > 1) setProgress({ done: 0, of: ids.length });
    try {
      for (const [index, id] of ids.entries()) {
        if (cancelled.current) break;
        setWorking(id);
        await postJson("/api/clips", { id });
        if (ids.length > 1) setProgress({ done: index + 1, of: ids.length });
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.unauthenticated) return goToSignIn();
      setError(message(caught, "Das Erzeugen hat nicht geklappt."));
    }
    setWorking(null);
    setProgress(null);
    await load();
  }

  async function listen(clip: ClipInfo) {
    // First thing in the tap: iOS allows sound only then.
    unlockAudio("speaker");
    playback.current?.stop();
    if (playing === clip.id || !clip.version) return setPlaying(null);
    setPlaying(clip.id);
    const audio = await loadClip(clip.id, clip.version);
    if (!audio) return setPlaying(null);
    playback.current = play(audio, VOLUME[clip.mode]);
    await playback.current.done;
    setPlaying((current) => (current === clip.id ? null : current));
  }

  if (!overview) {
    return (
      <section className="glass card stack">
        <h2>Feste Audiotexte</h2>
        {error ? <p className="error" role="alert">{error}</p> : <p className="dim loading" role="status">Lädt …</p>}
      </section>
    );
  }

  const open = overview.clips.filter((clip) => clip.status !== "erzeugt");
  const characters = open.reduce((sum, clip) => sum + clip.text.length, 0);
  const busy = working !== null;

  return (
    <section className="glass card stack">
      <h2>Feste Audiotexte</h2>
      <p className="dim small">
        Ansagen und Übungen, die immer gleich klingen. Sie werden einmal für deine Stimme erzeugt
        und danach nur noch abgespielt. Was fehlt, erzeugt die App von selbst, sobald sie es
        braucht; hier kannst du es vorab tun.
      </p>

      {!overview.voiceChosen ? (
        <p>
          Wähle zuerst in den{" "}
          <a href="/einstellungen" className="amber">
            Einstellungen
          </a>{" "}
          eine Stimme.
        </p>
      ) : (
        <>
          <p>
            Stimme: <span className="amber">{overview.voiceName || "gewählt"}</span>
            <br />
            <span className="dim small">
              {open.length === 0
                ? "Alle Texte sind erzeugt."
                : `${open.length} von ${overview.clips.length} Texten fehlen oder sind veraltet: ${number(characters)} Zeichen, etwa ${number(Math.ceil(characters * CREDITS_PER_CHARACTER))} Credits.`}
            </span>
          </p>
          {open.length > 0 && (
            <button
              className="btn btn-primary btn-wide"
              disabled={busy}
              onClick={() => generate(open.map((clip) => clip.id))}
            >
              {progress ? `Erzeugt ${progress.done} von ${progress.of} …` : "Für diese Stimme erzeugen"}
            </button>
          )}
          {progress && (
            <button className="btn btn-quiet" onClick={() => (cancelled.current = true)}>
              Nach diesem Text anhalten
            </button>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {MODES.map((mode) => {
        const groups = new Map<string, ClipInfo[]>();
        for (const clip of overview.clips.filter((candidate) => candidate.mode === mode)) {
          groups.set(clip.group, [...(groups.get(clip.group) ?? []), clip]);
        }
        if (groups.size === 0) return null;
        return (
          <details key={mode} className={styles.group}>
            <summary>
              {MODE_NAMES[mode]}
              <span className="dim small">
                {" "}
                {[...groups.values()].flat().filter((clip) => clip.status === "erzeugt").length} von{" "}
                {[...groups.values()].flat().length} erzeugt
              </span>
            </summary>
            {[...groups.entries()].map(([group, clips]) => (
              <div key={group} className="stack" style={{ gap: "0.5rem" }}>
                <h3 className={styles.groupName}>{group}</h3>
                {clips.map((clip) => (
                  <div key={clip.id} className={styles.clip}>
                    <div className="row spread">
                      <span>{clip.title}</span>
                      <span className="badge" data-tone={TONES[clip.status]}>
                        {working === clip.id ? "wird erzeugt …" : clip.status}
                      </span>
                    </div>
                    <p className="dim small">{clip.text}</p>
                    {overview.voiceChosen && (
                      <div className="row">
                        {clip.version && (
                          <button className="btn btn-quiet" onClick={() => listen(clip)}>
                            {playing === clip.id ? "Stopp" : "Anhören"}
                          </button>
                        )}
                        <button className="btn btn-quiet" disabled={busy} onClick={() => generate([clip.id])}>
                          {clip.status === "fehlt" ? "Erzeugen" : "Neu erzeugen"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </details>
        );
      })}
    </section>
  );
}

function UsageCard() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getJson<Usage>("/api/usage")
      .then(setUsage)
      .catch(() => setFailed(true));
  }, []);

  const month = usage
    ? new Date(`${usage.month}-01T12:00:00`).toLocaleDateString("de-DE", { month: "long", year: "numeric" })
    : "";

  return (
    <section className="glass card stack">
      <h2>Verbrauch</h2>
      {failed && <p className="error">Der Verbrauch konnte nicht geladen werden.</p>}
      {!usage && !failed && <p className="dim loading" role="status">Lädt …</p>}
      {usage && (
        <>
          <p className="dim small">Was die App im {month} selbst gezählt hat.</p>
          {usage.quota && (
            <div className="stack" style={{ gap: "0.35rem" }}>
              <div className="row spread">
                <span>Sprachausgabe</span>
                <span className="dim small">
                  {number(usage.quota.used)} von {number(usage.quota.limit)} Credits
                </span>
              </div>
              <div className={styles.meter} aria-hidden="true">
                <div style={{ width: `${Math.min(100, (usage.quota.used / Math.max(1, usage.quota.limit)) * 100)}%` }} />
              </div>
              {usage.quota.resetsAt && (
                <span className="dim small">Neues Kontingent ab {formatDate(usage.quota.resetsAt.slice(0, 10))}</span>
              )}
            </div>
          )}
          {usage.lines.length === 0 ? (
            <p className="dim">In diesem Monat wurde noch nichts verbraucht.</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Dienst</th>
                  <th>Aufrufe</th>
                  <th>Eingabe</th>
                  <th>Ausgabe</th>
                </tr>
              </thead>
              <tbody>
                {usage.lines.map((line) => (
                  <tr key={`${line.service}|${line.model}`}>
                    <td>
                      {line.service}
                      <br />
                      <span className="dim small">{line.model}</span>
                    </td>
                    <td>{number(line.calls)}</td>
                    <td>{number(line.input)}</td>
                    <td>{number(line.output)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="dim small">
            Eingabe und Ausgabe sind Tokens, bei der Sprachausgabe Zeichen. Die Kosten selbst stehen
            in den Konten der Anbieter.
          </p>
        </>
      )}
    </section>
  );
}

function Passkeys() {
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      getJson<{ passkeys: Passkey[] }>("/api/auth/passkeys")
        .then(({ passkeys }) => setPasskeys(passkeys))
        .catch(() => setError("Die Passkeys konnten nicht geladen werden.")),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      if (caught instanceof ApiError && caught.unauthenticated) return goToSignIn();
      const name = caught instanceof Error ? caught.name : "";
      // Dismissing the Face ID sheet is not a failure worth a message.
      if (name === "NotAllowedError") return;
      setError(
        name === "InvalidStateError"
          ? "Dieses Gerät hat schon einen Passkey. Ein weiterer ist für ein anderes Gerät gedacht: Wähle es im Dialog aus."
          : message(caught, fallback),
      );
    } finally {
      setBusy(false);
    }
  }

  const add = () =>
    run(async () => {
      await registerPasskey();
      await load();
    }, "Der Passkey konnte nicht angelegt werden.");

  const remove = (passkey: Passkey) =>
    run(async () => {
      const question = passkey.current
        ? "Mit diesem Passkey bist du hier angemeldet. Entfernst du ihn, wirst du auf diesem Gerät abgemeldet. Trotzdem entfernen?"
        : "Diesen Passkey entfernen? Geräte, die damit angemeldet sind, werden abgemeldet und können sich nicht mehr anmelden.";
      if (!window.confirm(question)) return;
      const result = await postJson<{ passkeys: Passkey[] }>("/api/auth/passkeys", { remove: passkey.id });
      if (passkey.current) return goToSignIn();
      setPasskeys(result.passkeys);
    }, "Der Passkey konnte nicht entfernt werden.");

  const renew = () =>
    run(async () => {
      if (!window.confirm("Einen neuen Wiederherstellungscode erzeugen? Der alte gilt dann nicht mehr.")) return;
      const result = await postJson<{ recoveryCode: string }>("/api/auth/recovery");
      setCode(result.recoveryCode);
    }, "Der Code konnte nicht erneuert werden.");

  return (
    <section className="glass card stack">
      <h2>Passkeys</h2>
      {!passkeys && !error && <p className="dim loading" role="status">Lädt …</p>}
      {passkeys?.map((passkey, index) => (
        <div key={passkey.id} className="row spread">
          <span>
            Passkey {index + 1}
            <br />
            <span className="dim small">
              angelegt am {formatDate(passkey.createdAt.slice(0, 10))}
              {passkey.current && ", damit bist du hier angemeldet"}
            </span>
          </span>
          {passkeys.length > 1 && (
            <button className="btn btn-quiet" disabled={busy} onClick={() => remove(passkey)}>
              Entfernen
            </button>
          )}
        </div>
      ))}
      <button className="btn glass btn-wide" disabled={busy} onClick={add}>
        Weiteren Passkey anlegen
      </button>
      <button className="btn btn-quiet btn-wide" disabled={busy} onClick={renew}>
        Neuen Wiederherstellungscode erzeugen
      </button>
      {code && (
        <div className={styles.code} role="status">
          <span className="dim small">Dein neuer Wiederherstellungscode. Er wird nur dieses eine Mal gezeigt.</span>
          <code>{code}</code>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Export() {
  const [state, setState] = useState<"" | "working" | "failed">("");

  async function save() {
    setState("working");
    try {
      const response = await fetch("/api/export", { credentials: "same-origin" });
      if (response.status === 401) return goToSignIn();
      if (!response.ok) throw new Error();
      const name = `traumfaenger-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File([await response.blob()], name, { type: "application/json" });
      // On the iPhone the share sheet offers "In Dateien sichern".
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] }).catch(() => undefined);
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      }
      setState("");
    } catch {
      setState("failed");
    }
  }

  return (
    <section className="glass card stack">
      <h2>Export</h2>
      <p className="dim small">
        Alle Träume, Nächte, Wochenrückblicke und Einstellungen als eine Datei. Die Bilder bleiben
        im Speicher der App.
      </p>
      <button className="btn glass btn-wide" disabled={state === "working"} onClick={save}>
        {state === "working" ? "Wird zusammengestellt …" : "Alles exportieren"}
      </button>
      {state === "failed" && <p className="error" role="alert">Der Export hat nicht geklappt.</p>}
    </section>
  );
}

export function Admin() {
  return (
    <main className="page">
      <header className="row spread">
        <h1>Admin-Bereich</h1>
        <a href="/einstellungen" className="btn btn-quiet">
          Schließen
        </a>
      </header>
      <Clips />
      <UsageCard />
      <Passkeys />
      <Export />
    </main>
  );
}
