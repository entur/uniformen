/// <reference lib="dom" />

/**
 * Returns the URL and options for a request from the top bar to `path` through the
 * app's proxy. Returns `undefined` when the page has no top bar with a `proxyUrl`.
 * The handlers get this function as an argument, because each handler is sent to
 * the browser as source text and cannot import it.
 *
 * It looks up `proxyUrl` in the whole page, not from the clicked element, so it also
 * works for controls that are rendered outside the header, such as a dialog.
 */
export type ProxyRequest = typeof proxyRequest;

export default function proxyRequest(
  path: string,
  init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {},
): { url: string; init: RequestInit } | undefined {
  let proxyUrl = document
    .querySelector("[data-uniformen-proxy-url]")
    ?.getAttribute("data-uniformen-proxy-url");
  if (!proxyUrl) return undefined;
  // A loop and not a regular expression. The value comes from the page, and a
  // regular expression can be slow on a long run of slashes.
  while (proxyUrl.endsWith("/")) proxyUrl = proxyUrl.slice(0, -1);
  return {
    url: `${proxyUrl}${path}`,
    init: {
      ...init,
      // The app's session cookie is the credential. The app's server adds the token.
      credentials: "same-origin",
      // The app's server rejects requests without this header. A plain form on
      // another site cannot send it.
      headers: { ...init.headers, "X-Uniformen": "1" },
    },
  };
}
