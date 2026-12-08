import { z } from "@hono/zod-openapi";
import type { Context } from "hono";

/** Returns an RFC 9457 problem response with only `title` and `status`. */
export function problem<S extends 400 | 403 | 404 | 413 | 415 | 429 | 500 | 502 | 503>(
  c: Context,
  status: S,
  title: string,
) {
  return c.json({ title, status }, status, { "Content-Type": "application/problem+json" });
}

/** Returns the OpenAPI definition of a problem response with `description`. */
export const problemResponse = (description: string) => ({
  content: {
    "application/problem+json": {
      schema: z.object({ title: z.string(), status: z.number() }),
    },
  },
  description,
});
