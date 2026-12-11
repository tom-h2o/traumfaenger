"use client";

import { useEffect, useRef, useState } from "react";
import { fetchAuthStatus } from "@/lib/client/auth";
import { keepAwake, Recorder, recordingSupported } from "@/lib/client/recorder";

/**
 * Checks on the real iPhone what cannot be checked anywhere else: whether a
 * Shortcut opens the home screen app or Safari, and whether microphone, sound
 * and the screen lock behave as the app needs.
 */

type Facts = {
  standalone: boolean;
  marker: string;
  source: string;
  signedIn: string;
  recording: boolean;
  /** This site's address, known only in the browser. */
  origin: string;
};

type MicResult = { state: "idle" | "recording" | "done" | "failed"; detail: string; url: string };

const MIC_SECONDS = 4;

/** A random name kept on this device, to tell apart the app's and Safari's storage. */
function storageMarker(): string {
  const key = "tf-test-marker";
  let marker = localStorage.getItem(key);
  if (!marker) {
    const words = ["Mond", "Stern", "Wolke", "Feder", "Netz", "Nebel", "Fluss", "Eule"];
    const pick = () => words[Math.floor(Math.random() * words.length)];
    marker = `${pick()}-${pick()}-${Math.floor(Math.random() * 90 + 10)}`;
    localStorage.setItem(key, marker);
  }
  return marker;
}

export function DeviceTest() {
  const [facts, setFacts] = useState<Facts | null>(null);
  const [mic, setMic] = useState<MicResult>({ state: "idle", detail: "", url: "" });
  const [awake, setAwake] = useState<"idle" | "on" | "unavailable">("idle");
  const [sound, setSound] = useState("");
  const release = useRef<(() => void) | null>(null);

  useEffect(() => {
    (async () => {
      const signedIn = await fetchAuthStatus()
        .then((status) => (status.authenticated ? "ja" : "nein"))
        .catch(() => "keine Verbindung");
      setFacts({
        standalone:
          window.matchMedia("(display-mode: standalone)").matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone === true,
        marker: storageMarker(),
        source: new URLSearchParams(window.location.search).get("quelle") ?? "",
        signedIn,
        recording: recordingSupported(),
        origin: window.location.origin,
      });
    })();
    return () => release.current?.();
  }, []);

  async function testMicrophone() {
    const recorder = new Recorder();
    try {
      await recorder.open();
    } catch {
      return setMic({ state: "failed", detail: "Kein Zugriff auf das Mikrofon.", url: "" });
    }
    setMic({ state: "recording", detail: "", url: "" });
    const pieces: Blob[] = [];
    recorder.start((audio) => pieces.push(audio));
    await new Promise((resolve) => setTimeout(resolve, MIC_SECONDS * 1000));
    await recorder.close();
    const audio = pieces[0];
    if (!audio) return setMic({ state: "failed", detail: "Es wurde nichts aufgenommen.", url: "" });
    const kbit = Math.round((audio.size * 8) / MIC_SECONDS / 1000);
    setMic({
      state: "done",
      detail: `${audio.type}, ${Math.round(audio.size / 1024)} KB, etwa ${kbit} kbit/s`,
      url: URL.createObjectURL(audio),
    });
  }

  async function testWakeLock() {
    if (!("wakeLock" in navigator)) return setAwake("unavailable");
    release.current = await keepAwake();
    setAwake("on");
  }

  function testSound() {
    // A soft two-second tone, started by a tap as iOS requires.
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 330;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, context.currentTime + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 2);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 2);
    oscillator.onended = () => void context.close();
    setSound("Ein leiser Ton spielt zwei Sekunden lang und wird dabei leiser.");
  }

  const origin = facts?.origin ?? "";

  return (
    <main className="page">
      <header className="row spread">
        <h1>Gerätetest</h1>
        <a href="/" className="btn btn-quiet">
          Schließen
        </a>
      </header>

      <section className="glass card stack">
        <h2>Wo läuft diese Seite?</h2>
        {facts ? (
          <>
            <p>
              <strong className="amber">{facts.standalone ? "In der Homescreen-App" : "Im Browser (Safari)"}</strong>
            </p>
            <p>
              Kennwort dieses Speichers: <strong className="amber">{facts.marker}</strong>
            </p>
            <p className="dim small">
              Angemeldet: {facts.signedIn}
              {facts.source && ` · geöffnet über: ${facts.source}`}
            </p>
          </>
        ) : (
          <p className="dim">Prüft …</p>
        )}
      </section>

      <section className="glass card stack">
        <h2>Test 1: Kurzbefehl</h2>
        <p className="dim">
          Öffne diese Seite zuerst aus der Homescreen-App und merk dir das Kennwort oben. Leg dann in
          der Kurzbefehle-App einen Kurzbefehl mit der Aktion „URLs öffnen“ an und starte ihn:
        </p>
        <p className="small" style={{ wordBreak: "break-all", userSelect: "all" }}>
          {origin}/test?quelle=kurzbefehl
        </p>
        <p className="dim">
          Steht danach oben „In der Homescreen-App“ mit demselben Kennwort, öffnet der Kurzbefehl die
          App. Steht dort „Im Browser“ mit einem anderen Kennwort, landet er in Safari, und die
          Nachtübung muss dort laufen.
        </p>
        <p className="dim small">
          Zweiter Versuch mit einer inoffiziellen Adresse, die auf manchen iOS-Versionen die App öffnet:
        </p>
        <p className="small" style={{ wordBreak: "break-all", userSelect: "all" }}>
          {origin.replace(/^https?:\/\//, "webapp://")}/test?quelle=webapp
        </p>
      </section>

      <section className="glass card stack">
        <h2>Test 2: Mikrofon</h2>
        <p className="dim">Nimmt {MIC_SECONDS} Sekunden auf. Sprich leise, wie nachts im Bett.</p>
        <button className="btn glass" onClick={testMicrophone} disabled={mic.state === "recording" || !facts?.recording}>
          {mic.state === "recording" ? "Nimmt auf …" : "Aufnahme testen"}
        </button>
        {facts && !facts.recording && <p className="error">Dieser Browser kann keinen Ton aufnehmen.</p>}
        {mic.state === "failed" && <p className="error">{mic.detail}</p>}
        {mic.state === "done" && (
          <>
            <p className="small">{mic.detail}</p>
            <audio controls src={mic.url} style={{ width: "100%" }} />
          </>
        )}
      </section>

      <section className="glass card stack">
        <h2>Test 3: Bildschirm wach halten</h2>
        <p className="dim">
          Tippe und leg das iPhone eine Minute hin. Bleibt der Bildschirm an, kann die App verhindern,
          dass sich das Handy mitten in einer Aufnahme sperrt.
        </p>
        <button className="btn glass" onClick={testWakeLock} disabled={awake === "on"}>
          {awake === "on" ? "Bildschirm bleibt an" : "Wach halten"}
        </button>
        {awake === "unavailable" && <p className="error">Wird von diesem Browser nicht unterstützt.</p>}
      </section>

      <section className="glass card stack">
        <h2>Test 4: Ton</h2>
        <p className="dim">Prüfe das einmal mit und einmal ohne Stummschalter.</p>
        <button className="btn glass" onClick={testSound}>
          Ton abspielen
        </button>
        {sound && <p className="small">{sound}</p>}
      </section>
    </main>
  );
}
