"use client";

import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { ApiError } from "@/lib/client/api";
import { fetchAuthStatus, registerPasskey, signIn } from "@/lib/client/auth";

type View =
  | { name: "loading" }
  | { name: "offline" }
  | { name: "setup" }
  | { name: "signIn" }
  | { name: "recover" }
  | { name: "recoveryCode"; code: string };

/** Where to go after signing in: only ever a path within this app. */
function destination(): string {
  const wanted = new URLSearchParams(window.location.search).get("weiter");
  if (!wanted) return "/";
  try {
    // Read the way the browser will read it: it takes "\" for "/" and drops
    // tabs and line breaks, so looking at the first characters is not enough.
    const target = new URL(wanted, window.location.origin);
    if (target.origin === window.location.origin) return target.pathname + target.search + target.hash;
  } catch {
    // Not an address at all.
  }
  return "/";
}

function explain(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  // The person dismissed the Face ID sheet, or the device refused.
  return "Das hat nicht geklappt. Bitte versuch es noch einmal.";
}

export function SignIn() {
  const [view, setView] = useState<View>({ name: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchAuthStatus()
      .then((status) => {
        if (status.authenticated) window.location.replace(destination());
        else setView(status.registered ? { name: "signIn" } : { name: "setup" });
      })
      .catch(() => setView({ name: "offline" }));
  }, []);

  async function attempt(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(explain(caught));
    } finally {
      setBusy(false);
    }
  }

  const doSignIn = () =>
    attempt(async () => {
      await signIn();
      window.location.replace(destination());
    });

  const doRegister = () =>
    attempt(async () => {
      const recoveryCode = await registerPasskey(code);
      setCode("");
      if (recoveryCode) setView({ name: "recoveryCode", code: recoveryCode });
      else window.location.replace(destination());
    });

  if (view.name === "loading") return <main className="page center" aria-busy="true" />;

  return (
    <main className="page center">
      <Logo size={96} />

      {view.name === "offline" && (
        <div className="stack">
          <h1>Keine Verbindung</h1>
          <p className="dim">Zum Anmelden braucht die App eine Verbindung. Aufnehmen kannst du trotzdem.</p>
          <a href="/morgen" className="btn btn-primary">
            Traum erzählen
          </a>
        </div>
      )}

      {view.name === "signIn" && (
        <div className="stack">
          <h1>Traumfänger</h1>
          <button className="btn btn-primary btn-wide" onClick={doSignIn} disabled={busy}>
            Mit Face ID anmelden
          </button>
          <button
            className="btn btn-quiet"
            onClick={() => {
              setError("");
              setView({ name: "recover" });
            }}
          >
            Passkey verloren?
          </button>
        </div>
      )}

      {(view.name === "setup" || view.name === "recover") && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void doRegister();
          }}
        >
          <h1>{view.name === "setup" ? "Einrichtung" : "Wiederherstellen"}</h1>
          <p className="dim">
            {view.name === "setup"
              ? "Gib den Einrichtungscode ein, den du in Vercel hinterlegt hast. Danach legt dein iPhone einen Passkey an."
              : "Gib deinen Wiederherstellungscode ein. Danach legt dein iPhone einen neuen Passkey an, und du bekommst einen neuen Code."}
          </p>
          <input
            className="field"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={view.name === "setup" ? "Einrichtungscode" : "Wiederherstellungscode"}
            aria-label={view.name === "setup" ? "Einrichtungscode" : "Wiederherstellungscode"}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <button className="btn btn-primary btn-wide" disabled={busy || !code.trim()}>
            Passkey einrichten
          </button>
          {view.name === "recover" && (
            <button type="button" className="btn btn-quiet" onClick={() => setView({ name: "signIn" })}>
              Zurück
            </button>
          )}
        </form>
      )}

      {view.name === "recoveryCode" && (
        <div className="stack">
          <h1>Dein Wiederherstellungscode</h1>
          <p className="dim">
            Mit diesem Code richtest du einen neuen Passkey ein, falls du dein iPhone wechselst oder
            verlierst. Er wird nur jetzt angezeigt. Leg ihn sicher ab, zum Beispiel im Passwortmanager.
          </p>
          <p className="glass card" style={{ fontFamily: "ui-monospace, monospace", userSelect: "all" }}>
            {view.code}
          </p>
          <button className="btn glass" onClick={() => navigator.clipboard?.writeText(view.code)}>
            Kopieren
          </button>
          <button className="btn btn-primary btn-wide" onClick={() => window.location.replace(destination())}>
            Ich habe ihn gesichert
          </button>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}
