"use client";

import { useState, type ComponentProps } from "react";
import { accessStatus } from "@/lib/client/pforte";

/** Many pictures may fail at the same moment; one look at the access is enough for all of them. */
let looking: ReturnType<typeof accessStatus> | undefined;
const look = () => (looking ??= accessStatus().finally(() => (looking = undefined)));

/**
 * A picture of the diary: a plain image, because it is private and comes
 * through the app's own API. An image cannot renew an access that has run out,
 * so after a failure this does it and loads the picture once more.
 */
export function PrivateImage({ alt, ...rest }: ComponentProps<"img"> & { alt: string }) {
  /** The address that was already tried twice. Another one gets its own second try. */
  const [again, setAgain] = useState<typeof rest.src>();
  const second = again === rest.src;

  async function retry() {
    if (!second && (await look()).status === "ok") setAgain(rest.src);
  }

  // eslint-disable-next-line @next/next/no-img-element
  return <img key={second ? "again" : "first"} alt={alt} {...rest} onError={retry} />;
}
