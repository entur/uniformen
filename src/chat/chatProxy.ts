import { createHmac, timingSafeEqual } from "node:crypto";
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { jwtVerify, SignJWT } from "jose";
import { machineToken } from "../auth/machineToken";
import { environment, type Environment } from "../config";
import { SporaiClient } from "./sporaiClient";
import { logger, logTokenRejected } from "../logging/logger";

declare module "hono" {
  interface ContextVariableMap {
    /**
     * The user who sends the question, as `tenant|sub`. Set by the chat route's
     * `authenticate` middleware.
     */
    chatUser: string;
  }
}

const CHAT_PROXY_URLS: Record<Environment, string> = {
  local: "http://localhost:4123/chat-proxy",
  dev: "https://uniformen.dev.entur.no/chat-proxy",
  staging: "https://uniformen.staging.entur.no/chat-proxy",
  production: "https://uniformen.entur.no/chat-proxy",
};

const CHAT_TOKEN_AUDIENCE = "uniformen-chat";
const CHAT_TOKEN_LIFETIME = "8h";

// The most time one question may take in total.
const CHAT_DEADLINE_MS = 35_000;

// The same pattern as sporai's. Sporai rejects any other `location` with a 400.
const LOCATION_PATTERN = /^[a-zA-Z0-9/_-]{0,100}$/;

export type ChatProxyConfig = {
  client: SporaiClient;
  key: Uint8Array;
  sessionKey: Uint8Array;
  rateLimitSecret: Uint8Array;
};

/** The chat proxy URL that the browser sends questions to, and the token it sends with them. */
export type ChatAccessToken = { url: string; token: string };

/**
 * Reads the chat settings from the environment. Returns `undefined`, and logs
 * which variables are missing, when chat cannot run. It never throws, so a
 * missing setting turns chat off instead of stopping the pod.
 */
export function loadChatProxyConfig(
  env: Record<string, string | undefined> = process.env,
): ChatProxyConfig | undefined {
  const names = ["SPORAI_URL", "MNG_AUTH0_INT_CLIENT_SECRET"] as const;
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0 || !machineToken) {
    logger.warn(`Chat is off. Missing env vars: ${missing.join(", ")}`);
    return undefined;
  }
  const clientSecret = env["MNG_AUTH0_INT_CLIENT_SECRET"]!;
  const client = new SporaiClient({ baseUrl: env["SPORAI_URL"]!, tokens: machineToken });
  // The chat token key is made from the client secret, so no new secret is needed.
  // When the client secret changes, all chat tokens stop working.
  const key = createHmac("sha256", clientSecret).update("uniformen-chat-token").digest();
  // A separate key for session ids, so a signed session id can never pass as a chat
  // token.
  const sessionKey = createHmac("sha256", clientSecret).update("uniformen-chat-session").digest();
  // Every pod has the same client secret, so every pod makes the same rate limit key
  // for the same user.
  const rateLimitSecret = createHmac("sha256", clientSecret)
    .update("uniformen-sporai-rate-limit")
    .digest();
  return { client, key, sessionKey, rateLimitSecret };
}

/**
 * Returns the `Rate-Limit-Key` header value that sporai gets for `user`. Sporai counts
 * the questions of each value, so it must be the same for one user and different for
 * each user. It does not show who the user is.
 */
export function deriveRateLimitKey(rateLimitSecret: Uint8Array, user: string): string {
  return createHmac("sha256", rateLimitSecret).update(user).digest("hex");
}

/** The chat settings for this process, or `undefined` when chat is off. */
export const chatProxyConfig = loadChatProxyConfig();

/**
 * Returns a chat token for a signed-in user and the URL the browser sends questions
 * to, or `undefined` when chat is off. `user` must identify a verified user, for
 * example `tenant|sub`. It is the token's `sub`, so only signed-in users can chat.
 */
export async function issueChatToken(
  proxyConfig: ChatProxyConfig | undefined,
  user: string,
): Promise<ChatAccessToken | undefined> {
  if (!proxyConfig) return undefined;
  const token = await new SignJWT()
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user)
    .setAudience(CHAT_TOKEN_AUDIENCE)
    .setExpirationTime(CHAT_TOKEN_LIFETIME)
    .sign(proxyConfig.key);
  return { token, url: CHAT_PROXY_URLS[environment] };
}

/**
 * Returns `origin` if a browser on that origin may call `/chat-proxy`, or `undefined`
 * if not. Allows https on subdomains of entur.org, entur.io and entur.no. In local and
 * dev, it also allows http and https on localhost and 127.0.0.1, so an app on a
 * developer's machine can use the chat in dev. This is safe because every request
 * must have a valid chat token, and CORS does not allow cookies.
 */
