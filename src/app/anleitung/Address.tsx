"use client";

import { useState, useSyncExternalStore } from "react";
import styles from "./Guide.module.css";

const never = () => () => undefined;

/**
 * A full address of this app for a Shortcut. The host is known only in the
 * browser, so the path stands alone until then. A tap copies the address.
 */
export function Address({ path }: { path: string }) {
  const origin = useSyncExternalStore(
    never,
    () => window.location.origin,
    () => "",
  );
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(origin + path);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Without clipboard access the address can still be selected by hand.
    }
  }

  return (
    <button className={styles.address} onClick={copy} aria-label={`Adresse ${path} kopieren`}>
      <code>
        {origin}
        {/* The line breaks before the path, not in the middle of a word. */}
        <span>{path}</span>
      </code>
      <span className="small amber" role="status">
        {copied ? "Kopiert" : "Kopieren"}
      </span>
    </button>
  );
}
