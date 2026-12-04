import type { Environment } from "./types.js";
import { ENVIRONMENT_HOSTNAMES } from "./lib/environments.js";
import { PACKAGE_VERSION } from "./version.js";

export type { Environment } from "./types.js";

export type HandleUniformenActionOptions = {
  /**
   * The signed-in user's access token, from your app's session. Without it, the
   * handler answers `401` and sends nothing to Uniformen.
   */
  accessToken: string | null | undefined;
  /** The Uniformen environment to send the action to. The default is `production`. */
  environment?: Environment;
  /**
   * The path your app mounts the handler on. It must be the same path that you send
   * as `actionsUrl`. The default is `/uniformen/actions`.
   */
  basePath?: string;
  /** How long to wait for Uniformen. The default is 40 seconds, so a chat reply has time. */
  timeoutMs?: number;
};

const DEFAULT_BASE_PATH = "/uniformen/actions";
const DEFAULT_TIMEOUT_MS = 40_000;

/** Uniformen accepts at most 8 KiB. The extra room is for the JSON around a question. */
const MAX_BODY_BYTES = 16 * 1024;

/** One or more path segments with only letters, digits, `-` and `_`. */
const ACTION_PATH = /^(\/[A-Za-z0-9_-]+)+$/;

/** The response headers from Uniformen that the browser gets. */
const PASSED_RESPONSE_HEADERS = ["Content-Type", "Retry-After", "WWW-Authenticate"];

/** Returns a response with only a status and a short text, which no cache may store. */
function reply(status: number, text: string, headers: Record<string, string> = {}): Response {
  return new Response(text, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

/**
 * Reads the request body, but at most `MAX_BODY_BYTES`. Returns `undefined` when the
 * body is larger.
 */
async function readBody(request: Request): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * Sends an action from the Uniformen top bar to Uniformen, with the user's access
 * token. Mount it on `POST <basePath>/*` in your app's server, and send the same
 * `basePath` as `actionsUrl` when you fetch the layout.
 *
 * It takes a Fetch `Request` and returns a `Response`, so it works in any server that
 * uses the Fetch API, such as Hono, Bun, Next.js and TanStack Start. For Express, use
 * `@entur/uniformen/express`.
 *
 * The browser calls it with your app's session cookie, so it checks that the request
 * comes from your own pages. It only accepts `POST` with the header
 * `X-Uniformen-Action: 1`, and rejects a request whose `Sec-Fetch-Site` is not
 * `same-origin`. It never answers a CORS preflight.
 *
 * It only sends the action path, the body, `Content-Type`, `X-Correlation-Id` and the
 * access token to the Uniformen of `environment`. Your app's cookies and other
 * headers are not sent. Uniformen decides which actions exist.
 */
export async function handleUniformenAction(
  request: Request,
  options: HandleUniformenActionOptions,
): Promise<Response> {
  let basePath = options.basePath ?? DEFAULT_BASE_PATH;
  while (basePath.endsWith("/")) basePath = basePath.slice(0, -1);

  if (request.method !== "POST") return reply(405, "Method Not Allowed", { Allow: "POST" });

  // A form or a link on another site cannot set this header. A script on another site
  // can only set it after a CORS preflight, and this handler never allows one.
  if (request.headers.get("X-Uniformen-Action") !== "1") return reply(403, "Forbidden");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null && fetchSite !== "same-origin") return reply(403, "Forbidden");

  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(`${basePath}/`)) return reply(404, "Not Found");
  const action = pathname.slice(basePath.length);
  // The path goes into the URL to Uniformen, so allow no `..`, encoded characters or
  // other surprises.
  if (!ACTION_PATH.test(action)) return reply(404, "Not Found");

  if (!options.accessToken) {
    return reply(401, "Unauthorized", { "WWW-Authenticate": 'Bearer error="invalid_token"' });
  }

  const body = await readBody(request);
  if (!body) return reply(413, "Payload Too Large");

  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.accessToken}`,
    "X-Uniformen-Client": `@entur/uniformen@${PACKAGE_VERSION}`,
  };
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers["Content-Type"] = contentType;
  const correlationId = request.headers.get("X-Correlation-Id");
  if (correlationId) headers["X-Correlation-Id"] = correlationId;

  const target = `${ENVIRONMENT_HOSTNAMES[options.environment ?? "production"]}/actions${action}`;
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: "POST",
      headers,
      body: body.byteLength > 0 ? body : undefined,
      // A redirect from Uniformen is never expected. Following one could send the
      // token somewhere else.
      redirect: "manual",
      signal: AbortSignal.any([
        request.signal,
        AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      ]),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return reply(504, "Gateway Timeout");
    }
    return reply(502, "Bad Gateway");
  }

  if (upstream.type === "opaqueredirect" || (upstream.status >= 300 && upstream.status < 400)) {
    await upstream.body?.cancel();
    return reply(502, "Bad Gateway");
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  for (const name of PASSED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
