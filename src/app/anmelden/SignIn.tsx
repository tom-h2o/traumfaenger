"use client";

import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { forget } from "@/lib/client/kept";
import { accessStatus, openLogin, signOut } from "@/lib/client/pforte";

type View = "loading" | "signed-out" | "no-access" | "unreachable";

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

export function SignIn() {
  const [view, setView] = useState<View>("loading");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  /** Goes on if the person is let in, otherwise says why not. */
  const check = () =>
    accessStatus({ role: "admin" }).then(({ status }) => {
      if (status === "ok") window.location.replace(destination());
      else setView(status);
    });

  useEffect(() => {
    void check();
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    await action().catch(() => setFailed(true));
    setBusy(false);
  }

  // Only ever after a tap. That way the app and the Pforte cannot send anybody back and forth.
  const signIn = () =>
    run(async () => {
      if (!(await openLogin(destination()))) setView("unreachable");
    });

  const leave = () =>
    run(async () => {
      await signOut();
      forget();
    });

  if (view === "loading") return <main className="page center" aria-busy="true" />;

  return (
    <main className="page center">
      <Logo size={96} />

      {view === "signed-out" && (
        <div className="stack">
          <h1>Traumfänger</h1>
          <button className="btn btn-primary btn-wide" onClick={signIn} disabled={busy}>
            Anmelden
          </button>
          <p className="dim small">Du meldest dich über login.040labs.de an und kommst danach hierher zurück.</p>
        </div>
      )}

      {view === "no-access" && (
        <div className="stack">
          <h1>Kein Zugang</h1>
          <p className="dim">Dein Konto ist für den Traumfänger nicht freigeschaltet.</p>
          <button className="btn btn-primary btn-wide" onClick={() => run(check)} disabled={busy}>
            Erneut prüfen
          </button>
          <button className="btn btn-quiet" onClick={leave} disabled={busy}>
            Abmelden
          </button>
          <p className="dim small">Abmelden gilt in diesem Browser für alle 040labs-Apps.</p>
        </div>
      )}

      {view === "unreachable" && (
        <div className="stack">
          <h1>Gerade nicht erreichbar</h1>
          <p className="dim">
            Die Anmeldung lässt sich nicht prüfen, vielleicht fehlt die Verbindung. Aufnehmen kannst du trotzdem.
          </p>
          <a href="/morgen" className="btn btn-primary">
            Traum erzählen
          </a>
          <button className="btn btn-quiet" onClick={() => run(check)} disabled={busy}>
            Erneut prüfen
          </button>
        </div>
      )}

      {failed && (
        <p className="error" role="alert">
          Das hat nicht geklappt. Bitte versuch es noch einmal.
        </p>
      )}
    </main>
  );
}
