"use client";

import { useEffect, useState } from "react";
import { getJson, postJson } from "@/lib/client/api";
import { imagePath, type Dream } from "@/lib/dream";
import { PictureViewer } from "./PictureViewer";
import styles from "./DreamPicture.module.css";

const POLL_MS = 4000;
const POLLS = 30;

/**
 * The sketch that belongs to a dream. It is drawn after saving, so this waits
 * for it and shows it as soon as it exists. With `controls`, a button draws
 * one, or another version.
 */
export function DreamPicture({
  dream,
  drawing = false,
  controls = false,
  onDream,
}: {
  dream: Dream;
  /** A picture is being drawn in the background right now. */
  drawing?: boolean;
  controls?: boolean;
  onDream: (dream: Dream) => void;
}) {
  const path = imagePath(dream);
  const [waiting, setWaiting] = useState(drawing && !path);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [large, setLarge] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    let polls = 0;
    const timer = setInterval(async () => {
      polls += 1;
      const fresh = await getJson<{ dream: Dream }>(`/api/dreams?id=${dream.id}`).catch(() => null);
      if (fresh?.dream.imageUrl) {
        onDream(fresh.dream);
        setWaiting(false);
      } else if (polls >= POLLS) {
        setWaiting(false);
      }
    }, POLL_MS);
    return () => clearInterval(timer);
    // Only the dream's identity matters; `onDream` may be a new function each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, dream.id]);

  async function draw() {
    setBusy(true);
    setFailed(false);
    try {
      onDream((await postJson<{ dream: Dream }>("/api/image", { id: dream.id }, { slow: true })).dream);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (!path && !waiting && !controls) return null;
  return (
    <figure className={styles.figure}>
      {path ? (
        <button className={styles.open} onClick={() => setLarge(true)} aria-label="Bild groß ansehen">
          {/* A plain image: it is private and comes through the app's own sign-in. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.picture} src={path} alt="Skizze zu diesem Traum" data-busy={busy} />
        </button>
      ) : (
        (waiting || busy) && (
          <div className={styles.placeholder} role="status">
            Die Skizze entsteht …
          </div>
        )
      )}
      {controls && (
        <figcaption className={styles.controls}>
          <button className="btn btn-quiet" onClick={draw} disabled={busy || waiting}>
            {busy ? "Zeichne …" : path ? "Neues Bild" : "Bild zeichnen"}
          </button>
          {failed && (
            <span className="small error" role="alert">
              Das hat gerade nicht geklappt.
            </span>
          )}
        </figcaption>
      )}
      {large && path && (
        <PictureViewer
          pictures={[{ src: path, title: dream.title, date: dream.date }]}
          index={0}
          onClose={() => setLarge(false)}
        />
      )}
    </figure>
  );
}
