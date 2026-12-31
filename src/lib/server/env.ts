import "server-only";

export const isProduction = process.env.NODE_ENV === "production";

/** Thrown when a required setting is missing. The message is safe to show. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new ConfigError(`Einstellung ${name} fehlt.`);
  return value;
}

/**
 * The name of the AI model for one task. It stands in the deployment's
 * settings and nowhere in the code: a change of model is then a setting, and
 * a setting that is missing fails with its name, instead of an older model
 * quietly doing the work.
 */
export function requireModel(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ConfigError(`Einstellung ${name} fehlt: Sie nennt das KI-Modell für diese Aufgabe.`);
  return value;
}

/**
 * Hosts this deployment may be reached under. With APP_ORIGIN set, only that
 * one counts. Without it, the Vercel-assigned hosts and localhost are accepted,
 * which keeps preview deployments and local development working.
 */
function allowedOrigins(): string[] {
  if (process.env.APP_ORIGIN) return [process.env.APP_ORIGIN.replace(/\/$/, "")];
  const hosts = [
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_URL,
  ].filter((h): h is string => Boolean(h));
  const origins = hosts.map((h) => `https://${h}`);
  if (!isProduction) {
    const port = process.env.PORT ?? "3000";
    origins.push(`http://localhost:${port}`);
  }
  return origins;
}

/**
 * The origin this request was made to, if it is one we serve. Whether a write
 * comes from our own pages is judged by it, so it must never come from an
 * unchecked header.
 */
export function requestOrigin(request: Request): string | null {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return null;
  const allowed = allowedOrigins();
  return allowed.find((origin) => new URL(origin).host === host) ?? null;
}
