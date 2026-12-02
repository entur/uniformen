import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { app } from "../index";
import { signInternalToken, signPartnerToken } from "../test/authTestKeys";
import {
  machineTokenMock,
  notificationDeleteMock,
  sporaiMock,
  userInfoMock,
} from "../test/authTestSetup";
import { aiAgentFlag } from "../ssr/ssr";

const dismiss = (id: string, token?: string) =>
  app.request(`/actions/notifications/${id}/dismiss`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

const ask = (body: unknown, token?: string) =>
  app.request("/actions/chat", {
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
});

afterEach(() => {
  aiAgentFlag.client = originalFlag;
  aiAgentFlag.cache.clear();
  aiAgentFlag.inFlight.clear();
});

describe("POST /actions/notifications/{id}/dismiss", () => {
  test("deletes the notification with the user's own token", async () => {
    const token = await signPartnerToken();
    let sentAuthorization: string | null | undefined;
    notificationDeleteMock.respond = (req) => {
      sentAuthorization = req.headers.get("Authorization");
      return new Response(null, { status: 204 });
    };

    const res = await dismiss("123", token);

    expect(res.status).toBe(204);
    expect(notificationDeleteMock.ids).toEqual(["123"]);
    expect(sentAuthorization).toBe(`Bearer ${token}`);
    expect(machineTokenMock.calls).toBe(0);
  });

  test("is not stored by caches", async () => {
    const res = await dismiss("123", await signInternalToken());
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  test("a notification that is already gone counts as dismissed", async () => {
    notificationDeleteMock.respond = () => new Response(null, { status: 404 });
    expect((await dismiss("123", await signInternalToken())).status).toBe(204);
  });

  test("needs a token", async () => {
    const res = await dismiss("123");
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("rejects an invalid token", async () => {
    const res = await dismiss("123", await signInternalToken({ aud: "someone-else" }));
    expect(res.status).toBe(401);
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("rejects an id that is not a number", async () => {
    const res = await dismiss("1%2F..%2Fother", await signInternalToken());
    expect(res.status).toBe(400);
    expect(notificationDeleteMock.ids).toBeEmpty();
  });

  test("answers 502 without the notification center's body when the delete fails", async () => {
    notificationDeleteMock.respond = () => Response.json({ secret: "details" }, { status: 403 });

    const res = await dismiss("123", await signInternalToken());

    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("details");
  });

  test("has no CORS headers, because only the app's server calls it", async () => {
    const res = await app.request("/actions/notifications/123/dismiss", {
      method: "POST",
      headers: {
        Origin: "https://app.dev.entur.no",
        Authorization: `Bearer ${await signInternalToken()}`,
      },
    });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("POST /actions/chat", () => {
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
});
