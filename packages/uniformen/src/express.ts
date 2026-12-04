import type { IncomingMessage, ServerResponse } from "node:http";
import { once } from "node:events";
import { handleUniformenAction, type HandleUniformenActionOptions } from "./server.js";

export type UniformenExpressOptions<Req extends IncomingMessage> = Omit<
  HandleUniformenActionOptions,
  "accessToken"
> & {
  /**
   * Returns the signed-in user's access token for the request, for example from
   * `req.session`. Return `undefined` when no user is signed in.
   */
  getAccessToken: (req: Req) => string | null | undefined | Promise<string | null | undefined>;
};

/**
 * Returns an Express handler for actions from the Uniformen top bar. It works like
 * `handleUniformenAction` from `@entur/uniformen/server`, and needs no Express
 * package of its own.
 *
 * Mount it before `express.json()` and other body parsers. The handler reads the
 * request body itself, and a parser that runs first leaves nothing to read.
 *
 *   app.post(
 *     "/uniformen/actions/*splat",
 *     uniformenExpress({ getAccessToken: (req: Request) => req.session.accessToken }),
 *   );
 */
export function uniformenExpress<Req extends IncomingMessage = IncomingMessage>(
  options: UniformenExpressOptions<Req>,
) {
  const { getAccessToken, ...handlerOptions } = options;

  return async (req: Req, res: ServerResponse, next: (error?: unknown) => void): Promise<void> => {
    try {
      await handle(req, res);
    } catch (error) {
      if (res.headersSent) res.destroy(error instanceof Error ? error : undefined);
      else next(error);
    }
  };

  async function handle(req: Req, res: ServerResponse): Promise<void> {
    if (req.readableEnded) {
      throw new Error(
        "uniformenExpress: the request body was already read. Mount it before express.json() and other body parsers.",
      );
    }

    // Stop the call to Uniformen when the browser goes away.
    const abort = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) abort.abort();
    });

    const response = await handleUniformenAction(toRequest(req, abort.signal), {
      ...handlerOptions,
      accessToken: await getAccessToken(req),
    });

    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (!response.body) {
      res.end();
      return;
    }
    // Send each part as it arrives, so a reply that comes in parts is not held back.
    res.flushHeaders();
    for await (const chunk of response.body) {
      if (!res.write(chunk)) await once(res, "drain");
    }
    res.end();
  }
}

/**
 * Returns a Fetch `Request` for a Node request. The handler only reads the path, so
 * the host in the URL does not matter. `originalUrl` is Express' full path, also
 * inside a router.
 */
function toRequest(req: IncomingMessage & { originalUrl?: string }, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const method = req.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal };
  if (hasBody) {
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
