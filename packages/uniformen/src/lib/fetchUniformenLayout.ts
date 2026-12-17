import type {
  Environment,
  UniformenLayout,
  FetchUniformenParams,
  UniformenPreferences,
} from "../types.js";
import { PACKAGE_VERSION } from "../version.js";
import { ENVIRONMENT_HOSTNAMES } from "./environments.js";
import { isLocale, isColorMode } from "./knownValues.js";
import { cacheGeneration, clearCache, readCache, writeCache } from "./layoutCache.js";

/**
 * How long to wait for the layout, retry included, before the call gives up. Every
 * page render waits for the header, so this limit is the most a slow Uniformen can
 * add to a render.
 */
const DEFAULT_TIMEOUT_MS = 1_000;

/** Tells the service which version of this package made the request. */
const CLIENT_HEADER = { "X-Uniformen-Client": `@entur/uniformen@${PACKAGE_VERSION}` };

/**
 * Requests that are running now, by cache key. Calls with the same key wait for the
 * same request, so an expired entry gives one request to Uniformen instead of one
 * per render. A call that joins a running request waits as long as the first call's
 * `timeoutMs`, not its own.
 */
const inFlight = new Map<string, Promise<UniformenLayout | null>>();

/**
 * Extra time after `timeoutMs` before a shared request is given up, even if `fetch`
 * does not stop when its signal aborts. Without it, a request that never ends would
 * stay in `inFlight`, and every later call with the same key would wait for it.
 */
const DEADLINE_MARGIN_MS = 100;

/**
 * Removes all cached layouts. Call it if your app must show a new layout at once,
 * for example after a Uniformen deploy.
 */
export function clearUniformenLayoutCache(): void {
  clearCache();
  inFlight.clear();
}

/**
 * Returns a copy of the layout. Callers get their own `csp` lists and `preferences`,
 * so a caller that changes them does not change the cached layout.
 */
function copyLayout(layout: UniformenLayout): UniformenLayout {
  const csp = Object.fromEntries(Object.entries(layout.csp).map(([k, v]) => [k, [...v]]));
  return {
    ...layout,
    csp,
    ...(layout.preferences && { preferences: { ...layout.preferences } }),
  };
}

/**
 * Returns the cache key. For a signed-in user it includes a SHA-256 hash of the
 * token, so each user gets their own entry. The hash is used instead of the token
 * itself, so the cache does not keep access tokens in memory after the request.
 * Returns `undefined` when the runtime cannot hash, for example a browser page that
 * is not served over HTTPS. The signed-in layout is then not cached.
 */
