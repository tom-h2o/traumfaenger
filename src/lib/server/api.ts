import "server-only";
import { unstable_rethrow } from "next/navigation";
import { ConfigError, requestOrigin } from "./env";
import { refusal } from "./pforte";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

type Context = { request: Request; origin: string };
type Handler = (context: Context) => Promise<Response>;

/**
 * Wraps a route handler with the checks every endpoint shares: the request must
 * reach a host we serve, writes must come from our own pages, and unless
 * `auth` is false the person must be let in by the Pforte. Its error codes go
 * out unchanged, because the browser tells by them what to do.
 */
export function api(handler: Handler, options: { auth?: boolean } = {}) {
  const needsAuth = options.auth ?? true;
  return async (request: Request): Promise<Response> => {
    try {
      const origin = requestOrigin(request);
      if (!origin) throw new HttpError(400, "Unbekannte Adresse.");
      if (request.method !== "GET" && request.method !== "HEAD") {
        if (request.headers.get("origin") !== origin) {
          throw new HttpError(403, "Anfrage von fremder Herkunft abgelehnt.");
        }
      }
      const refused = needsAuth && (await refusal(request, origin));
      if (refused) throw new HttpError(refused.status, refused.error);
      return await handler({ request, origin });
    } catch (error) {
      // Next.js signals some of its own control flow with errors; pass those on.
      unstable_rethrow(error);
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof ConfigError) return json({ error: error.message }, 500);
      console.error(error);
      return json({ error: "Unerwarteter Fehler." }, 500);
    }
  };
}

export async function readBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, "Ungültige Anfrage.");
  }
}
