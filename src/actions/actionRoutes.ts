import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { JwksUnavailableError, validateJwt } from "../auth/validateJwt";
import { notificationService } from "../auth/notifications";
import { deleteNotificationWithToken } from "../auth/notificationsProxy";
import { userInfoService } from "../auth/userInfo";
import { addChatRoute, type ChatProxyConfig } from "../chat/chatProxy";
import { problem, problemResponse } from "../http/problem";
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

const readNotificationRoute = createRoute({
  method: "post",
  path: "/actions/notifications/{id}/read",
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
        "The notification is marked as read. Until the notification center can mark notifications as read, uniformen deletes it instead. A notification that is already gone counts as read.",
    },
    400: problemResponse("The id is not a number."),
    401: {
      content: { "text/plain": { schema: z.string() } },
      description:
        "The access token is missing, invalid or expired, or the notification center did not accept it.",
    },
    502: problemResponse("The notification center did not mark the notification as read."),
    503: problemResponse("The keys to check the access token could not be fetched."),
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
    readNotificationRoute,
    async (c) => {
      const { id } = c.req.valid("param");
      // `requireUser` has set the token.
      const result = await deleteNotificationWithToken(c.get("authToken")!, id);
      // The token can expire between our check and the notification center's check.
      if (result === 401) return c.text("Unauthorized", 401);
      // Do not pass the notification center's response on to the browser.
      if (result !== "ok") return problem(c, 502, "Bad Gateway");
      const tenant = c.get("authTenant");
      const sub = c.get("jwtPayload")?.sub;
      if (tenant && sub) notificationService.forget(tenant, sub);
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
