"use client";

import { useEffect, useRef } from "react";
import { usePullDown } from "@/lib/client/pull";
import { formatDate } from "@/lib/dream";
import styles from "./PictureViewer.module.css";

export type Picture = {
  src: string;
  title: string;
  date: string;
  /** The full entry, where it is worth offering. */
  href?: string;
};

const SWIPE_PX = 48;
const always = () => true;

/**
 * One picture as large as the screen allows. With several pictures it can be
 * leafed through: by swiping, with the arrows on screen or on the keyboard.
 * Pulling it down closes it.
 */
export function PictureViewer({
  pictures,
  index,
  onIndex,
  onClose,
}: {
  pictures: Picture[];
  index: number;
  onIndex?: (index: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const picture = pictures[index];
  const several = pictures.length > 1 && onIndex;
  const go = (step: number) => {
    const next = index + step;
    if (onIndex && next >= 0 && next < pictures.length) onIndex(next);
  };

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  // Pulled down, the picture goes away, like every other view.
  usePullDown(dialog, onClose, { atTop: always, within: dialog });

  if (!picture) return null;
  return (
    <dialog
      ref={dialog}
      className={styles.viewer}
      aria-label="Traumbild"
      // Escape. The dialog's own "close" event is not used: it also follows the
      // closing done below when this component goes away.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") go(-1);
        if (event.key === "ArrowRight") go(1);
      }}
      onTouchStart={(event) => {
        const point = event.touches.length === 1 ? event.touches[0] : null;
        touch.current = point && { x: point.clientX, y: point.clientY };
      }}
      onTouchEnd={(event) => {
        const start = touch.current;
        touch.current = null;
        const end = event.changedTouches[0];
        if (!start || !end) return;
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        // Sideways only: a vertical or two-finger gesture is somebody zooming or scrolling.
        if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      }}
    >
      <div className={styles.bar}>
        <span className="dim small" aria-live="polite">
          {several ? `${index + 1} von ${pictures.length}` : ""}
        </span>
        <button className="btn btn-quiet" onClick={onClose}>
          Schließen
        </button>
      </div>

      <div
        className={styles.stage}
        onClick={(event) => {
          // A tap beside the picture closes, as people expect of a large view.
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {/* A plain image: it is private and comes through the app's own sign-in. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={picture.src} className={styles.picture} src={picture.src} alt={`Skizze zum Traum „${picture.title}“`} />
        {several && index > 0 && (
          <button className={`${styles.arrow} ${styles.back}`} onClick={() => go(-1)} aria-label="Vorheriges Bild">
            ‹
          </button>
        )}
        {several && index < pictures.length - 1 && (
          <button className={`${styles.arrow} ${styles.on}`} onClick={() => go(1)} aria-label="Nächstes Bild">
            ›
          </button>
        )}
      </div>

      <div className={styles.caption}>
        <p className="dim small">{formatDate(picture.date)}</p>
        <h2>{picture.title}</h2>
        {picture.href && (
          <a href={picture.href} className="btn btn-quiet">
            Eintrag öffnen
          </a>
        )}
      </div>
    </dialog>
  );
}
