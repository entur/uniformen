import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { JwksUnavailableError, validateJwt } from "../auth/validateJwt";
import { deleteNotificationWithToken } from "../auth/notificationsProxy";
import { userInfoService } from "../auth/userInfo";
import { addChatRoute, problem, type ChatProxyConfig } from "../chat/chatProxy";
import { aiAgentFlag } from "../ssr/ssr";

/**
 * Returns middleware that only lets a request through when it has a valid access
 * token. It answers 401 for a missing or invalid token, and 503 when the signing keys
 * cannot be fetched. On success, the same values as `validateJwt` are on the context.
 */
export function createRequireUser(validate: MiddlewareHandler) {
  return createMiddleware(async (c, next) => {
    try {
      // `validate` calls the function it gets when the token is valid. Pass one that
      // does nothing, so the errors from later middleware are not caught here.
      await validate(c, async () => {});
    } catch (error) {
      if (error instanceof JwksUnavailableError) return problem(c, 503, "Service Unavailable");
      if (error instanceof HTTPException && error.status === 401) return error.getResponse();
      throw error;
    }
    return next();
  });
}

const dismissNotificationRoute = createRoute({
  method: "post",
  path: "/actions/notifications/{id}/dismiss",
  security: [{ Bearer: [] }],
  request: {
    params: z.object({
      id: z
        .string()
        .regex(/^\d{1,19}$/)
        .openapi({ description: "The id of the notification." }),
    }),
  },
  responses: {
    204: {
      description:
        "The notification is deleted, or it was already gone. The notification center also answers like this for an id that belongs to another user, but then it deletes nothing.",
    },
    400: {
      content: {
        "application/problem+json": {
          schema: z.object({ title: z.string(), status: z.number() }),
        },
      },
      description: "The id is not a number.",
    },
    401: {
      content: { "text/plain": { schema: z.string() } },
      description: "The access token is missing, invalid or expired.",
    },
    502: {
      content: {
        "application/problem+json": {
          schema: z.object({ title: z.string(), status: z.number() }),
        },
      },
      description: "The notification center did not delete the notification.",
    },
    503: {
      content: {
        "application/problem+json": {
          schema: z.object({ title: z.string(), status: z.number() }),
        },
      },
      description: "The keys to check the access token could not be fetched.",
    },
  },
});

/**
 * Adds the routes under `/actions/`. The browser calls them through the app's own
 * server, which adds the user's access token. Every route needs a valid token, and
 * there is no CORS, because a browser never calls them directly.
 */
export function actionRoutes(
  server: OpenAPIHono,
  chatConfig: ChatProxyConfig | undefined,
  requireUser: MiddlewareHandler = createRequireUser(validateJwt),
): void {
  server.use(
    "/actions/*",
    async (c, next) => {
      await next();
      // The answers depend on the user, so no cache may store them.
      c.res.headers.set("Cache-Control", "no-store");
    },
    requireUser,
  );

  server.openapi(
    dismissNotificationRoute,
    async (c) => {
      const { id } = c.req.valid("param");
      // `requireUser` has set the token.
      const result = await deleteNotificationWithToken(c.get("authToken")!, id);
      // Do not pass the notification center's response on to the browser.
      if (result !== "ok") return problem(c, 502, "Bad Gateway");
      return c.body(null, 204);
    },
    (result, c) => {
      if (!result.success) return problem(c, 400, "Bad Request");
      return undefined;
    },
  );

  if (chatConfig) {
    addChatRoute(server, chatConfig, {
      path: "/actions/chat",
      security: "Bearer",
      unauthorizedDescription: "The access token is missing, invalid or expired.",
      // `requireUser` has already checked the token. Only a user with a profile and
      // the `ai-agent` feature flag may chat, the same users that `/ssr` shows the
      // chat to. A machine token has no profile.
      authenticate: createMiddleware(async (c, next) => {
        const tenant = c.get("authTenant");
        const token = c.get("authToken");
        const sub = c.get("jwtPayload")?.sub;
        if (!tenant || !token || !sub) return problem(c, 403, "Forbidden");
        const info = await userInfoService.getUserInfo(tenant, token, sub);
        if (!info || !(await aiAgentFlag.isOn(info))) return problem(c, 403, "Forbidden");
        c.set("chatUser", `${tenant}|${sub}`);
        return next();
      }),
    });
  }
}
