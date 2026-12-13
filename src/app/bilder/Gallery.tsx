"use client";

import { useEffect, useMemo, useState } from "react";
import { PictureViewer } from "@/components/PictureViewer";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import { formatDate, type Dream } from "@/lib/dream";
import { picturesOf } from "@/lib/pictures";
import styles from "./Gallery.module.css";

type State = { name: "loading" } | { name: "failed"; message: string } | { name: "ready"; dreams: Dream[] };

/** Every dream picture at a glance; a tap shows one large. */
export function Gallery() {
  const [state, setState] = useState<State>({ name: "loading" });
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    getJson<{ dreams: Dream[] }>("/api/dreams")
      .then(({ dreams }) => setState({ name: "ready", dreams }))
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setState({
          name: "failed",
          message:
            error instanceof ApiError && error.offline
              ? "Ohne Verbindung lassen sich die Bilder nicht laden."
              : "Die Bilder konnten nicht geladen werden.",
        });
      });
  }, []);

  const pictures = useMemo(() => (state.name === "ready" ? picturesOf(state.dreams) : []), [state]);

  return (
    <main className="page">
      <header className="row spread">
        <h1>Traumbilder</h1>
        <a href="/traeume" className="btn btn-quiet">
          Schließen
        </a>
      </header>

      {state.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {state.name === "failed" && <p className="error" role="alert">{state.message}</p>}

      {state.name === "ready" && pictures.length === 0 && (
        <section className="glass card stack">
          <h2>Noch keine Bilder</h2>
          <p className="dim">
            Zu jedem Traum, den du morgens erzählst, entsteht eine Skizze, solange die Traumbilder in den
            Einstellungen eingeschaltet sind. Du kannst sie auch im Eintrag selbst zeichnen lassen.
          </p>
        </section>
      )}

      {pictures.length > 0 && (
        <ul className={styles.grid}>
          {pictures.map((picture, index) => (
            <li key={picture.src}>
              <button className={styles.tile} onClick={() => setOpen(index)}>
                {/* A plain image: it is private and comes through the app's own sign-in. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={picture.src} alt={`Skizze zum Traum „${picture.title}“`} loading="lazy" />
                <span className={styles.label}>
                  <span className="small dim">{formatDate(picture.date)}</span>
                  <span className={styles.title}>{picture.title}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open !== null && (
        <PictureViewer pictures={pictures} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </main>
  );
}