async function cacheKey(url: string, token?: string): Promise<string | undefined> {
  if (!token) return url;
  if (!globalThis.crypto?.subtle) return undefined;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${url} ${hash}`;
}

/**
 * Returns how many milliseconds the response may be used without asking again,
 * from the `max-age` in its `Cache-Control` header. Returns 0 if there is no
 * `max-age` or the header says `no-store`.
 */
function freshLifetimeMs(res: Response): number {
  const cacheControl = res.headers.get("Cache-Control") ?? "";
  if (/no-store/i.test(cacheControl)) return 0;
  const maxAge = /max-age=(\d+)/i.exec(cacheControl)?.[1];
  return maxAge ? Number(maxAge) * 1_000 : 0;
}

/**
 * Returns the query string for the SSR endpoint. An array repeats the key
 * (`list=a&list=b`), because that is how the service reads lists. `undefined`
 * values are left out so they are not sent as the string "undefined". If no
 * values are left, it returns an empty string without `?`.
 */
function buildQueryString(params?: FetchUniformenParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) search.append(key, String(item));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/**
 * Returns the known language and colour mode in `value`. Returns `undefined` when `value`
 * is not an object or has neither a known language nor a known colour mode.
 */
function parsePreferences(value: unknown): UniformenPreferences | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const fields: Record<string, unknown> = Object.fromEntries(Object.entries(value));
  const { locale, colorMode } = fields;
  const preferences: UniformenPreferences = {
    ...(isLocale(locale) && { locale }),
    ...(isColorMode(colorMode) && { colorMode }),
  };
  return Object.keys(preferences).length > 0 ? preferences : undefined;
}

/**
 * Returns the layout from a response body. The body comes from the network, so a
 * field can be missing or have the wrong type. Such a text or `csp` field gets an
 * empty value. `locale` and `preferences` are left out when they have no known
 * value, so a new language or colour mode in the service never makes the call fail.
 * Returns `null` if the body is not an object.
 */
function parseLayout(body: unknown): UniformenLayout | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const fields: Record<string, unknown> = Object.fromEntries(Object.entries(body));
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const csp: Record<string, string[]> = {};
  const cspField = fields["csp"];
  if (typeof cspField === "object" && cspField !== null) {
    for (const [directive, sources] of Object.entries(cspField)) {
      if (Array.isArray(sources)) {
        csp[directive] = sources.filter((source) => typeof source === "string");
      }
    }
  }
  const locale = fields["locale"];
  const preferences = parsePreferences(fields["preferences"]);
  return {
    headerHtml: text(fields["headerHtml"]),
    headAssets: text(fields["headAssets"]),
    scripts: text(fields["scripts"]),
    csp,
    ...(isLocale(locale) && { locale }),
    ...(preferences && { preferences }),
  };
}

/**
 * Fetches the layout and returns it with its fresh lifetime. Tries once more if the
 * request fails with a network error or a 5xx status and the time budget is not
 * used up. A 4xx status means the request is wrong, so it is not retried.
 */
async function fetchLayout(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<{ layout: UniformenLayout; freshMs: number } | null> {
  const signal = AbortSignal.timeout(timeoutMs);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { headers, signal });
      if (!res.ok) {
        // Cancel the unread body, so the connection is released at once.
        await res.body?.cancel().catch(() => {});
        console.error(`Uniformen layout request failed with status ${res.status}`);
        if (res.status < 500) return null;
        continue;
      }
      let body: unknown;
      try {
        body = await res.json();
      } catch (e) {
        if (signal.aborted) throw e;
        // A body that is not JSON comes back the same on a retry, so do not retry.
        console.error("Uniformen layout response is not valid JSON", e);
        return null;
      }
      const layout = parseLayout(body);
      if (!layout) console.error("Uniformen layout response is not an object");
      return layout && { layout, freshMs: freshLifetimeMs(res) };
    } catch (e) {
      // Log a timeout with its own message. It usually means the service is
      // unhealthy, and a generic network error would point the reader to the wrong cause.
      if (signal.aborted) {
        console.error(`Uniformen layout request timed out after ${timeoutMs}ms`);
        return null;
      }
      console.error("Failed to fetch Uniformen layout", e);
    }
  }
  return null;
}

export type FetchUniformenLayoutProps = {
  /** The signed-in user's Auth0 access token. It is sent as a bearer token, and the top bar then shows the user. Leave it out for an anonymous top bar. */
  token?: string;
  /**
   * The portal application that calls Uniformen, usually the same value as
   * `params.app`. It is sent in the `X-Uniformen-Consumer` header and is only used
   * for statistics about which apps call the service. It does not change the layout.
   */
  consumerApp?: NonNullable<FetchUniformenParams["app"]>;
  /** The Uniformen environment to fetch the layout from. The default is `production`. */
  environment?: Environment;
  /** The query parameters for the layout. See `FetchUniformenParams`. */
  params?: FetchUniformenParams;
  /** How many milliseconds to wait for the service, retry included, before the call gives up. The default is 1000. */
  timeoutMs?: number;
};

/**
 * Fetches the header, head assets, scripts and CSP sources from Uniformen, and the
 * language the header uses. For a signed-in user who has saved a language or a
 * colour mode, the layout also has `preferences`.
 *
 * An anonymous layout is cached in memory for as long as the service's
 * `Cache-Control` header allows. A signed-in layout is always fetched. If the fetch
 * fails, the call returns the last layout it got for the same options and token, if
 * there is one. Otherwise it returns `null`.
 */
export async function fetchUniformenLayout({
  consumerApp,
  environment = "production",
  params,
  token,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: FetchUniformenLayoutProps = {}): Promise<UniformenLayout | null> {
  const url = `${ENVIRONMENT_HOSTNAMES[environment]}/ssr${buildQueryString(params)}`;
  const headers: Record<string, string> = { ...CLIENT_HEADER };
  if (consumerApp) headers["X-Uniformen-Consumer"] = consumerApp;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  // If hashing fails, the call goes on without the cache.
  const key = await cacheKey(url, token).catch(() => undefined);
  const signedIn = Boolean(token);
  const cached = key === undefined ? undefined : readCache(key, signedIn);
  if (cached && cached.freshUntil > Date.now()) return copyLayout(cached.layout);

  let pending = key === undefined ? undefined : inFlight.get(key);
  if (!pending) {
    const request = fetchAndCache(url, headers, timeoutMs, key, signedIn);
    if (key !== undefined) {
      inFlight.set(key, request);
      // Only remove this request. After a clear, the key can belong to a newer one.
      const remove = () => {
        if (inFlight.get(key) === request) inFlight.delete(key);
      };
      void request.then(remove, remove);
    }
    pending = request;
  }

  const layout = await pending;
  if (layout) return copyLayout(layout);
  if (cached) console.warn("Using a cached Uniformen layout because the fetch failed");
  return cached ? copyLayout(cached.layout) : null;
}

/**
 * Fetches the layout and writes it to the cache under `key`. Returns `null` if the
 * fetch fails or takes longer than `timeoutMs` plus `DEADLINE_MARGIN_MS`. When `key`
 * is `undefined`, the layout is not cached. It never throws, because other calls can
 * wait for the same promise.
 */
async function fetchAndCache(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  key: string | undefined,
  signedIn: boolean,
): Promise<UniformenLayout | null> {
  const startGeneration = cacheGeneration();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs + DEADLINE_MARGIN_MS);
    });
    // `AbortSignal.timeout` throws for a `timeoutMs` such as `NaN` or -1. The catch
    // below turns that into `null`.
    const result = await Promise.race([fetchLayout(url, headers, timeoutMs), deadline]);
    if (!result) return null;
    if (key !== undefined) {
      // A signed-in layout gets no fresh lifetime, so it is only used when a later
      // fetch fails.
      const freshMs = signedIn ? 0 : result.freshMs;
      writeCache(key, signedIn, result.layout, freshMs, startGeneration);
    }
    return result.layout;
  } catch (e) {
    console.error("Failed to fetch Uniformen layout", e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