export function allowedOrigin(origin: string, env: Environment): string | undefined {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return undefined;
  }
  if (
    (env === "local" || env === "dev") &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    return origin;
  }
  // The leading dot stops a host like `evilentur.org` from matching.
  const entur = [".entur.org", ".entur.io", ".entur.no"].some((suffix) =>
    url.hostname.endsWith(suffix),
  );
  return url.protocol === "https:" && entur ? origin : undefined;
}

const problemResponse = (description: string) => ({
  content: {
    "application/problem+json": {
      schema: z.object({ title: z.string(), status: z.number() }),
    },
  },
  description,
});

/**
 * Returns the session id that the browser gets: the sporai session id and a
 * signature, separated by a dot. Only `user` can use it.
 */
export function signSessionId(sessionKey: Uint8Array, user: string, sessionId: string): string {
  const signature = createHmac("sha256", sessionKey)
    .update(JSON.stringify([user, sessionId]))
    .digest("base64url");
  return `${sessionId}.${signature}`;
}

/**
 * Returns the sporai session id in `signed` if the signature is valid for `user`, or
 * `undefined` if not. This stops one user from using another user's session.
 */
function verifySessionId(sessionKey: Uint8Array, user: string, signed: string): string | undefined {
  const dot = signed.lastIndexOf(".");
  if (dot < 0) return undefined;
  const sessionId = signed.slice(0, dot);
  const given = Buffer.from(signed);
  const expected = Buffer.from(signSessionId(sessionKey, user, sessionId));
  // `timingSafeEqual` throws for buffers of different length, so check that first.
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? sessionId
    : undefined;
}

/** Returns an RFC 9457 problem response with only `title` and `status`. */
export function problem<S extends 400 | 403 | 404 | 413 | 415 | 429 | 500 | 502 | 503>(
  c: Context,
  status: S,
  title: string,
) {
  return c.json({ title, status }, status, { "Content-Type": "application/problem+json" });
}

/** Returns the OpenAPI definition of a chat route at `path`. */
function chatRouteDefinition(path: string, security: string, unauthorized: string) {
  return createRoute({
    method: "post",
    path,
    security: [{ [security]: [] }],
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: z.object({
              query: z.string().trim().min(1).max(1000).openapi({
                description: "The user's question.",
              }),
              sessionId: z.string().max(200).optional().openapi({
                description:
                  "The session from the previous reply. Leave it out to start a new chat. It only works for the user who started the chat.",
              }),
              location: z.string().optional().openapi({
                description: "The path of the page the user is on.",
              }),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        content: {
          "application/json": {
            schema: z.object({ reply: z.string(), sessionId: z.string() }),
          },
        },
        description: "The reply, and the session to send with the next question.",
      },
      400: problemResponse("The request body is not valid."),
      401: {
        content: { "text/plain": { schema: z.string() } },
        description: unauthorized,
      },
      403: problemResponse("The user may not use the chat."),
      404: problemResponse(
        "The session belongs to another user, or sporai does not know it, for example because it expired.",
      ),
      413: problemResponse("The request body is larger than 8 KiB."),
      415: problemResponse("The `Content-Type` header is missing or is not `application/json`."),
      429: {
        ...problemResponse("Sporai says the user has sent too many questions."),
        headers: z.object({
          "Retry-After": z.string().optional().openapi({
            description:
              "The number of seconds to wait before the next question, when sporai says.",
          }),
        }),
      },
      500: problemResponse("An unexpected error happened in the proxy."),
      503: problemResponse("Sporai, or the keys to check the token, could not be reached."),
    },
  });
}

export type ChatRouteOptions = {
  path: string;
  /** The name of the OpenAPI security scheme. The caller registers it. */
  security: string;
  /** The OpenAPI description of the 401 response. */
  unauthorizedDescription: string;
  /**
   * Checks who sends the question. It sets `chatUser` and calls `next()`, or it
   * returns a response that stops the request.
   */
  authenticate: MiddlewareHandler;
  /** Middleware that runs before everything else, for example CORS. */
  before?: MiddlewareHandler[];
};

/**
 * Adds a `POST` route at `options.path` that sends a question to sporai and returns
 * the reply.
 */
