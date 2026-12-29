/**
 * Where to go after signing in, as a full address: only ever one within this
 * app. It is read the way the browser reads it, which takes "\" for "/" and
 * drops tabs and line breaks, so looking at the first characters is not
 * enough. For the same reason the full address is returned and not only its
 * path: a path that begins with "//" would name another host.
 */
export function destination(wanted: string | null, origin: string): string {
  const start = `${origin}/`;
  if (!wanted) return start;
  try {
    const target = new URL(wanted, origin);
    return target.origin === origin ? target.href : start;
  } catch {
    // Not an address at all.
    return start;
  }
}
