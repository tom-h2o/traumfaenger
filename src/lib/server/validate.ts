import "server-only";
import { z } from "zod";
import { HttpError, readBody } from "./api";

/** Reads a JSON body and checks it against a schema. */
export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const result = schema.safeParse(await readBody<unknown>(request));
  if (!result.success) throw new HttpError(400, "Ungültige Anfrage.");
  return result.data;
}

const text = (max: number) => z.string().max(max);

export const followUpsSchema = z
  .array(z.object({ question: text(500), answer: text(20_000) }))
  .max(5);
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const transcriptSchema = text(100_000);