export function addChatRoute(
  server: OpenAPIHono,
  proxyConfig: ChatProxyConfig,
  options: ChatRouteOptions,
): void {
  const { client, sessionKey, rateLimitSecret } = proxyConfig;

  server.use(
    options.path,
    ...(options.before ?? []),
    // Hono catches an error where it is thrown, so a try/catch around `next()` would
    // never see it. Read `c.error` after `next()` and replace the response instead.
    // This turns malformed JSON (400), a wrong Content-Type (415) and any unexpected
    // error (500) into problem responses.
    createMiddleware(async (c, next) => {
      await next();
      const error = c.error;
      if (!error) return;
      if (error instanceof HTTPException && error.status === 400) {
        c.res = problem(c, 400, "Bad Request");
      } else if (error instanceof HTTPException && error.status === 415) {
        c.res = problem(c, 415, "Unsupported Media Type");
      } else {
        c.res = problem(c, 500, "Internal Server Error");
      }
    }),
    bodyLimit({
      maxSize: 8 * 1024,
      onError: (c) => problem(c, 413, "Payload Too Large"),
    }),
    options.authenticate,
  );

  server.openapi(
    chatRouteDefinition(options.path, options.security, options.unauthorizedDescription),
    async (c) => {
      const { query, location, sessionId: signedSessionId } = c.req.valid("json");
      const user = c.get("chatUser");
      c.header("Cache-Control", "no-store");
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(CHAT_DEADLINE_MS)]);

      let sessionId: string | undefined;
      if (signedSessionId !== undefined) {
        // Stop here, before sporai is called, when the session belongs to another
        // user or the value has been changed.
        sessionId = verifySessionId(sessionKey, user, signedSessionId);
        if (!sessionId) return problem(c, 404, "Not Found");
      }

      if (sessionId === undefined) {
        const created = await client.createSession(signal);
        if (created.kind === "rateLimited") return problem(c, 429, "Too Many Requests");
        if (created.kind !== "ok") return problem(c, 503, "Service Unavailable");
        sessionId = created.sessionId;
      }

      const result = await client.chat(
        {
          sessionId,
          query,
          rateLimitKey: deriveRateLimitKey(rateLimitSecret, user),
          // Leave out a location that sporai would reject, so the question still gets a reply.
          location:
            location !== undefined && LOCATION_PATTERN.test(location) ? location : undefined,
        },
        signal,
      );
      if (result.kind === "sessionGone") return problem(c, 404, "Not Found");
      if (result.kind === "rateLimited") {
        if (result.retryAfterSeconds) c.header("Retry-After", String(result.retryAfterSeconds));
        return problem(c, 429, "Too Many Requests");
      }
      if (result.kind === "error") return problem(c, 503, "Service Unavailable");
      return c.json(
        { reply: result.reply, sessionId: signSessionId(sessionKey, user, sessionId) },
        200,
      );
    },
    // The shared app has no default hook, so the route sets its own answer for a body
    // that fails validation.
    (result, c) => {
      if (!result.success) return problem(c, 400, "Bad Request");
      return undefined;
    },
  );
}

/**
 * Adds `POST /chat-proxy`, which sends a question to sporai and returns the reply.
 * The browser calls it directly with a chat token. Does nothing when chat is off.
 */
export function chatProxyRoutes(
  server: OpenAPIHono,
  proxyConfig: ChatProxyConfig | undefined,
  env: Environment,
): void {
  if (!proxyConfig) return;
  const { key } = proxyConfig;

  server.openAPIRegistry.registerComponent("securitySchemes", "ChatToken", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
  });

  addChatRoute(server, proxyConfig, {
    path: "/chat-proxy",
    security: "ChatToken",
    unauthorizedDescription: "The chat token is missing, invalid or expired.",
    before: [
      // Put CORS first, so every response, also an error, has the CORS headers.
      // Without them, the browser hides the status from the page.
      cors({
        origin: (origin) => allowedOrigin(origin, env),
        allowMethods: ["POST"],
        allowHeaders: ["Authorization", "Content-Type"],
        // The browser only lets the page read these response headers.
        exposeHeaders: ["Retry-After"],
        maxAge: 600,
      }),
    ],
    authenticate: createMiddleware(async (c, next) => {
      const token = /^Bearer (\S+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
      try {
        if (!token) throw new Error("missing token");
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["HS256"],
          audience: CHAT_TOKEN_AUDIENCE,
          requiredClaims: ["sub", "exp"],
        });
        c.set("chatUser", payload.sub!);
      } catch (error) {
        logTokenRejected(error, { route: "chat-proxy" }, "Rejected chat token");
        return c.text("Unauthorized", 401, { "WWW-Authenticate": 'Bearer error="invalid_token"' });
      }
      return next();
    }),
  });
}
