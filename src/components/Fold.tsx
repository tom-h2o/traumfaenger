"use client";

import { useId, useState } from "react";
import { needsFold } from "@/lib/fold";
import styles from "./Fold.module.css";

/**
 * A long text that starts folded: its first lines fade out, and a tap on them
 * or on "Weiterlesen" shows the rest. A short text is simply shown.
 */
export function Fold({ text, className = "" }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!needsFold(text)) return <p className={`${styles.text} ${className}`}>{text}</p>;
  return (
    <>
      <p
        id={id}
        className={`${styles.text} ${open ? "" : styles.folded} ${className}`}
        onClick={open ? undefined : () => setOpen(true)}
      >
        {text}
      </p>
      <button
        className={`btn btn-quiet ${styles.toggle}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {open ? "Einklappen" : "Weiterlesen"}
      </button>
    </>
  );
}
