import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { app } from "../index";
import { signInternalToken, signPartnerToken } from "../test/authTestKeys";
import {
  machineTokenMock,
  notificationDeleteMock,
  notificationMock,
  partnerTokenMock,
  sporaiMock,
  userInfoMock,
  userMetadataMock,
} from "../test/authTestSetup";
import { aiAgentFlag } from "../ssr/ssr";
import { notificationService } from "../auth/notifications";
import { JwksUnavailableError } from "../auth/validateJwt";
import { LOCALE_CLAIM, COLOR_MODE_CLAIM } from "../auth/preferences";
import { userInfoService } from "../auth/userInfo";
import { validateJwt } from "../auth/validateJwt";
import { apiRoutes, createRequireUser, preferencesRateLimit } from "./apiRoutes";
import { OpenAPIHono } from "@hono/zod-openapi";

const read = (id: string, token?: string) =>
  app.request(`/api/notifications/${id}/read`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

const savePreferences = (body: unknown, token?: string, server = app) =>
  server.request("/api/preferences", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const ask = (body: unknown, token?: string) =>
  app.request("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

/** Turns the `ai-agent` flag on or off for every user. */
function flag(on: boolean) {
  const getFeatureFlagResult = mock(async () => ({ enabled: on }));
  // The cast is needed because the real method returns a richer type.
  aiAgentFlag.client = { getFeatureFlagResult } as unknown as typeof aiAgentFlag.client;
}

const originalFlag = aiAgentFlag.client;

beforeEach(() => {
  notificationDeleteMock.reset();
  userInfoMock.reset();
  machineTokenMock.reset();
  sporaiMock.reset();
  partnerTokenMock.reset();
  userMetadataMock.reset();
  preferencesRateLimit.clear();
});

afterEach(() => {
  aiAgentFlag.client = originalFlag;
  aiAgentFlag.cache.clear();
  aiAgentFlag.inFlight.clear();
});

describe("POST /api/notifications/{id}/read", () => {
  test("deletes the notification with the user's own token, until the notification center can mark it as read", async () => {
    const token = await signPartnerToken();
    let sentAuthorization: string | null | undefined;
    notificationDeleteMock.respond = (req) => {
      sentAuthorization = req.headers.get("Authorization");
      return new Response(null, { status: 204 });
    };

    const res = await read("123", token);

    expect(res.status).toBe(204);
    expect(notificationDeleteMock.ids).toEqual(["123"]);
    expect(sentAuthorization).toBe(`Bearer ${token}`);
    expect(machineTokenMock.calls).toBe(0);
  });

  test("is not stored by caches", async () => {
    const res = await read("123", await signInternalToken());
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  test("a notification that is already gone counts as read", async () => {
    notificationDeleteMock.respond = () => new Response(null, { status: 404 });
    expect((await read("123", await signInternalToken())).status).toBe(204);
  });

  test("needs a token", async () => {
    const res = await read("123");
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("rejects an invalid token", async () => {
    const res = await read("123", await signInternalToken({ aud: "someone-else" }));
    expect(res.status).toBe(401);
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("rejects an id that is not a number", async () => {
    const res = await read("1%2F..%2Fother", await signInternalToken());
    expect(res.status).toBe(400);
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("answers 401 when the notification center does not accept the token", async () => {
    notificationDeleteMock.respond = () => new Response(null, { status: 401 });
    expect((await read("123", await signInternalToken())).status).toBe(401);
  });

  test("clears the user's cached notifications, so the next bar shows the change", async () => {
    const token = await signInternalToken({ sub: "auth0|read-cache" });
    notificationMock.reset();
    await notificationService.getNotifications("internal", token, "auth0|read-cache");
    await notificationService.getNotifications("internal", token, "auth0|read-cache");
    expect(notificationMock.calls).toBe(1);

    expect((await read("123", token)).status).toBe(204);
    await notificationService.getNotifications("internal", token, "auth0|read-cache");

    expect(notificationMock.calls).toBe(2);
  });

  test("answers 502 without the notification center's body when the delete fails", async () => {
    notificationDeleteMock.respond = () => Response.json({ secret: "details" }, { status: 403 });

    const res = await read("123", await signInternalToken());

    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("details");
  });

  test("has no CORS headers, because only the app's server calls it", async () => {
    const res = await app.request("/api/notifications/123/read", {
      method: "POST",
      headers: {
        Origin: "https://app.dev.entur.no",
        Authorization: `Bearer ${await signInternalToken()}`,
      },
    });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("PATCH /api/preferences", () => {
  test("saves the language and colour mode in the user's user_metadata", async () => {
    const token = await signPartnerToken({ sub: "auth0|user-1" });

    const res = await savePreferences({ locale: "en-GB", colorMode: "dark" }, token);

    expect(res.status).toBe(204);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(userMetadataMock.requests).toEqual([
      {
        userId: "auth0|user-1",
        authorization: "Bearer management-token",
        body: { user_metadata: { locale: "en-GB", color_mode: "dark" } },
      },
    ]);
  });

  test("sends only the values in the body, so the others keep their saved value", async () => {
    await savePreferences({ colorMode: "system" }, await signPartnerToken());

    expect(userMetadataMock.requests.map((r) => r.body)).toEqual([
      { user_metadata: { color_mode: "system" } },
    ]);
  });

  test("needs a token", async () => {
    expect((await savePreferences({ colorMode: "dark" })).status).toBe(401);
    expect(userMetadataMock.requests).toBeEmpty();
  });

  test("refuses a token from the internal tenant, which has no users", async () => {
    const res = await savePreferences({ colorMode: "dark" }, await signInternalToken());
    expect(res.status).toBe(403);
    expect(userMetadataMock.requests).toBeEmpty();
  });

  test("refuses a machine token", async () => {
    const token = await signPartnerToken({ sub: "abc123@clients" });
    expect((await savePreferences({ colorMode: "dark" }, token)).status).toBe(403);
    expect(userMetadataMock.requests).toBeEmpty();
  });

  test.each([
    ["an unknown locale", { locale: "de-DE" }],
    ["an unknown colour mode", { colorMode: "pink" }],
    ["the old name for `system`", { colorMode: "auto" }],
    ["an empty body", {}],
    ["another user's id", { colorMode: "dark", sub: "auth0|other" }],
    ["other user_metadata", { colorMode: "dark", user_metadata: { admin: true } }],
    ["a body that is not JSON", "colorMode=dark"],
  ])("refuses %s", async (_name, body) => {
    const res = await savePreferences(body, await signPartnerToken());
    expect(res.status).toBe(400);
    expect(userMetadataMock.requests).toBeEmpty();
  });

  test("answers 502 without Auth0's body when Auth0 does not save it", async () => {
    userMetadataMock.respond = () => Response.json({ email: "secret" }, { status: 429 });

    const res = await savePreferences({ colorMode: "dark" }, await signPartnerToken());

    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret");
  });

  test("answers 429 when one user saves too often, without calling Auth0", async () => {
    const token = await signPartnerToken({ sub: "auth0|busy" });
    for (let i = 0; i < 10; i++) {
      expect((await savePreferences({ colorMode: "dark" }, token)).status).toBe(204);
    }

    const res = await savePreferences({ colorMode: "dark" }, token);

    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(userMetadataMock.requests).toHaveLength(10);
    const other = await signPartnerToken({ sub: "auth0|calm" });
    expect((await savePreferences({ colorMode: "dark" }, other)).status).toBe(204);
  });

  test("answers 503 when the Management API client is not configured", async () => {
    const server = new OpenAPIHono();
    apiRoutes(server, undefined, createRequireUser(validateJwt), null);

    const res = await savePreferences({ colorMode: "dark" }, await signPartnerToken(), server);

    expect(res.status).toBe(503);
    expect(userMetadataMock.requests).toBeEmpty();
  });

  test("updates the user's cached userinfo, so the next bar has the new values", async () => {
    userInfoMock.respond = () =>
      Response.json({
        sub: "auth0|pref-cache",
        [LOCALE_CLAIM]: "nb-NO",
        [COLOR_MODE_CLAIM]: "light",
      });
    const token = await signPartnerToken({ sub: "auth0|pref-cache" });
    await userInfoService.getUserInfo("partner", token, "auth0|pref-cache");

    expect((await savePreferences({ colorMode: "dark" }, token)).status).toBe(204);
    const info = await userInfoService.getUserInfo("partner", token, "auth0|pref-cache");

    expect(info?.[COLOR_MODE_CLAIM]).toBe("dark");
    expect(info?.[LOCALE_CLAIM]).toBe("nb-NO");
    expect(userInfoMock.calls).toBe(1);
  });

  test("removes a failed userinfo lookup, so the next bar fetches it again", async () => {
    userInfoMock.respond = () => new Response("server error", { status: 500 });
    const token = await signPartnerToken({ sub: "auth0|pref-failed" });
    expect(
      await userInfoService.getUserInfo("partner", token, "auth0|pref-failed"),
    ).toBeUndefined();

    expect((await savePreferences({ colorMode: "dark" }, token)).status).toBe(204);
    userInfoMock.respond = () => Response.json({ sub: "auth0|pref-failed", name: "Ada" });
    const info = await userInfoService.getUserInfo("partner", token, "auth0|pref-failed");

    expect(info?.name).toBe("Ada");
    expect(userInfoMock.calls).toBe(2);
  });
});

describe("/api/*", () => {
  test("rejects a body larger than 8 KiB on every route", async () => {
    const res = await app.request("/api/notifications/123/read", {
      method: "POST",
      headers: { Authorization: `Bearer ${await signInternalToken()}` },
      body: "x".repeat(8 * 1024 + 1),
    });
    expect(res.status).toBe(413);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("checks the token before the body size", async () => {
    const res = await app.request("/api/notifications/123/read", {
      method: "POST",
      body: "x".repeat(8 * 1024 + 1),
    });
    expect(res.status).toBe(401);
  });
});

describe("POST /api/chat", () => {
  test("answers a signed-in user who has the flag", async () => {
    flag(true);

    const res = await ask({ query: "Hva er en rolle?" }, await signInternalToken());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { reply: string; sessionId: string };
    expect(body.reply).toBe("svar");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  test("needs a token", async () => {
    flag(true);
    expect((await ask({ query: "Hei" })).status).toBe(401);
    expect(sporaiMock.calls).toBe(0);
  });

  test("refuses a user without the flag", async () => {
    flag(false);
    const res = await ask({ query: "Hei" }, await signInternalToken());
    expect(res.status).toBe(403);
    expect(sporaiMock.calls).toBe(0);
  });

  test("refuses a token without a profile, such as a machine token", async () => {
    flag(true);
    userInfoMock.respond = () => new Response("Unauthorized", { status: 401 });

    const res = await ask({ query: "Hei" }, await signInternalToken({ sub: "other|client" }));

    expect(res.status).toBe(403);
    expect(sporaiMock.calls).toBe(0);
  });

  test("refuses a session that belongs to another user", async () => {
    flag(true);
    const first = await ask({ query: "Hei" }, await signInternalToken({ sub: "auth0|a" }));
    const { sessionId } = (await first.json()) as { sessionId: string };

    const res = await ask({ query: "Hei", sessionId }, await signInternalToken({ sub: "auth0|b" }));

    expect(res.status).toBe(404);
    expect(sporaiMock.calls).toBe(1);
  });
});

describe("createRequireUser", () => {
  test("answers 503 when the keys to check the token cannot be fetched", async () => {
    const server = new OpenAPIHono();
    server.use(
      "*",
      createRequireUser(async () => {
        throw new JwksUnavailableError("down");
      }),
    );
    server.get("/", (c) => c.text("ok"));

    const res = await server.request("/");

    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
  });
});
