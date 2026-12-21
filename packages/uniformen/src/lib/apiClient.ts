/**
 * Sends the top bar's requests from your app's code. Every exported action in the
 * package uses `callUniformenApi`. It is not exported, so apps can only call the
 * routes that have their own action.
 */

/** How long to wait for an answer before the call counts as failed. */
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * A path on the app's own origin. The service checks `params.proxyUrl` with the same
 * rule, so a path that works for the layout also works here.
 */
const PROXY_URL = /^\/(?![/\\])[^\s"'<>]*$/;

/** The attribute on the top bar that holds the `proxyUrl` the app sent with the layout. */
const PROXY_URL_ATTRIBUTE = "data-uniformen-proxy-url";

export type UniformenApiOptions = {
  /**
   * The path in your app where the Uniformen proxy is mounted. Leave it out when the
   * top bar is on the page. The call then uses the `proxyUrl` you sent when you
   * fetched the layout. Pass it only when you call before the top bar is on the page.
   */
  proxyUrl?: string;
  /** How long to wait for an answer before giving up. The default is 10 seconds. */
  timeoutMs?: number;
};

/**
 * The result of an action that calls Uniformen, such as `saveUniformenPreferences`.
 * When `ok` is `false`, `reason` says why:
 *
 * - `invalid`: the input is not valid. Nothing was sent, or Uniformen answered `400`.
 * - `unauthorized`: no user is signed in, or the session has expired (`401`).
 * - `forbidden`: the user may not do this (`403`).
 * - `rate-limited`: the user has called too often (`429`). `retryAfterSeconds` says
 *   when they may try again, if Uniformen sent it.
 * - `unavailable`: there is no `proxyUrl`, because the top bar is not on the page or
 *   was fetched without `params.proxyUrl`. Nothing was sent. Or the feature is not
 *   turned on in this environment, or Uniformen cannot check tokens right now (`503`).
 * - `failed`: any other answer, a network error or a timeout.
 */
export type UniformenApiResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "unauthorized" | "forbidden" | "unavailable" | "failed" }
  | { ok: false; reason: "rate-limited"; retryAfterSeconds?: number };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * Sends `method` to `<proxyUrl><path>` through the Uniformen proxy in the app, with
 * the app's session cookie and an optional JSON `body`. Returns a result for every
 * answer and for network errors. Throws a `TypeError` only when `options.proxyUrl` is
 * not a path on the app's own origin, because that is a mistake in the app's code.
 */
export async function callUniformenApi(
  method: Method,
  path: `/${string}`,
  options: UniformenApiOptions & { body?: unknown } = {},
): Promise<UniformenApiResult> {
  if (options.proxyUrl !== undefined && !PROXY_URL.test(options.proxyUrl)) {
    throw new TypeError(
      `@entur/uniformen: proxyUrl must be a path on your own origin, got ${JSON.stringify(options.proxyUrl)}`,
    );
  }
  let proxyUrl = options.proxyUrl ?? proxyUrlFromTopBar();
  if (proxyUrl === undefined) return { ok: false, reason: "unavailable" };
  // A loop and not a regular expression, which can be slow on a long run of slashes.
  while (proxyUrl.endsWith("/")) proxyUrl = proxyUrl.slice(0, -1);

  const headers: Record<string, string> = {
    // The proxy rejects requests without this header. A plain form on another site
    // cannot send it.
    "X-Uniformen": "1",
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${proxyUrl}${path}`, {
      method,
      // The app's session cookie is the credential. The app's server adds the token.
      credentials: "same-origin",
      headers,
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: "failed" };
  }
  return resultFromStatus(response);
}

/** Returns the result for the status of `response`. */
function resultFromStatus(response: Response): UniformenApiResult {
  if (response.ok) return { ok: true };
  switch (response.status) {
    case 400:
      return { ok: false, reason: "invalid" };
    case 401:
      return { ok: false, reason: "unauthorized" };
    case 403:
      return { ok: false, reason: "forbidden" };
    case 429: {
      const retryAfter = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
      return Number.isFinite(retryAfter) && retryAfter >= 0
        ? { ok: false, reason: "rate-limited", retryAfterSeconds: retryAfter }
        : { ok: false, reason: "rate-limited" };
    }
    case 503:
      return { ok: false, reason: "unavailable" };
    default:
      return { ok: false, reason: "failed" };
  }
}

/**
 * Returns the `proxyUrl` from the top bar on the page. Returns `undefined` outside the
 * browser, when the top bar is not on the page, or when it has no valid `proxyUrl`.
 */
function proxyUrlFromTopBar(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const value = document
    .querySelector(`[${PROXY_URL_ATTRIBUTE}]`)
    ?.getAttribute(PROXY_URL_ATTRIBUTE);
  return value && PROXY_URL.test(value) ? value : undefined;
}
