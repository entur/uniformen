import type { Environment } from "./types.js";
import { ENVIRONMENT_HOSTNAMES } from "./lib/environments.js";
import { PACKAGE_VERSION } from "./version.js";

export type { Environment } from "./types.js";

/** The methods the proxy forwards. Every other method gets `405`. */
export const PROXY_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type ProxyMethod = (typeof PROXY_METHODS)[number];

type AccessToken = string | null | undefined;

export type UniformenProxyOptions<Context = void> = {
  /**
   * Returns the signed-in user's access token, from your app's session. Return
   * `undefined` when no user is signed in. The proxy then answers `401` and sends
   * nothing to Uniformen.
   *
   * `context` is the second argument you pass to the proxy, for example Hono's `c`.
   * Leave it out when you can read the session without it, as in Next.js.
   */
  getAccessToken: (request: Request, context: Context) => AccessToken | Promise<AccessToken>;
  /** The Uniformen environment to send requests to. The default is `production`. */
  environment?: Environment;
  /**
   * The path your app mounts the proxy on. It must be the same path that you send
   * as `proxyUrl`. The default is `/uniformen/api`.
   */
  basePath?: string;
  /**
   * How long to wait for Uniformen to start answering. The default is 40 seconds,
   * so a chat reply has time. A body that is still arriving after that is not cut off.
   */
  timeoutMs?: number;
};

/** A proxy handler. It takes a second argument only when `Context` is set. */
export type UniformenProxyHandler<Context = void> = [Context] extends [void]
  ? (request: Request) => Promise<Response>
  : (request: Request, context: Context) => Promise<Response>;

export type UniformenProxy<Context = void> = UniformenProxyHandler<Context> & {
  /**
   * The same handler once for each method in `PROXY_METHODS`. In Next.js, export
   * them from the route file.
   */
  routes: Record<ProxyMethod, UniformenProxyHandler<Context>>;
};

const DEFAULT_BASE_PATH = "/uniformen/api";
const DEFAULT_TIMEOUT_MS = 40_000;

/** Uniformen rejects a body larger than 8 KiB, so the proxy stops it before the token is sent. */
const MAX_BODY_BYTES = 8 * 1024;

/** One or more path segments with only letters, digits, `-` and `_`. */
const PROXY_PATH = /^(\/[A-Za-z0-9_-]+)+$/;

/** The request headers from the browser that Uniformen gets. */
const PASSED_REQUEST_HEADERS = ["Content-Type", "If-None-Match", "X-Correlation-Id"];

/** The response headers from Uniformen that the browser gets. */
const PASSED_RESPONSE_HEADERS = [
  "Content-Type",
  "ETag",
  "Last-Modified",
  "Retry-After",
  "WWW-Authenticate",
];

/** A `Response` with one of these statuses must not have a body. */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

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
 * Reads the request body, but keeps at most `MAX_BODY_BYTES`. Returns `undefined` when
 * the body is larger.
 *
 * A larger body is still read to the end and thrown away. Cancelling the stream makes
 * Node close the socket, and then the client gets a connection error instead of 413.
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
    if (size <= MAX_BODY_BYTES) chunks.push(value);
  }
  if (size > MAX_BODY_BYTES) return undefined;
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function isProxyMethod(method: string): method is ProxyMethod {
  return (PROXY_METHODS as readonly string[]).includes(method);
}

/**
 * Returns a proxy that sends requests from the Uniformen top bar to Uniformen, with
 * the user's access token. Mount it on every method in `PROXY_METHODS` for
 * `<basePath>/*` in your app's server, and send the same `basePath` as `proxyUrl` when
 * you fetch the layout.
 *
 * The proxy takes a Fetch `Request` and returns a `Response`, so it works in any
 * server that uses the Fetch API, such as Hono, Bun, Next.js and TanStack Start. For
 * Express, use `@entur/uniformen/express`.
 *
 * The browser calls the proxy with your app's session cookie, so the proxy checks
 * that the request comes from your own pages. It requires the header
 * `X-Uniformen: 1`, and rejects a request whose `Sec-Fetch-Site` is not
 * `same-origin`. It never answers a CORS preflight itself, but a CORS middleware in
 * your app may. The `Sec-Fetch-Site` check still rejects requests from other sites.
 *
 * It only sends the method, the path, the body, a few headers and the access token
 * to the Uniformen of `environment`. Your app's cookies and other headers are not
 * sent. Uniformen decides which routes exist.
 */
