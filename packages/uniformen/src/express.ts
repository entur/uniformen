import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { createUniformenProxy, type UniformenProxyOptions } from "./proxy.js";

export type UniformenExpressProxyOptions<Req extends IncomingMessage> = Omit<
  UniformenProxyOptions,
  "getAccessToken"
> & {
  /**
   * Returns the signed-in user's access token for the request, for example from
   * `req.session`. Return `undefined` when no user is signed in.
   */
  getAccessToken: (req: Req) => string | null | undefined | Promise<string | null | undefined>;
};

/**
 * Returns an Express handler for requests from the Uniformen top bar. It works like
 * `createUniformenProxy` from `@entur/uniformen/proxy`, and needs no Express
 * package of its own.
 *
 * Mount it on every method with `app.all`, before `express.json()` and other body
 * parsers. The handler reads the request body itself, and a parser that runs first
 * leaves nothing to read.
 *
 *   app.all(
 *     "/uniformen/api/*splat",
 *     createUniformenExpressProxy({ getAccessToken: (req: Request) => req.session.accessToken }),
 *   );
 */
export function createUniformenExpressProxy<Req extends IncomingMessage = IncomingMessage>(
  options: UniformenExpressProxyOptions<Req>,
) {
  const { getAccessToken, ...proxyOptions } = options;
  const proxy = createUniformenProxy<Req>({
    ...proxyOptions,
    getAccessToken: (_request, req) => getAccessToken(req),
  });

  return async (req: Req, res: ServerResponse, next: (error?: unknown) => void): Promise<void> => {
    if (req.readableEnded) {
      next(
        new Error(
          "createUniformenExpressProxy: the request body was already read. Mount it before express.json() and other body parsers.",
        ),
      );
      return;
    }

    // Stop the call to Uniformen when the browser goes away.
    const abort = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) abort.abort();
    });

    try {
      const response = await proxy(toRequest(req, abort.signal), req);
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      if (!response.body) {
        res.end();
        return;
      }
      // Send each part as it arrives, so an answer that comes in parts is not held back.
      res.flushHeaders();
      await pipeline(response.body, res);
    } catch (error) {
      if (res.headersSent) res.destroy(error instanceof Error ? error : undefined);
      else next(error);
    }
  };
}

/**
 * Returns a Fetch `Request` for a Node request. The proxy only reads the path and the
 * query string, so the host in the URL does not matter. `originalUrl` is Express' full
 * path with the query string, also inside a router.
 */
function toRequest(req: IncomingMessage & { originalUrl?: string }, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const method = req.method ?? "GET";
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal };
  if (method !== "GET" && method !== "HEAD") {
    const chunks = req[Symbol.asyncIterator]();
    init.body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: () => void req.destroy(),
    });
    // Node needs this to use a stream as the body.
    init.duplex = "half";
  }
  return new Request(new URL(req.originalUrl ?? req.url ?? "/", "http://localhost"), init);
}
