"use client";

import type { ReactNode } from "react";
import { goBackTo } from "@/lib/client/back";

/** A way out of a screen that is not a sheet: it goes back like a sheet's does. */
export function BackLink({ to = "/", className, children }: { to?: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(event) => {
        // Opening in a new tab and the like stay what they are.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        goBackTo(to);
      }}
    >
      {children}
    </a>
  );
}
