import { beforeEach, expect, test } from "bun:test";
import { partnerTokenMock, userMetadataMock } from "../test/authTestSetup";
import { MachineTokenProvider } from "./machineToken";
import { UserMetadataService } from "./userMetadata";

const apiBaseUri = process.env["AUTH0_PARTNER_MANAGEMENT_API"] as string;

/** A service with its own token cache, so one test's token cannot reach another. */
const service = (tokens?: ConstructorParameters<typeof UserMetadataService>[0]["tokens"]) =>
  new UserMetadataService({
    // Without the trailing slash, to check that the users path is still added.
    apiBaseUri: apiBaseUri.replace(/\/$/, ""),
    tokens:
      tokens ??
      new MachineTokenProvider({
        tokenUri: process.env["AUTH0_PARTNER_TOKEN_URI"] as string,
        clientId: "id",
        clientSecret: "secret",
        audience: apiBaseUri,
      }),
  });

beforeEach(() => {
  partnerTokenMock.reset();
  userMetadataMock.reset();
});

test("sends the preferences as user_metadata with the machine token", async () => {
  expect(await service().update("auth0|abc", { entur_locale: "en-GB" })).toBe("ok");

  expect(userMetadataMock.requests).toEqual([
    {
      userId: "auth0|abc",
      authorization: "Bearer management-token",
      body: { user_metadata: { entur_locale: "en-GB" } },
    },
  ]);
});

test("encodes the user id, so it cannot change the path", async () => {
  await service().update("auth0|../../clients", { entur_theme: "dark" });

  expect(userMetadataMock.requests.map((r) => r.userId)).toEqual(["auth0|../../clients"]);
});

test("gets a new token and tries once more when Auth0 answers 401", async () => {
  let calls = 0;
  userMetadataMock.respond = () =>
    ++calls === 1 ? new Response(null, { status: 401 }) : Response.json({});

  expect(await service().update("auth0|abc", { entur_theme: "auto" })).toBe("ok");
  expect(partnerTokenMock.calls).toBe(2);
  expect(userMetadataMock.requests).toHaveLength(2);
});

test("fails after two 401 answers", async () => {
  userMetadataMock.respond = () => new Response(null, { status: 401 });

  expect(await service().update("auth0|abc", { entur_theme: "auto" })).toBe("failed");
  expect(userMetadataMock.requests).toHaveLength(2);
});

test("fails without retrying on other errors", async () => {
  userMetadataMock.respond = () => new Response(null, { status: 429 });

  expect(await service().update("auth0|abc", { entur_theme: "light" })).toBe("failed");
  expect(userMetadataMock.requests).toHaveLength(1);
});

test("fails without calling Auth0 when there is no machine token", async () => {
  const tokens = { getToken: async () => undefined, clear: () => {} };

  expect(await service(tokens).update("auth0|abc", { entur_theme: "light" })).toBe("failed");
  expect(userMetadataMock.requests).toBeEmpty();
});