export function createUniformenProxy<Context = void>(
  options: UniformenProxyOptions<Context>,
): UniformenProxy<Context> {
  let basePath = options.basePath ?? DEFAULT_BASE_PATH;
  while (basePath.endsWith("/")) basePath = basePath.slice(0, -1);
  const origin = ENVIRONMENT_HOSTNAMES[options.environment ?? "production"];
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function proxy(request: Request, context: Context): Promise<Response> {
    const { method } = request;
    if (!isProxyMethod(method)) {
      return reply(405, "Method Not Allowed", { Allow: PROXY_METHODS.join(", ") });
    }

    // A form or a link on another site cannot set this header. A script on another site
    // can only set it after a CORS preflight. The proxy never allows one, but a CORS
    // middleware in the app may, so `Sec-Fetch-Site` is checked as well.
    if (request.headers.get("X-Uniformen") !== "1") return reply(403, "Forbidden");
    const fetchSite = request.headers.get("Sec-Fetch-Site");
    if (fetchSite !== null && fetchSite !== "same-origin") return reply(403, "Forbidden");

    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(`${basePath}/`)) return reply(404, "Not Found");
    const path = pathname.slice(basePath.length);
    // The path goes into the URL to Uniformen, so allow no `..`, encoded characters or
    // other surprises.
    if (!PROXY_PATH.test(path)) return reply(404, "Not Found");

    const accessToken = await options.getAccessToken(request, context);
    if (!accessToken) {
      return reply(401, "Unauthorized", { "WWW-Authenticate": 'Bearer error="invalid_token"' });
    }

    let body: Uint8Array<ArrayBuffer> | undefined;
    if (method !== "GET") {
      body = await readBody(request);
      if (!body) return reply(413, "Payload Too Large");
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      "X-Uniformen-Client": `@entur/uniformen@${PACKAGE_VERSION}`,
    };
    for (const name of PASSED_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers[name] = value;
    }

    // The timer only runs until Uniformen starts to answer, so a long answer can
    // still arrive in parts.
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    let upstream: Response;
    try {
      upstream = await fetch(`${origin}/api${path}`, {
        method,
        headers,
        body: body && body.byteLength > 0 ? body : undefined,
        // A redirect from Uniformen is never expected. Following one could send the
        // token somewhere else.
        redirect: "manual",
        signal: AbortSignal.any([request.signal, timeout.signal]),
      });
    } catch {
      return timeout.signal.aborted ? reply(504, "Gateway Timeout") : reply(502, "Bad Gateway");
    } finally {
      clearTimeout(timer);
    }

    const isRedirect = upstream.status >= 300 && upstream.status < 400 && upstream.status !== 304;
    if (upstream.type === "opaqueredirect" || isRedirect) {
      await upstream.body?.cancel();
      return reply(502, "Bad Gateway");
    }

    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of PASSED_RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value !== null) responseHeaders.set(name, value);
    }
    if (NULL_BODY_STATUSES.has(upstream.status)) {
      await upstream.body?.cancel();
      return new Response(null, { status: upstream.status, headers: responseHeaders });
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  }

  // TypeScript cannot check a function against a conditional type that depends on a
  // type parameter. `proxy` takes the second argument in both cases.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const handler = proxy as UniformenProxyHandler<Context>;
  const routes = { GET: handler, POST: handler, PUT: handler, PATCH: handler, DELETE: handler };
  return Object.assign(handler, { routes });
}
