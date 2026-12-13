"use client";

import type { ReactNode } from "react";

/**
 * Something could not be loaded: says so and offers to try again. Trying again
 * opens the page afresh, which is quick, because the page itself is kept on
 * the device.
 */
export function Failed({ children }: { children: ReactNode }) {
  return (
    <div className="stack" role="alert">
      <p className="error">{children}</p>
      <button className="btn btn-quiet" style={{ alignSelf: "flex-start" }} onClick={() => window.location.reload()}>
        Erneut versuchen
      </button>
    </div>
  );
}
