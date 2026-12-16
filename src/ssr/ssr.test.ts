import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { notificationMock, organisationMock, userInfoMock } from "../test/authTestSetup";
import { captureLogs } from "../test/captureLogs";
import { ENTUR_ORGANISATION_ID, ORGANISATION_ID_CLAIM } from "../auth/enturOrganisation";
import { LOCALE_CLAIM, THEME_CLAIM } from "../auth/preferences";
import {
  INTERNAL_AUDIENCE,
  INTERNAL_ISSUER,
  PARTNER_AUDIENCE,
  signPartnerToken,
  signInternalToken,
} from "../test/authTestKeys";
import { shadows } from "@entur/tokens";
import { app } from "../index";
import { aiAgentFlag, chat } from "./ssr";
import { PORTAL_APPLICATION_IDS, portalApplicationName } from "../components/portalApplications";

function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

/**
 * Requests `/ssr` as a signed-in user. Each caller passes its own `sub`, because
 * userinfo is cached by `tenant|sub` for the whole test run.
 */
async function signedIn(sub: string, query = ""): Promise<{ headerHtml: string }> {
  const token = await signInternalToken({ sub });
  return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
}

/** Returns userinfo for a profile in the Entur organisation. */
const enturProfile = (extra: Record<string, unknown> = {}) => ({
  sub: "auth0|test",
  name: "Hallstein Bronskimlet",
  [ORGANISATION_ID_CLAIM]: ENTUR_ORGANISATION_ID,
  ...extra,
});

/** Works like `signedIn`, but for a user in the Entur organisation. */
async function enturSignedIn(
  sub: string,
  query = "",
): Promise<{ headerHtml: string; headAssets: string; scripts: string; csp: unknown }> {
  userInfoMock.respond = () => Response.json(enturProfile());
  const token = await signInternalToken({ sub });
  return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
}

beforeEach(() => {
  userInfoMock.reset();
  notificationMock.reset();
  organisationMock.reset();
});

const originalChat = { ...chat };
const originalFlag = { client: aiAgentFlag.client, timeoutMs: aiAgentFlag.timeoutMs };
afterEach(() => {
  Object.assign(chat, originalChat);
  aiAgentFlag.client = originalFlag.client;
  aiAgentFlag.timeoutMs = originalFlag.timeoutMs;
  aiAgentFlag.cache.clear();
  aiAgentFlag.inFlight.clear();
});

/** Returns a fake PostHog client. `answer` decides what each flag request returns. */
function fakePostHog(answer: () => Promise<{ enabled: boolean } | undefined>) {
  const getFeatureFlagResult = mock(answer);
  // The cast is needed because the real method returns a richer type.
  aiAgentFlag.client = { getFeatureFlagResult } as unknown as typeof aiAgentFlag.client;
  return getFeatureFlagResult;
}

describe("/ssr auth (optional)", () => {
  test("no token returns 200 (public) with empty user slot", async () => {
    const res = await app.request("/ssr");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });

  test("token with wrong audience is ignored, returns 200 anonymous", async () => {
    const token = await signInternalToken({ aud: "https://wrong.audience" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });

  test("token with wrong issuer is ignored, returns 200 anonymous", async () => {
    const token = await signInternalToken({ iss: "https://evil.example/" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });

  test("expired token is ignored, returns 200 anonymous", async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    const token = await signInternalToken({ exp: past, iat: past - 3600 });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });
});

describe("/ssr auth (partner tenant)", () => {
  test("valid partner token renders the userinfo name, not the sub", async () => {
    userInfoMock.respond = () => Response.json({ sub: "auth0|test", name: "Ollvar O. Kleppvold" });
    const token = await signPartnerToken({ sub: "auth0|partner123" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain('class="uniformen-top-nav__user"');
    expect(body.headerHtml).toContain("Ollvar O. Kleppvold");
    expect(body.headerHtml).not.toContain("auth0|partner123");
  });

  test("partner-issued token with internal audience is rejected (no cross-pairing)", async () => {
    const token = await signPartnerToken({ aud: INTERNAL_AUDIENCE });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });

  test("internal-issued token with partner audience is rejected (no cross-pairing)", async () => {
    const token = await signInternalToken({ aud: PARTNER_AUDIENCE });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });

  test("token signed with partner key but claiming internal issuer is rejected", async () => {
    const token = await signPartnerToken({ iss: INTERNAL_ISSUER, aud: INTERNAL_AUDIENCE });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
  });
});

describe("/ssr user in top navigation", () => {
  test("valid token renders the userinfo name, not the sub", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    const token = await signInternalToken({ sub: "auth0|abc123" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain('class="uniformen-top-nav__user"');
    expect(body.headerHtml).toContain("Hallstein Bronskimlet");
    expect(body.headerHtml).not.toContain("auth0|abc123");
  });

  test("userinfo failure renders anonymous nav, never the sub", async () => {
    userInfoMock.respond = () => new Response("server error", { status: 500 });
    const token = await signInternalToken({ sub: "auth0|fail500" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__user");
    expect(body.headerHtml).not.toContain("auth0|fail500");
  });
});

describe("/ssr user menu", () => {
  test("a user without an organisation id gets a menu, with the email under the name", async () => {
    userInfoMock.respond = () =>
      Response.json({
        sub: "auth0|test",
        name: "Hallstein Bronskimlet",
        email: "hallstein@entur.org",
      });
    // Use its own sub, because userinfo is cached by `tenant|sub` for the whole test run.
    const token = await signInternalToken({ sub: "auth0|withemail" });
    const body = await (
      await app.request("/ssr?logoutUrl=/auth/logout", { headers: bearer(token) })
    ).json();
    expect(body.headerHtml).toContain('id="uniformen-user-menu-panel"');
    expect(body.headerHtml).toContain('class="uniformen-user-menu__subtitle">hallstein@entur.org<');
    expect(organisationMock.calls).toBe(0);
    // Tests run with ENVIRONMENT=dev (see test/authTestSetup).
    expect(body.headerHtml).toContain(
      'href="https://entur-partner.dev.entur.org/permission-admin/my-profile"',
    );
    expect(body.headerHtml).toContain('href="/auth/logout"');
  });

  test("a nameless profile is labelled by its email, which is then not repeated", async () => {
    userInfoMock.respond = () => Response.json({ sub: "auth0|test", email: "navnlos@entur.org" });
    const token = await signInternalToken({ sub: "auth0|nameless" });
    const body = await (await app.request("/ssr", { headers: bearer(token) })).json();
    expect(body.headerHtml.match(/navnlos@entur\.org/g)).toHaveLength(2);
    expect(body.headerHtml).not.toContain("uniformen-user-menu__subtitle");
    expect(body.headerHtml).not.toContain("auth0|nameless");
  });

  test("a profile with neither name nor email still gets a menu", async () => {
    userInfoMock.respond = () => Response.json({ sub: "auth0|test" });
    const token = await signInternalToken({ sub: "auth0|bare" });
    const body = await (await app.request("/ssr", { headers: bearer(token) })).json();
    expect(body.headerHtml).toContain("Bruker uten navn");
    expect(body.headerHtml).not.toContain("uniformen-user-menu__subtitle");
    expect(body.headerHtml).not.toContain("auth0|bare");
  });

  test("only the user menu is hidden from PostHog autocapture", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Synne Sporløs", email: "synne@entur.org" });
    const token = await signInternalToken({ sub: "auth0|nocapture" });
    const body = await (await app.request("/ssr", { headers: bearer(token) })).json();
    const html: string = body.headerHtml;
    expect(html.match(/ph-no-capture/g)).toHaveLength(1);
    const menuStart = html.indexOf('<div class="uniformen-user-menu ph-no-capture">');
    expect(menuStart).toBeGreaterThan(-1);
    expect(html.slice(0, menuStart)).not.toContain("Synne Sporløs");
    expect(html.slice(0, menuStart)).not.toContain("synne@entur.org");
    expect(html.slice(menuStart)).toContain("Synne Sporløs");
    expect(html.slice(menuStart)).toContain("synne@entur.org");
  });

  test("anonymous requests carry no menu and no account links", async () => {
    const body = await (await app.request("/ssr")).json();
    expect(body.headerHtml).not.toContain("uniformen-user-menu");
    expect(body.headerHtml).not.toContain("/auth/logout");
  });
});

describe("/ssr organisation name", () => {
  const profile = { sub: "auth0|test", name: "Olga Organisert", email: "olga@example.org" };
  // The organisation name is cached by tenant and id for the whole test run, so each
  // test uses its own id. The id comes from userinfo, not from the access token.
  const signedInWithOrganisation = async (sub: string, organisationId: unknown, query = "") => {
    userInfoMock.respond = () =>
      Response.json({ ...profile, [ORGANISATION_ID_CLAIM]: organisationId });
    const token = await signPartnerToken({ sub });
    return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
  };

  test("the trading name from the register is the line under the name", async () => {
    const sent: { path: string; auth: string | null }[] = [];
    organisationMock.respond = (req) => {
      sent.push({ path: new URL(req.url).pathname, auth: req.headers.get("Authorization") });
      return Response.json({
        organisationId: 101,
        tradingName: "Bussring",
        legalName: "Bussring AS",
      });
    };
    const body = await signedInWithOrganisation("auth0|org-ok", 101);
    expect(body.headerHtml).toContain('class="uniformen-user-menu__subtitle">Bussring<');
    expect(body.headerHtml).not.toContain("olga@example.org");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe("/organisations/v3/organisations/101");
    expect(sent[0]?.auth).toStartWith("Bearer ");
  });

  test("the trading name is inside the part hidden from PostHog autocapture", async () => {
    organisationMock.respond = () =>
      Response.json({ organisationId: 102, tradingName: "Trikkelag" });
    const html: string = (await signedInWithOrganisation("auth0|org-capture", 102)).headerHtml;
    const menuStart = html.indexOf('<div class="uniformen-user-menu ph-no-capture">');
    expect(menuStart).toBeGreaterThan(-1);
    expect(html.slice(0, menuStart)).not.toContain("Trikkelag");
    expect(html.slice(menuStart)).toContain("Trikkelag");
  });

  test("a failed lookup shows the email instead", async () => {
    organisationMock.respond = () => new Response("nope", { status: 403 });
    const body = await signedInWithOrganisation("auth0|org-fail", 103);
    expect(body.headerHtml).toContain('class="uniformen-user-menu__subtitle">olga@example.org<');
  });

  test("a claim that is not a positive whole number is not looked up", async () => {
    for (const [index, value] of ["104", -1, 1.5, [105]].entries()) {
      const body = await signedInWithOrganisation(`auth0|org-bad-${index}`, value);
      expect(body.headerHtml).toContain('class="uniformen-user-menu__subtitle">olga@example.org<');
    }
    expect(organisationMock.calls).toBe(0);
  });

  test("the name is looked up in simple mode and without notifications too", async () => {
    organisationMock.respond = () =>
      Response.json({ organisationId: 106, tradingName: "Fergeselskap" });
    for (const query of ["?simple=true", "?hideNotifications=true"]) {
      const body = await signedInWithOrganisation(`auth0|org-${query}`, 106, query);
      expect(body.headerHtml).toContain('class="uniformen-user-menu__subtitle">Fergeselskap<');
    }
  });

  test("an organisation id in the access token alone is not looked up", async () => {
    userInfoMock.respond = () => Response.json(profile);
    const token = await signPartnerToken({
      sub: "auth0|org-token-only",
      [ORGANISATION_ID_CLAIM]: 107,
    });
    const body = await (await app.request("/ssr", { headers: bearer(token) })).json();
    expect(body.headerHtml).toContain('class="uniformen-user-menu__subtitle">olga@example.org<');
    expect(organisationMock.calls).toBe(0);
  });

  test("a failed userinfo lookup does not call the register", async () => {
    userInfoMock.respond = () => new Response("nope", { status: 500 });
    const token = await signPartnerToken({
      sub: "auth0|org-no-info",
      [ORGANISATION_ID_CLAIM]: 108,
    });
    const body = await (await app.request("/ssr", { headers: bearer(token) })).json();
    expect(body.headerHtml).not.toContain("uniformen-user-menu");
    expect(organisationMock.calls).toBe(0);
  });

  test("an anonymous request does not call the register", async () => {
    await app.request("/ssr");
    expect(organisationMock.calls).toBe(0);
  });
});

describe("/ssr login link", () => {
  test("loginUrl renders the link, pointing where it says", async () => {
    const res = await app.request("/ssr?loginUrl=/oauth/start");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain('class="uniformen-top-nav__login"');
    expect(body.headerHtml).toContain('href="/oauth/start"');
    expect(body.headerHtml).toContain("Logg inn");
  });

  test("no loginUrl, no link", async () => {
    const res = await app.request("/ssr");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__login");
    expect(body.headerHtml).not.toContain("Logg inn");
  });

  test("authenticated request omits the login link, loginUrl or not", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    const token = await signInternalToken({ sub: "auth0|abc123" });
    const res = await app.request("/ssr?loginUrl=/auth/login", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-top-nav__login");
    expect(body.headerHtml).not.toContain('href="/auth/login"');
  });

  test("only a path on the consumer's own origin, the near misses included", async () => {
    for (const value of [
      "https://phish.example/login",
      "//phish.example/login",
      "/\\phish.example/login",
      "javascript:alert(1)",
      "auth/login",
      "",
      "/auth/login onclick=x",
    ]) {
      const res = await app.request(`/ssr?loginUrl=${encodeURIComponent(value)}`);
      expect(res.status).toBe(400);
    }
  });

  test("a path keeps its query and fragment", async () => {
    const body = await (
      await app.request(`/ssr?loginUrl=${encodeURIComponent("/auth/login?returnTo=/kort#top")}`)
    ).json();
    expect(body.headerHtml).toContain('href="/auth/login?returnTo=/kort#top"');
  });
});

describe("/ssr logout link", () => {
  const authed = async (query = "") => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    // Use its own sub, because userinfo is cached by `tenant|sub` for the whole test run.
    const token = await signInternalToken({ sub: "auth0|logout" });
    return app.request(`/ssr${query}`, { headers: bearer(token) });
  };

  test("logoutUrl renders the row, pointing where it says", async () => {
    const res = await authed("?logoutUrl=/oauth/end");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain(
      'class="uniformen-user-menu__item uniformen-user-menu__logout"',
    );
    expect(body.headerHtml).toContain('href="/oauth/end"');
    expect(body.headerHtml).toContain("Logg ut");
  });

  test("no logoutUrl, no row: the rest of the menu is untouched", async () => {
    const body = await (await authed()).json();
    expect(body.headerHtml).not.toContain("uniformen-user-menu__logout");
    expect(body.headerHtml).not.toContain("Logg ut");
    expect(body.headerHtml).toContain('id="uniformen-user-menu-panel"');
    expect(body.headerHtml).toContain("Mine tilganger");
  });

  test("anonymous request renders no menu, logoutUrl or not", async () => {
    const body = await (await app.request("/ssr?logoutUrl=/auth/logout")).json();
    expect(body.headerHtml).not.toContain("uniformen-user-menu");
    expect(body.headerHtml).not.toContain('href="/auth/logout"');
  });

  test("only a path on the consumer's own origin, the near misses included", async () => {
    for (const value of [
      "https://phish.example/logout",
      "//phish.example/logout",
      "/\\phish.example/logout",
      "javascript:alert(1)",
      "auth/logout",
      "",
      "/auth/logout onclick=x",
    ]) {
      const res = await app.request(`/ssr?logoutUrl=${encodeURIComponent(value)}`);
      expect(res.status).toBe(400);
    }
  });

  test("a path keeps its query and fragment", async () => {
    const body = await (
      await authed(`?logoutUrl=${encodeURIComponent("/auth/logout?returnTo=/kort#top")}`)
    ).json();
    expect(body.headerHtml).toContain('href="/auth/logout?returnTo=/kort#top"');
  });
});

describe("/ssr", () => {
  test("returns 200 with all body keys as non-empty strings", async () => {
    const res = await app.request("/ssr");
    expect(res.status).toBe(200);

    const body = await res.json();
    for (const key of ["headAssets", "headerHtml", "scripts"]) {
      expect(typeof body[key]).toBe("string");
      expect(body[key].length).toBeGreaterThan(0);
    }
    expect(body.headAssets).toContain("<style>");
    expect(body.scripts).toContain("<script>");
  });

  test("every handler ships in the inline bundle", async () => {
    // Each attribute is used by one handler, so a missing attribute means a missing
    // handler.
    const res = await app.request("/ssr");
    const body = await res.json();
    for (const attribute of [
      "data-uniformen-app-switcher-toggle",
      "data-uniformen-env-switcher-toggle",
      "data-uniformen-env-switcher-link",
      "data-uniformen-user-menu-toggle",
    ]) {
      expect(body.scripts).toContain(attribute);
    }
  });

  test("the panels share one copy of their behaviour, called once each", async () => {
    const body = await (await app.request("/ssr")).json();
    expect(body.scripts.match(/function panelToggle/g)).toHaveLength(1);
    expect(body.scripts.match(/panelToggle\("/g)).toHaveLength(5);
  });

  test("the inline bundle is valid JavaScript", async () => {
    // The bundle is built as source text, so without this test only a browser would
    // notice a syntax error.
    const body = await (await app.request("/ssr")).json();
    const scripts = body.scripts.trim();
    const hasOpenTag = scripts.slice(0, 8).toLowerCase() === "<script>";
    const hasCloseTag = scripts.slice(-9).toLowerCase() === "</script>";
    const source =
      hasOpenTag && hasCloseTag ? scripts.slice("<script>".length, -"</script>".length) : scripts;
    // oxlint-disable-next-line typescript/no-implied-eval -- The test compiles the script to check its syntax. It never runs it.
    expect(() => new Function(source)).not.toThrow();
  });

  test("csp field carries sha256 hashes for the inline blocks", async () => {
    const res = await app.request("/ssr");
    const body = await res.json();
    expect(Array.isArray(body.csp["script-src"])).toBe(true);
    expect(Array.isArray(body.csp["style-src"])).toBe(true);
    expect(body.csp["script-src"].some((s: string) => s.startsWith("'sha256-"))).toBe(true);
    expect(body.csp["style-src"].some((s: string) => s.startsWith("'sha256-"))).toBe(true);
  });

  test("csp field lets the page call uniformen, so a notification click is not blocked", async () => {
    const res = await app.request("/ssr");
    const body = await res.json();
    expect(body.csp["connect-src"]).toEqual(["'self'", "https://uniformen.dev.entur.no"]);
  });

  test("with proxyUrl, connect-src only lists the page's own origin", async () => {
    const body = await (await app.request("/ssr?proxyUrl=/uniformen/api")).json();
    expect(body.csp["connect-src"]).toEqual(["'self'"]);
  });

  test("published hashes match the exact rendered inline bytes", async () => {
    const res = await app.request("/ssr");
    const body = await res.json();

    const sha256 = async (content: string) => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
      return `'sha256-${Buffer.from(digest).toString("base64")}'`;
    };
    const inner = (s: string, open: string, close: string) =>
      s.slice(s.indexOf(open) + open.length, s.lastIndexOf(close));

    const styleBody = inner(body.headAssets, "<style>", "</style>");
    const scriptBody = inner(body.scripts, "<script>", "</script>");

    expect(body.csp["style-src"]).toContain(await sha256(styleBody));
    expect(body.csp["script-src"]).toContain(await sha256(scriptBody));
  });
});

describe("/ssr app query param", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);

  for (const slug of PORTAL_APPLICATION_IDS) {
    const rendered = portalApplicationName(slug) as string;
    test(`app=${slug} renders "${rendered}" in the logo slot`, async () => {
      const res = await ssr(`?app=${slug}`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.headerHtml).toContain(`<span class="uniformen-logo__app">${rendered}</span>`);
    });
  }

  test("an unlisted app names itself without joining the switcher", async () => {
    // Tests run as dev (see test/authTestSetup). Skoleskyss has no dev deployment, so
    // the environment chip has no switcher.
    const body = await enturSignedIn("auth0|app-unlisted", "?app=skoleskyss");
    expect(body.headerHtml).toContain('<span class="uniformen-logo__app">Skoleskyss</span>');
    expect(body.headerHtml).toContain("data-uniformen-app-switcher-toggle");
    expect(body.headerHtml).not.toContain("proff.entur.no");
    expect(body.headerHtml).not.toContain("data-uniformen-env-switcher-toggle");
    expect(body.headerHtml).toContain('class="uniformen-env-badge"');
  });

  test("the logo links to the app's own start page", async () => {
    const bedrift = await (await ssr("?app=bedrift")).json();
    expect(bedrift.headerHtml).toContain('<a class="uniformen-logo" href="/bedrift">');
    const partner = await (await ssr("?app=partner")).json();
    expect(partner.headerHtml).toContain('<a class="uniformen-logo" href="/">');
    const none = await (await ssr()).json();
    expect(none.headerHtml).toContain('<a class="uniformen-logo" href="/">');
  });

  test("no app param renders the logo without an app name slot", async () => {
    const res = await app.request("/ssr");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain('class="uniformen-logo"');
    expect(body.headerHtml).not.toContain("uniformen-logo__app");
  });

  test("app param does not affect the csp hashes", async () => {
    const plain = await (await ssr()).json();
    const withApp = await (await ssr("?app=partner")).json();
    expect(withApp.csp["style-src"]).toEqual(plain.csp["style-src"]);
    expect(withApp.csp["script-src"]).toEqual(plain.csp["script-src"]);
    expect(withApp.headAssets).toBe(plain.headAssets);
    expect(withApp.scripts).toBe(plain.scripts);
  });

  test("app param works alongside an authenticated user", async () => {
    userInfoMock.respond = () => Response.json({ sub: "auth0|test", name: "Kari Nordmann" });
    const token = await signInternalToken({ sub: "auth0|appparam" });
    const res = await app.request("/ssr?app=cleos", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain("uniformen-top-nav__user");
    expect(body.headerHtml).toContain("Kari Nordmann");
    expect(body.headerHtml).toContain("CLEOS");
  });

  test("unknown app value is rejected by query validation", async () => {
    const res = await ssr("?app=evil");
    expect(res.status).toBe(400);
  });

  test("empty app value is rejected by query validation", async () => {
    const res = await ssr("?app=");
    expect(res.status).toBe(400);
  });

  test("unrecognised query params are ignored", async () => {
    const res = await ssr("?app=partner&nonsense=1");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain("Partner");
  });
});

describe("/ssr sidebar query param", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);

  test("sidebar=true renders the collapse control", async () => {
    const res = await ssr("?sidebar=true");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain("data-uniformen-sidebar-toggle");
    expect(body.headerHtml).toContain('aria-label="Skjul eller vis sidemeny"');
  });

  test("sidebar=false and no param omit the collapse control", async () => {
    for (const query of ["", "?sidebar=false"]) {
      const body = await (await ssr(query)).json();
      expect(body.headerHtml).not.toContain("data-uniformen-sidebar-toggle");
    }
  });

  test("the param says whether the app has a sidebar, never which state it is in", async () => {
    const body = await (await ssr("?sidebar=true")).json();
    expect(body.headerHtml).not.toContain('data-uniformen-sidebar="');
    for (const query of ["?sidebar=expanded", "?sidebar=collapsed", "?sidebar=yes"]) {
      expect((await ssr(query)).status).toBe(400);
    }
  });

  test("the handlers ship regardless, so the same script hashes serve both", async () => {
    const withToggle = await (await ssr("?sidebar=true")).json();
    const without = await (await ssr()).json();
    expect(withToggle.headAssets).toContain("uniformen:sidebar");
    expect(withToggle.headAssets).toBe(without.headAssets);
    expect(withToggle.scripts).toBe(without.scripts);
    expect(withToggle.csp).toEqual(without.csp);
  });

  test("the whole sidebar ships from the head, not the end of the body", async () => {
    const body = await (await ssr("?sidebar=true")).json();
    expect(body.headAssets).toContain("data-uniformen-sidebar");
    expect(body.headAssets).toContain("uniformen:sidebar");
    expect(body.headAssets).toContain("MutationObserver");
    expect(body.scripts).not.toContain("data-uniformen-sidebar");
    expect(body.csp["script-src"]).toHaveLength(2);
    for (const source of body.csp["script-src"]) expect(source).toStartWith("'sha256-");
  });

  test("the icon ships a line for each state, and the stylesheet picks one per state", async () => {
    const body = await (await ssr("?sidebar=true")).json();
    expect(body.headerHtml).toContain("uniformen-sidebar-toggle__line--expanded");
    expect(body.headerHtml).toContain("uniformen-sidebar-toggle__line--collapsed");
    expect(body.headAssets).toMatch(
      /:root\[data-uniformen-sidebar="collapsed"\]\s*\.uniformen-sidebar-toggle__line--expanded/,
    );
    expect(body.headAssets).toMatch(
      /:root:not\(\[data-uniformen-sidebar="collapsed"\]\)\s*\.uniformen-sidebar-toggle__line--collapsed/,
    );
  });
});

describe("/ssr simple query param", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);
  const authed = async (query = "") => {
    userInfoMock.respond = () =>
      Response.json({
        sub: "auth0|test",
        name: "Hallstein Bronskimlet",
        email: "hallstein@entur.org",
      });
    // Use its own sub, because userinfo is cached by `tenant|sub` for the whole test run.
    const token = await signInternalToken({ sub: "auth0|simple" });
    return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
  };

  test("the anonymous bar keeps the logo and the login link, and loses the rest", async () => {
    const body = await (await ssr("?simple=true&app=partner&loginUrl=/auth/login")).json();
    expect(body.headerHtml).toContain('href="/auth/login"');
    expect(body.headerHtml).toContain("uniformen-logo");
    expect(body.headerHtml).not.toContain('aria-label="Apper"');
    expect(body.headerHtml).not.toContain("data-uniformen-app-switcher-toggle");
    expect(body.headerHtml).not.toContain("uniformen-top-nav__divider");
    expect(body.headerHtml).not.toContain('aria-label="Varsler"');
  });

  test("the app name and the environment stay: they say where you are, not where to go", async () => {
    const body = await enturSignedIn("auth0|simple-entur", "?simple=true&app=partner");
    expect(body.headerHtml).toContain('class="uniformen-logo__app">Partner<');
    expect(body.headerHtml).toContain('data-uniformen-environment="dev"');
    expect(body.headerHtml).toContain('class="uniformen-env-badge__label">DEV');
    expect(body.headerHtml).toContain("data-uniformen-env-switcher-toggle");
    expect(body.headerHtml).toContain('id="uniformen-environment-switcher-panel"');
  });

  test("the signed-in bar names the user, with a menu that only logs out", async () => {
    const body = await authed("?simple=true&logoutUrl=/auth/logout");
    expect(body.headerHtml).toContain("Hallstein Bronskimlet");
    expect(body.headerHtml).toContain('href="/auth/logout"');
    expect(body.headerHtml).toContain("data-uniformen-user-menu-toggle");
    expect(body.headerHtml).toContain("uniformen-user-menu__subtitle");
    expect(body.headerHtml).not.toContain("Mine tilganger");
    expect(body.headerHtml).not.toContain("my-profile");
    expect(body.headerHtml).not.toContain('aria-label="Varsler"');
  });

  test("simple=false and no param render the full bar", async () => {
    for (const [index, query] of ["", "?simple=false"].entries()) {
      const body = await signedIn(`auth0|full-bar-${index}`, query);
      expect(body.headerHtml).toContain('aria-label="Apper"');
      expect(body.headerHtml).toContain("uniformen-top-nav__divider");
    }
  });

  test("anything other than true or false is rejected", async () => {
    for (const query of ["?simple=yes", "?simple=1", "?simple="]) {
      expect((await ssr(query)).status).toBe(400);
    }
  });

  test("simple wins over sidebar: a barebones bar carries no controls", async () => {
    const body = await (await ssr("?simple=true&sidebar=true")).json();
    expect(body.headerHtml).not.toContain("data-uniformen-sidebar-toggle");
    expect(body.headAssets).toContain("data-uniformen-sidebar");
  });

  test("the hashes are untouched", async () => {
    const simple = await (await ssr("?simple=true")).json();
    const full = await (await ssr()).json();
    expect(simple.headAssets).toBe(full.headAssets);
    expect(simple.scripts).toBe(full.scripts);
    expect(simple.csp).toEqual(full.csp);
  });

  test("the localised strings that survive are still localised", async () => {
    const body = await (await ssr("?simple=true&locale=en-GB&loginUrl=/auth/login")).json();
    expect(body.headerHtml).toContain('aria-label="Log in"');
    expect(body.headerHtml).toContain('aria-label="Top navigation"');
  });
});

describe("/ssr hideNotifications query param", () => {
  test("the button is gone, and the service never asks for the list", async () => {
    const body = await signedIn("auth0|hide-notifications", "?hideNotifications=true");
    expect(body.headerHtml).not.toContain("data-uniformen-notifications-menu-toggle");
    expect(body.headerHtml).not.toContain('aria-label="Varsler"');
    expect(notificationMock.calls).toBe(0);
  });

  test("the rest of the bar stays, so it is not simple mode by another name", async () => {
    const body = await signedIn(
      "auth0|hide-notifications-rest",
      "?hideNotifications=true&app=partner",
    );
    expect(body.headerHtml).toContain('aria-label="Apper"');
    expect(body.headerHtml).toContain("data-uniformen-user-menu-toggle");
    expect(body.headerHtml).toContain("Mine tilganger");
  });

  test("hideNotifications=false and no param keep the button and the lookup", async () => {
    for (const [index, query] of ["", "?hideNotifications=false"].entries()) {
      notificationMock.reset();
      const body = await signedIn(`auth0|show-notifications-${index}`, query);
      expect(body.headerHtml).toContain("data-uniformen-notifications-menu-toggle");
      expect(notificationMock.calls).toBe(1);
    }
  });

  test("a lookup that fails still renders the button, so a hidden one means the param", async () => {
    notificationMock.respond = () => new Response("boom", { status: 500 });
    const body = await signedIn("auth0|notifications-error");
    expect(body.headerHtml).toContain("data-uniformen-notifications-menu-toggle");
    expect(body.headerHtml).toContain("Ingen nye varsler");
  });

  test("anything other than true or false is rejected", async () => {
    for (const query of ["?hideNotifications=yes", "?hideNotifications=1", "?hideNotifications="]) {
      expect((await app.request(`/ssr${query}`)).status).toBe(400);
    }
  });

  test("the hashes are untouched", async () => {
    const hidden = await (await app.request("/ssr?hideNotifications=true")).json();
    const shown = await (await app.request("/ssr")).json();
    expect(hidden.headAssets).toBe(shown.headAssets);
    expect(hidden.scripts).toBe(shown.scripts);
    expect(hidden.csp).toEqual(shown.csp);
  });
});

describe("/ssr contrast query param", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);

  test("contrast=true paints the bar with the modifier class", async () => {
    const body = await (await ssr("?contrast=true")).json();
    expect(body.headerHtml).toContain("uniformen-top-nav uniformen-contrast");
  });

  test("contrast=false and no param render the light bar", async () => {
    for (const query of ["", "?contrast=false"]) {
      const body = await (await ssr(query)).json();
      expect(body.headerHtml).toContain('class="uniformen-top-nav"');
      expect(body.headerHtml).not.toContain("uniformen-contrast");
    }
  });

  test("anything other than true or false is rejected", async () => {
    for (const query of ["?contrast=yes", "?contrast=1", "?contrast="]) {
      expect((await ssr(query)).status).toBe(400);
    }
  });

  test("the stylesheet and its hash are the same in either mode", async () => {
    const contrast = await (await ssr("?contrast=true")).json();
    const light = await (await ssr()).json();
    expect(contrast.headAssets).toBe(light.headAssets);
    expect(contrast.csp).toEqual(light.csp);
    expect(contrast.headAssets).toContain(".uniformen-contrast");
  });

  test("panel hover uses the side navigation hover colour from the design system", async () => {
    const { headAssets } = await (await ssr()).json();
    expect(headAssets).toContain("--uniformen-color-menu-hover: #d9dae8;");
    expect(headAssets).toContain("--uniformen-panel-hover: var(--uniformen-color-menu-hover);");
  });

  test("panels and the chat drawer keep the light colours in contrast mode", async () => {
    const { headAssets } = await (await ssr("?contrast=true")).json();
    const contrastBlock = headAssets.match(/\.uniformen-contrast \{([^}]*)\}/)?.[1];
    expect(contrastBlock).toBeDefined();
    expect(contrastBlock).not.toContain("--uniformen-panel");
    expect(contrastBlock).not.toContain("--uniformen-on-panel");
    expect(contrastBlock).not.toContain("--uniformen-drawer");
    const panelBlock = headAssets.match(/\.uniformen-contrast :is\(([^)]*)\) \{([^}]*)\}/);
    expect(panelBlock?.[1]).toContain(".uniformen-notifications-menu__surface");
    expect(panelBlock?.[1]).toContain(".uniformen-chat-drawer");
    expect(panelBlock?.[2]).toContain(`--uniformen-shadow-focus: ${shadows.focus};`);
    // Text without its own colour must not inherit the white text of the bar.
    expect(panelBlock?.[2]).toContain("color: var(--uniformen-on-surface);");
  });
});

describe("/ssr aiAgent query param", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);

  test("a signed-in user with the flag on gets the button, the drawer and a chat token", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    const body = await signedIn("auth0|agent-flag-on", "?aiAgent=true");
    expect(body.headerHtml).toContain("data-uniformen-ai-agent-toggle");
    expect(body.headerHtml).toContain('id="uniformen-chat-drawer"');
    expect(body.headerHtml).toContain("data-uniformen-chat-token=");
    expect(isOn).toHaveBeenCalledWith(expect.objectContaining({ sub: "auth0|test" }));
    isOn.mockRestore();
  });

  test("the agent name in the drawer follows the app param", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    const withApp = await signedIn("auth0|agent-name-app", "?aiAgent=true&app=nplan");
    expect(withApp.headerHtml).toContain("Nplan Chat</p>");
    const withoutApp = await signedIn("auth0|agent-name-no-app", "?aiAgent=true");
    expect(withoutApp.headerHtml).toContain(">Chat</p>");
    expect(withoutApp.headerHtml).not.toContain("Partner Chat");
    isOn.mockRestore();
  });

  test("the example questions in the drawer follow the app param", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    const partner = await signedIn("auth0|agent-examples-app", "?aiAgent=true&app=partner");
    expect(partner.headerHtml).toContain("Hvor ser jeg mine avtaler?");
    const withoutApp = await signedIn("auth0|agent-examples-no-app", "?aiAgent=true");
    expect(withoutApp.headerHtml).toContain("Hvor er jeg?");
    expect(withoutApp.headerHtml).not.toContain("avtaler");
    isOn.mockRestore();
  });

  test("the chat token, messages and text field are hidden from PostHog", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    const html: string = (await signedIn("auth0|agent-no-capture", "?aiAgent=true")).headerHtml;
    expect(html.match(/data-uniformen-chat-token=/g)).toHaveLength(1);
    expect(html).toMatch(/class="ph-no-capture" data-uniformen-chat-token="[^"]+"/);
    expect(html).toContain(
      'class="uniformen-chat-message uniformen-chat-message--agent ph-no-capture"',
    );
    expect(html).toContain(
      'class="uniformen-chat-message uniformen-chat-message--user ph-no-capture"',
    );
    expect(html).toContain('class="uniformen-chat-message uniformen-chat-message--system"');
    expect(html).toContain('class="uniformen-chat-textarea ph-no-capture"');
    expect(html).not.toMatch(/class="uniformen-chat-drawer[^"]*ph-no-capture/);
    isOn.mockRestore();
  });

  test("a signed-in user with the flag off gets no AI agent", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(false);
    const body = await signedIn("auth0|agent-flag-off", "?aiAgent=true");
    expect(body.headerHtml).not.toContain("data-uniformen-ai-agent-toggle");
    expect(body.headerHtml).not.toContain("uniformen-chat-drawer");
    expect(body.headerHtml).not.toContain("data-uniformen-chat-token=");
    isOn.mockRestore();
  });

  test("aiAgent=false and no param render no AI agent and do not check the flag", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    for (const [sub, query] of [
      ["auth0|agent-no-param", ""],
      ["auth0|agent-false", "?aiAgent=false"],
    ] as const) {
      const body = await signedIn(sub, query);
      expect(body.headerHtml).not.toContain("data-uniformen-ai-agent-toggle");
      expect(body.headerHtml).not.toContain("uniformen-chat-drawer");
      expect(body.headerHtml).not.toContain("data-uniformen-chat-token=");
    }
    expect(isOn).not.toHaveBeenCalled();
    isOn.mockRestore();
  });

  test("anonymous and invalid-token requests get no AI agent and do not call PostHog", async () => {
    const getFlag = fakePostHog(async () => ({ enabled: true }));
    for (const res of [
      await ssr("?aiAgent=true"),
      await app.request("/ssr?aiAgent=true", { headers: bearer("not-a-jwt") }),
    ]) {
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.headerHtml).not.toContain("data-uniformen-ai-agent-toggle");
      expect(body.headerHtml).not.toContain("data-uniformen-chat-token=");
    }
    expect(getFlag).not.toHaveBeenCalled();
  });

  test("without chat settings there is no button, no chat token and no PostHog call", async () => {
    chat.config = undefined;
    const getFlag = fakePostHog(async () => ({ enabled: true }));
    const token = await signInternalToken({ sub: "auth0|chat-off" });
    const res = await app.request("/ssr?aiAgent=true", { headers: bearer(token) });
    const body = await res.json();
    expect(body.headerHtml).toContain("uniformen-top-nav__user");
    expect(body.headerHtml).not.toContain("data-uniformen-ai-agent-toggle");
    expect(body.headerHtml).not.toContain("uniformen-chat-drawer");
    expect(body.headerHtml).not.toContain("data-uniformen-chat-token=");
    expect(getFlag).not.toHaveBeenCalled();
  });

  test("a PostHog that never answers still gives a full bar without the AI agent", async () => {
    aiAgentFlag.timeoutMs = 10;
    fakePostHog(() => new Promise(() => {}));
    const token = await signInternalToken({ sub: "auth0|agent-posthog-down" });
    const res = await app.request("/ssr?aiAgent=true", { headers: bearer(token) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).toContain("uniformen-top-nav__user");
    expect(body.headerHtml).not.toContain("data-uniformen-ai-agent-toggle");
  });

  test("anything other than true or false is rejected", async () => {
    for (const query of ["?aiAgent=yes", "?aiAgent=1", "?aiAgent="]) {
      expect((await ssr(query)).status).toBe(400);
    }
  });

  test("a signed-in user without aiAgent gets no chat token", async () => {
    const body = await signedIn("auth0|chat-no-agent");
    expect(body.headerHtml).not.toContain("data-uniformen-chat-token=");
  });

  test("other apps get no AI agent without aiAgent and do not check the flag", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    const body = await signedIn("auth0|other-app", "?app=bedrift");
    expect(body.headerHtml).not.toContain("data-uniformen-ai-agent-toggle");
    expect(isOn).not.toHaveBeenCalled();
    isOn.mockRestore();
  });

  test("the scripts and the CSP hashes are the same with or without it", async () => {
    const withAgent = await (await ssr("?aiAgent=true")).json();
    const without = await (await ssr()).json();
    expect(withAgent.scripts).toBe(without.scripts);
    expect(withAgent.csp["style-src"]).toEqual(without.csp["style-src"]);
    expect(withAgent.csp["script-src"]).toEqual(without.csp["script-src"]);
  });
});

describe("/ssr dark mode", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);

  test("the stylesheet has dark colours for the bar", async () => {
    const body = await (await ssr()).json();
    expect(body.headAssets).toContain('[data-color-mode="dark"] :is(.uniformen-top-nav, ');
    expect(body.headAssets).toContain("color-scheme: dark;");
  });

  test("the dark rule also covers the panels, so it wins over the contrast panel rule", async () => {
    const body = await (await ssr()).json();
    const selector = body.headAssets.split('[data-color-mode="dark"] :is(')[1].split(") {")[0];
    expect(selector).toContain(".uniformen-user-menu__panel");
    expect(selector).toContain(".uniformen-chat-drawer");
    const dark = body.headAssets.indexOf('[data-color-mode="dark"] :is(');
    const contrastPanels = body.headAssets.indexOf(".uniformen-contrast :is(");
    expect(contrastPanels).toBeGreaterThan(-1);
    expect(dark).toBeGreaterThan(contrastPanels);
  });

  test("the stylesheet has dark colours for the chat drawer", async () => {
    const body = await (await ssr()).json();
    const darkRule = body.headAssets
      .split('[data-color-mode="dark"] :is(.uniformen-top-nav, ')[1]
      .split("}")[0];
    for (const name of ["drawer", "on-drawer", "form-fill", "secondary", "floating"]) {
      expect(darkRule).toContain(`--uniformen-${name}:`);
    }
  });

  test("the chat window and the new chat button have their own dark mode rules", async () => {
    const body = await (await ssr()).json();
    expect(body.headAssets).toContain(
      '[data-color-mode="dark"] .uniformen-chat-window {\n  color-scheme: light;',
    );
    expect(body.headAssets).toContain(
      '[data-color-mode="dark"] .uniformen-top-nav .uniformen-new-chat-button {',
    );
  });

  test("no query param turns it on, so the markup is the same", async () => {
    const dark = await (await ssr("?colorMode=dark")).json();
    const light = await (await ssr()).json();
    expect(dark).toEqual(light);
    expect(light.headerHtml).not.toContain("data-color-mode");
  });
});

describe("/ssr top bar chrome", () => {
  test("renders the environment badge for the running environment", async () => {
    const body = await enturSignedIn("auth0|chrome-env");
    // Tests run with ENVIRONMENT=dev (see test/authTestSetup).
    expect(body.headerHtml).toContain('data-uniformen-environment="dev"');
    expect(body.headerHtml).toContain('class="uniformen-env-badge__label">DEV');
    expect(body.headerHtml).toContain("uniformen-env-badge__pointer");
    expect(body.headAssets).toContain("--uniformen-env-strip-height: 0.25rem");
  });

  test("renders the right-hand action cluster", async () => {
    const body = await signedIn("auth0|cluster");
    expect(body.headerHtml).toContain('aria-label="Apper"');
    expect(body.headerHtml).toContain("uniformen-top-nav__divider");
  });

  test("the app switcher rides along with the user, not the anonymous bar", async () => {
    const body = await (await app.request("/ssr?app=partner&loginUrl=/auth/login")).json();
    expect(body.headerHtml).not.toContain('aria-label="Apper"');
    expect(body.headerHtml).not.toContain("data-uniformen-app-switcher-toggle");
    expect(body.headerHtml).not.toContain("uniformen-top-nav__divider");
    expect(body.headerHtml).toContain('href="/auth/login"');
    expect(body.headerHtml).toContain('class="uniformen-logo__app">Partner<');
  });

  test("notifications ride along with the user, not the anonymous bar", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    const token = await signInternalToken({ sub: "auth0|abc123" });
    const authed = await (await app.request("/ssr", { headers: bearer(token) })).json();
    expect(authed.headerHtml).toContain("data-uniformen-notifications-menu-toggle");

    const anonymous = await (await app.request("/ssr")).json();
    expect(anonymous.headerHtml).not.toContain("data-uniformen-notifications-menu-toggle");
  });

  test("the notifications from the API are rendered in the panel", async () => {
    userInfoMock.respond = () => Response.json(enturProfile());
    notificationMock.respond = () =>
      Response.json([
        {
          id: 1010,
          referenceId: "110",
          created: "2026-09-16T04:55:37.773752Z",
          authority: "internal",
          subject: "auth0|varsler",
          service: "PERMISSION_ADMIN",
          type: "ROLE_REQUEST",
          variant: "INFORMATION",
          messages: [
            { language: "nob", title: "Rollesøknad", body: "Ola Nordmann ønsker en rolle" },
          ],
        },
      ]);
    const { headerHtml } = await signedIn("auth0|varsler");
    expect(headerHtml).toContain("Ola Nordmann ønsker en rolle");
    // The link uses referenceId, the request the notification is about, not the
    // notification's own id.
    expect(headerHtml).toContain("permission-admin/requests/request/110");
    expect(headerHtml).not.toContain("permission-admin/requests/request/1010");
    expect(headerHtml).not.toContain("Ingen nye varsler");
  });

  test("the chip panels hang leftwards, so none of them can run off the page", async () => {
    const body = await (await app.request("/ssr")).json();
    const rule = body.headAssets.match(
      /\.uniformen-user-menu__panel,\s*\.uniformen-locale-switcher__panel \{([^}]*)\}/,
    )?.[1];
    expect(rule).toContain("position: absolute");
    expect(rule).toContain("right: 0");
    expect(rule).not.toContain("left: 0");
    expect(body.headAssets).not.toMatch(/@media[^{]*\{[^}]*__panel[^}]*left: auto/);
  });

  test("the app switcher panel is still wired to its toggle", async () => {
    const body = await signedIn("auth0|switcher-wiring");
    expect(body.headerHtml).toContain("data-uniformen-app-switcher-toggle");
    expect(body.headerHtml).toContain('id="uniformen-app-switcher-panel"');
  });

  test("the switcher links to the environment this instance serves", async () => {
    const body = await signedIn("auth0|switcher-env");
    // Tests run with ENVIRONMENT=dev (see test/authTestSetup).
    expect(body.headerHtml).toContain('href="https://sorvis.dev.entur.io"');
    expect(body.headerHtml).not.toContain('href="https://sorvis.entur.io"');
  });

  test("the requesting app is marked as the current one", async () => {
    // The host of the Partner entry is `entur-partner`.
    const withApp = await signedIn("auth0|current-app", "?app=partner");
    expect(withApp.headerHtml).toContain('aria-current="page"');
    expect(withApp.headerHtml).toMatch(
      /entur-partner\.dev\.entur\.org[\s\S]{0,200}aria-current="page"/,
    );

    const withoutApp = await signedIn("auth0|current-none");
    expect(withoutApp.headerHtml).not.toContain('aria-current="page"');
  });

  test("style tag carries the environment palette", async () => {
    const body = await (await app.request("/ssr")).json();
    for (const name of [
      "--uniformen-color-env:",
      "--uniformen-color-env-fill:",
      "--uniformen-color-env-fill-hover:",
      "--uniformen-color-env-border:",
      "--uniformen-color-env-text:",
    ]) {
      expect(body.headAssets).toContain(name);
    }
  });
});

describe("/ssr environment selector", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);
  /** Returns the header for one profile. Pass a unique `sub`, because userinfo is cached. */
  const forProfile = async (sub: string, profile: unknown, query = "") => {
    userInfoMock.respond = () => Response.json({ sub, ...(profile as object) });
    const token = await signPartnerToken({ sub });
    const body = await (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
    return body.headerHtml as string;
  };

  test("an Entur user gets the chip, and the switcher once an app is named", async () => {
    const chip = await enturSignedIn("auth0|env-entur");
    expect(chip.headerHtml).toContain('class="uniformen-env-badge"');
    expect(chip.headerHtml).not.toContain("data-uniformen-env-switcher-toggle");

    const switcher = await enturSignedIn("auth0|env-entur-app", "?app=nplan");
    expect(switcher.headerHtml).toContain("data-uniformen-env-switcher-toggle");
    expect(switcher.headerHtml).toContain('href="https://nplan.staging.entur.org"');
  });

  test("another organisation gets neither, app named or not", async () => {
    const other = { name: "Ollvar O. Kleppvold", [ORGANISATION_ID_CLAIM]: 9999 };
    const header = await forProfile("auth0|env-other-org", other, "?app=nplan");
    expect(header).toContain("Ollvar O. Kleppvold");
    expect(header).toContain("data-uniformen-app-switcher-toggle");
    expect(header).not.toContain("uniformen-env-badge");
    expect(header).not.toContain("data-uniformen-env-switcher-toggle");
  });

  test("a profile carrying no organisation is not placed in one", async () => {
    const header = await forProfile("auth0|env-no-claim", { name: "Sigmunn Sagbladet" });
    expect(header).toContain("Sigmunn Sagbladet");
    expect(header).not.toContain("uniformen-env-badge");
  });

  test("the claim is the number, not a string that looks like it", async () => {
    for (const [index, value] of [
      String(ENTUR_ORGANISATION_ID),
      [ENTUR_ORGANISATION_ID],
      null,
    ].entries()) {
      const header = await forProfile(`auth0|env-shape-${index}`, {
        name: "Sigmunn Sagbladet",
        [ORGANISATION_ID_CLAIM]: value,
      });
      expect(header).not.toContain("uniformen-env-badge");
    }
  });

  test("anonymous requests get no chip: no token, no organisation", async () => {
    const body = await (await ssr("?app=nplan")).json();
    expect(body.headerHtml).not.toContain("uniformen-env-badge");
    expect(body.headerHtml).not.toContain("data-uniformen-env-switcher-toggle");
  });

  test("a userinfo failure fails closed", async () => {
    // The organisation comes only from userinfo. When userinfo fails, nobody gets the
    // chip.
    userInfoMock.respond = () => new Response("server error", { status: 500 });
    const token = await signInternalToken({ sub: "auth0|env-userinfo-500" });
    const body = await (await app.request("/ssr?app=nplan", { headers: bearer(token) })).json();
    expect(body.headerHtml).not.toContain("uniformen-env-badge");
  });

  test("the strip stays whoever is looking: it warns, it does not navigate", async () => {
    const entur = await enturSignedIn("auth0|env-strip");
    const anonymous = await (await ssr()).json();
    expect(anonymous.headerHtml).not.toContain("uniformen-env-badge");
    for (const body of [entur, anonymous]) {
      expect(body.headAssets).toContain("--uniformen-env-strip-height: 0.25rem");
      expect(body.headAssets).toContain("border-top: var(--uniformen-env-strip-height)");
    }
  });

  test("one stylesheet and one bundle serve both, so the hashes never fork", async () => {
    const entur = await enturSignedIn("auth0|env-hashes");
    const anonymous = await (await ssr()).json();
    expect(entur.headAssets).toBe(anonymous.headAssets);
    expect(entur.scripts).toBe(anonymous.scripts);
    expect(entur.csp).toEqual(anonymous.csp);
    expect(anonymous.scripts).toContain("data-uniformen-env-switcher-toggle");
  });

  test("no query param unlocks it", async () => {
    // Only the verified token can place a user in the Entur organisation.
    for (const query of [
      "?isEnturUser=true",
      "?debugEnturUser=true",
      "?app=nplan&isEnturUser=true",
    ]) {
      const body = await (await ssr(query)).json();
      expect(body.headerHtml).not.toContain("uniformen-env-badge");
    }
  });
});

describe("/ssr locale", () => {
  test("no locale is bokmål, so a consumer that sends none keeps its markup", async () => {
    const body = await (await app.request("/ssr?loginUrl=/auth/login")).json();
    expect(body.headerHtml).toContain('aria-label="Toppnavigasjon"');
    expect(body.headerHtml).toContain(">Logg inn<");
  });

  test("every string in the bar follows the locale", async () => {
    const en = await (
      await app.request("/ssr?locale=en-GB&sidebar=true&loginUrl=/auth/login")
    ).json();
    expect(en.headerHtml).toContain('aria-label="Top navigation"');
    expect(en.headerHtml).toContain('aria-label="Hide or show side menu"');
    expect(en.headerHtml).toContain(">Log in<");
    expect(en.headerHtml).not.toContain("Logg inn");
  });

  test("the signed-in half is translated too", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    const token = await signInternalToken({ sub: "auth0|abc123" });
    const body = await (
      await app.request("/ssr?locale=en-GB&logoutUrl=/auth/logout", { headers: bearer(token) })
    ).json();
    expect(body.headerHtml).toContain('aria-label="Apps"');
    expect((await signedIn("auth0|nynorsk", "?locale=nn-NO")).headerHtml).toContain(
      'aria-label="Appar"',
    );
    expect(body.headerHtml).toContain('aria-label="User menu"');
    expect(body.headerHtml).toContain(">My access<");
    expect(body.headerHtml).toContain(">Log out<");
  });

  test("a nameless profile gets its placeholder in the locale", async () => {
    userInfoMock.respond = () => Response.json({ sub: "auth0|test" });
    // Use its own sub, because userinfo is cached per subject.
    const token = await signInternalToken({ sub: "auth0|bare-en" });
    const body = await (await app.request("/ssr?locale=en-GB", { headers: bearer(token) })).json();
    expect(body.headerHtml).toContain("User without a name");
  });

  test("product and environment names are not translated", async () => {
    const body = await enturSignedIn("auth0|product-names", "?locale=en-GB&app=partner");
    expect(body.headerHtml).toContain(">Partner<");
    expect(body.headerHtml).toContain(">Sørvis<");
    expect(body.headerHtml).toContain('class="uniformen-env-badge__label">DEV');
  });

  test("a locale the service does not render is rejected, not fallen back on", async () => {
    for (const query of [
      "?locale=de-DE",
      "?locale=",
      "?locale=nb",
      "?locale=nb-no",
      "?locale=en",
      "?locale=en-US",
    ]) {
      expect((await app.request(`/ssr${query}`)).status).toBe(400);
    }
  });
});

describe("/ssr availableLocales query param", () => {
  const ssr = (query = "") => app.request(`/ssr${query}`);
  const authed = async (query = "") => {
    userInfoMock.respond = () => Response.json({ sub: "auth0|test", name: "Sigmunn Sagbladet" });
    // Use its own sub, because userinfo is cached by `tenant|sub` for the whole test run.
    const token = await signInternalToken({ sub: "auth0|availableLocales" });
    return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
  };

  test("the switcher offers what was asked for, checked at the locale rendered", async () => {
    const body = await authed("?locale=en-GB&availableLocales=nb-NO&availableLocales=en-GB");
    expect(body.headerHtml).toContain('name="uniformen-locale" value="nb-NO"/>');
    expect(body.headerHtml).toContain('name="uniformen-locale" value="en-GB" checked=""');
    expect(body.headerHtml).not.toContain("Norsk nynorsk");
  });

  test("one language is a list, and no param renders no switcher", async () => {
    expect((await authed("?availableLocales=nb-NO")).headerHtml).toContain(
      'name="uniformen-locale"',
    );
    expect((await authed()).headerHtml).not.toContain('name="uniformen-locale"');
  });

  test("an anonymous bar gets the switcher as a control of its own, before the login link", async () => {
    const res = await ssr("?availableLocales=nb-NO&availableLocales=en-GB&loginUrl=/auth/login");
    expect(res.status).toBe(200);
    const { headerHtml } = await res.json();
    expect(headerHtml).toContain("data-uniformen-locale-switcher-toggle");
    expect(headerHtml).toContain('id="uniformen-locale-switcher-panel"');
    expect(headerHtml).not.toContain("uniformen-locale-menu__heading");
    expect(headerHtml.indexOf("uniformen-locale-switcher")).toBeLessThan(
      headerHtml.indexOf('href="/auth/login"'),
    );
  });

  test("a simple bar keeps it: anonymous as a chip, signed in as a menu section", async () => {
    const anonymous = await (
      await ssr("?simple=true&availableLocales=nb-NO&availableLocales=en-GB")
    ).json();
    expect(anonymous.headerHtml).toContain("data-uniformen-locale-switcher-toggle");

    const signedInBar = await authed("?simple=true&availableLocales=nb-NO&availableLocales=en-GB");
    expect(signedInBar.headerHtml).toContain("uniformen-locale-menu__heading");
    expect(signedInBar.headerHtml).not.toContain("data-uniformen-locale-switcher-toggle");
    expect(signedInBar.headerHtml).not.toContain("Mine tilganger");
  });

  test("only one control at a time: a signed-in bar has the settings, not the chip", async () => {
    const body = await authed("?availableLocales=nb-NO&availableLocales=en-GB");
    expect(body.headerHtml).toContain('name="uniformen-locale"');
    expect(body.headerHtml).not.toContain("uniformen-locale-menu__heading");
    expect(body.headerHtml).not.toContain("data-uniformen-locale-switcher-toggle");
  });

  test("the chip names the current language, and announces it where the label is hidden", async () => {
    const body = await (
      await ssr("?locale=en-GB&availableLocales=nb-NO&availableLocales=en-GB")
    ).json();
    expect(body.headerHtml).toContain('aria-label="Språk / Language: English"');
    expect(body.headerHtml).toContain(
      'class="uniformen-top-nav__action-label" lang="en-GB">English<',
    );
  });

  test("a language the service does not render is rejected, not dropped", async () => {
    for (const query of [
      "?availableLocales=de-DE",
      "?availableLocales=",
      "?availableLocales=nb",
      "?availableLocales=nb-no",
      "?availableLocales=nb-NO&availableLocales=en",
    ]) {
      expect((await ssr(query)).status).toBe(400);
    }
  });

  test("a list that contradicts itself is rejected, not read past", async () => {
    expect((await ssr("?availableLocales=nb-NO&availableLocales=nb-NO")).status).toBe(400);
    expect((await ssr("?locale=nn-NO&availableLocales=nb-NO&availableLocales=en-GB")).status).toBe(
      400,
    );
  });

  test("without locale, a list without the default uses its first language", async () => {
    const res = await ssr("?availableLocales=en-GB&availableLocales=nn-NO");
    expect(res.status).toBe(200);
    expect((await res.json()).locale).toBe("en-GB");
  });

  test("the client half ships with every layout, switcher rendered or not", async () => {
    const without = await (await ssr()).json();
    const with_ = await authed("?availableLocales=nb-NO&availableLocales=en-GB");
    expect(without.scripts).toContain("uniformen:locale");
    expect(with_.scripts).toBe(without.scripts);
    expect(with_.csp).toEqual(without.csp);
  });
});
describe("/ssr preferences", () => {
  /** Requests `/ssr` as a user whose userinfo has these extra claims. */
  async function withClaims(sub: string, claims: Record<string, unknown>, query = "") {
    userInfoMock.respond = () => Response.json({ sub, name: "Hallstein Bronskimlet", ...claims });
    const token = await signPartnerToken({ sub });
    return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
  }

  test("returns the language and theme the user has saved", async () => {
    const body = await withClaims("auth0|pref-both", {
      [LOCALE_CLAIM]: "en-GB",
      [THEME_CLAIM]: "dark",
    });
    expect(body.preferences).toEqual({ locale: "en-GB", theme: "dark" });
  });

  test("renders the header in the locale from the query, not the saved one", async () => {
    const body = await withClaims(
      "auth0|pref-query-wins",
      { [LOCALE_CLAIM]: "en-GB" },
      "?locale=nb-NO",
    );
    expect(body.preferences).toEqual({ locale: "en-GB" });
    expect(body.headerHtml).toContain('aria-label="Toppnavigasjon"');
    expect(body.headerHtml).not.toContain('aria-label="Top navigation"');
  });

  test("without locale, renders the header in the saved language if the app offers it", async () => {
    const body = await withClaims(
      "auth0|pref-saved-wins",
      { [LOCALE_CLAIM]: "en-GB" },
      "?availableLocales=nb-NO&availableLocales=en-GB",
    );
    expect(body.locale).toBe("en-GB");
    expect(body.headerHtml).toContain('aria-label="Top navigation"');
  });

  test("without locale, uses the default when the app does not offer the saved language", async () => {
    const body = await withClaims(
      "auth0|pref-not-offered",
      { [LOCALE_CLAIM]: "en-GB" },
      "?availableLocales=nb-NO&availableLocales=nn-NO",
    );
    expect(body.locale).toBe("nb-NO");
  });

  test("without locale and availableLocales, uses the default and not the saved language", async () => {
    const body = await withClaims("auth0|pref-one-language", { [LOCALE_CLAIM]: "en-GB" });
    expect(body.locale).toBe("nb-NO");
    expect(body.headerHtml).toContain('aria-label="Toppnavigasjon"');
  });

  test("returns the locale from the query when the app sends one", async () => {
    const body = await withClaims(
      "auth0|pref-query-locale",
      { [LOCALE_CLAIM]: "en-GB" },
      "?locale=nn-NO&availableLocales=nn-NO&availableLocales=en-GB",
    );
    expect(body.locale).toBe("nn-NO");
  });

  test("returns the default locale for an anonymous user without locale", async () => {
    const body = await (
      await app.request("/ssr?availableLocales=en-GB&availableLocales=nb-NO")
    ).json();
    expect(body.locale).toBe("nb-NO");
  });

  test("leaves out the field when the user has saved nothing", async () => {
    const body = await withClaims("auth0|pref-none", {});
    expect(body).not.toHaveProperty("preferences");
  });

  test("leaves out the field when the saved values are unknown", async () => {
    const body = await withClaims("auth0|pref-unknown", {
      [LOCALE_CLAIM]: "de-DE",
      [THEME_CLAIM]: "pink",
    });
    expect(body).not.toHaveProperty("preferences");
  });

  test("leaves out the field for an anonymous user", async () => {
    const body = await (await app.request("/ssr")).json();
    expect(body).not.toHaveProperty("preferences");
  });
});

/**
 * The bar shows the signed-in user's name. If a cache stored an authenticated
 * response, it could show one user's name to another user.
 */
describe("/ssr caching", () => {
  test("an anonymous response is cacheable, and varies on the token", async () => {
    const res = await app.request("/ssr");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(res.headers.get("Vary")).toBe("Authorization");
  });

  test("an authenticated response is nobody's to store", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    const token = await signInternalToken({ sub: "auth0|abc123" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Vary")).toBe("Authorization");
  });

  test("a request carrying a token it could not verify is not cached either", async () => {
    // The body is the anonymous bar, but the request sent credentials, so the
    // response must not be stored.
    const token = await signInternalToken({ aud: "https://wrong.audience" });
    const res = await app.request("/ssr", { headers: bearer(token) });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  test("the same query with and without a token gets different caching", async () => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Hallstein Bronskimlet" });
    const token = await signInternalToken({ sub: "auth0|abc123" });
    const authed = await app.request("/ssr?app=partner", { headers: bearer(token) });
    const anonymous = await app.request("/ssr?app=partner&loginUrl=/auth/login");
    expect(authed.headers.get("Cache-Control")).not.toBe(anonymous.headers.get("Cache-Control"));
  });
});

describe("aiAgentFlag", () => {
  const user = { sub: "auth0|flag-user", email: "flag@entur.org", email_verified: true };

  test("is off for everyone when POSTHOG_API_KEY is not set", async () => {
    expect(await aiAgentFlag.isOn(undefined)).toBe(false);
    expect(await aiAgentFlag.isOn(user)).toBe(false);
  });

  test("returns the flag from PostHog and caches it per user", async () => {
    const getFlag = fakePostHog(async () => ({ enabled: true }));
    expect(await aiAgentFlag.isOn(user)).toBe(true);
    expect(await aiAgentFlag.isOn(user)).toBe(true);
    expect(getFlag).toHaveBeenCalledTimes(1);
  });

  test("is off when PostHog does not answer, and asks again only after the cache expires", async () => {
    aiAgentFlag.timeoutMs = 10;
    const getFlag = fakePostHog(() => new Promise(() => {}));
    const logs = captureLogs();
    try {
      expect(await Promise.all([aiAgentFlag.isOn(user), aiAgentFlag.isOn(user)])).toEqual([
        false,
        false,
      ]);
      expect(await aiAgentFlag.isOn(user)).toBe(false);
    } finally {
      logs.restore();
    }
    expect(getFlag).toHaveBeenCalledTimes(1);
    const output = JSON.stringify(logs.lines);
    expect(output).toContain("AI agent flag check failed or timed out.");
    expect(output).not.toContain(user.sub);
    expect(output).not.toContain(user.email);
  });

  test("a failure for one user does not turn the flag off for others", async () => {
    fakePostHog(async () => undefined);
    for (const sub of ["auth0|fail-1", "auth0|fail-2", "auth0|fail-3"]) {
      expect(await aiAgentFlag.isOn({ ...user, sub })).toBe(false);
    }
    fakePostHog(async () => ({ enabled: true }));
    expect(await aiAgentFlag.isOn({ ...user, sub: "auth0|fail-4" })).toBe(true);
  });

  test("is off when PostHog fails", async () => {
    fakePostHog(() => Promise.reject(new Error("network")));
    expect(await aiAgentFlag.isOn(user)).toBe(false);
  });
});

describe("/ssr cookieBanner query param", () => {
  const authed = async (query = "") => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Navn Navnesen", email: "navn@entur.org" });
    // Use its own sub, because userinfo is cached by `tenant|sub` for the whole test run.
    const token = await signInternalToken({ sub: "auth0|cookie-banner" });
    return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
  };

  test("loads the banner, allows it in the CSP and shows the cookie section", async () => {
    const body = await authed("?cookieBanner=true");
    expect(body.headAssets).toContain('<script id="usercentrics-cmp"');
    expect(body.csp["script-src"]).toContain("https://web.cmp.usercentrics.eu");
    expect(body.csp["connect-src"]).toContain(
      "https://consent-api.service.consent.usercentrics.eu",
    );
    expect(body.csp["img-src"]).toContain("https://app.usercentrics.eu");
    expect(body.csp["frame-src"]).toEqual(["https://web.cmp.usercentrics.eu"]);
    expect(body.headerHtml).toContain("data-uniformen-settings-cookies");
  });

  test("every source is an exact origin, because some apps drop wildcard hosts", async () => {
    const body = await authed("?cookieBanner=true");
    expect(Object.values(body.csp).flat().join(" ")).not.toContain("*");
  });

  test("without it, there is no banner and no cookie section", async () => {
    const body = await authed();
    expect(body.headAssets).not.toContain("usercentrics");
    expect(JSON.stringify(body.csp)).not.toContain("usercentrics");
    expect(body.headerHtml).not.toContain("data-uniformen-settings-cookies");
  });
});

describe("/ssr settings dialog", () => {
  const authed = async (query = "") => {
    userInfoMock.respond = () =>
      Response.json({ sub: "auth0|test", name: "Navn Navnesen", email: "navn@entur.org" });
    // Use its own sub, because userinfo is cached by `tenant|sub` for the whole test run.
    const token = await signInternalToken({ sub: "auth0|settings-dialog" });
    return (await app.request(`/ssr${query}`, { headers: bearer(token) })).json();
  };

  test("without cookieBanner, availableLocales or themeSwitcher, there are no settings", async () => {
    const body = await authed();
    expect(body.headerHtml).not.toContain("data-uniformen-settings-open");
    expect(body.headerHtml).not.toContain("uniformen-settings-dialog");
  });

  test("each param turns the settings on", async () => {
    for (const query of ["?cookieBanner=true", "?availableLocales=nb-NO", "?themeSwitcher=true"]) {
      const body = await authed(query);
      expect(body.headerHtml).toContain("data-uniformen-settings-open");
      expect(body.headerHtml).toContain('id="uniformen-settings-dialog"');
    }
  });

  test("themeSwitcher shows the colour mode section and sets the saved mode", async () => {
    const body = await authed("?themeSwitcher=true");
    expect(body.headerHtml).toContain('name="uniformen-color-mode"');
    expect(body.headAssets).toContain("entur_color_mode");
    expect(body.csp["script-src"]).toHaveLength(3);
  });

  test("without themeSwitcher, the saved colour mode is not used", async () => {
    const body = await authed("?availableLocales=nb-NO");
    expect(body.headerHtml).not.toContain('name="uniformen-color-mode"');
    expect(body.headAssets).not.toContain("entur_color_mode");
    expect(body.csp["script-src"]).toHaveLength(2);
  });
});

describe("/ssr proxyUrl query param", () => {
  test("is put on the header for the browser scripts", async () => {
    const body = await (await app.request("/ssr?proxyUrl=/uniformen/api")).json();
    expect(body.headerHtml).toContain('data-uniformen-proxy-url="/uniformen/api"');
  });

  test("without it, the header has no proxy URL", async () => {
    const body = await (await app.request("/ssr")).json();
    expect(body.headerHtml).not.toContain("data-uniformen-proxy-url");
  });

  for (const value of [
    "https://evil.example/api",
    "//evil.example/api",
    "/\\evil.example",
    "javascript:alert(1)",
    "uniformen/api",
  ]) {
    test(`rejects ${value}`, async () => {
      const res = await app.request(`/ssr?proxyUrl=${encodeURIComponent(value)}`);
      expect(res.status).toBe(400);
    });
  }

  test("notifications get their id and no token", async () => {
    notificationMock.respond = () =>
      Response.json([
        {
          id: 123,
          referenceId: "7",
          created: "2026-10-01T09:00:00Z",
          authority: "internal",
          subject: "auth0|proxy-notifications",
          service: "PERMISSION_ADMIN",
          type: "ROLE_REQUEST",
          variant: "INFORMATION",
          messages: [{ language: "nob", title: "Tittel", body: "Melding" }],
        },
      ]);
    const body = await signedIn("auth0|proxy-notifications", "?proxyUrl=/uniformen/api");
    expect(body.headerHtml).toContain('data-uniformen-notification-id="123"');
    expect(body.headerHtml).toContain('data-uniformen-notification-reference-id="7"');
    expect(body.headerHtml).not.toContain("data-uniformen-notification-token");
  });

  test("the chat gets no token", async () => {
    const isOn = spyOn(aiAgentFlag, "isOn").mockResolvedValue(true);
    const body = await signedIn("auth0|proxy-chat", "?aiAgent=true&proxyUrl=/uniformen/api");
    expect(body.headerHtml).toContain('id="uniformen-chat-drawer"');
    expect(body.headerHtml).not.toContain("data-uniformen-chat-token=");
    expect(body.headerHtml).not.toContain("data-uniformen-chat-proxy-url");
    isOn.mockRestore();
  });
});
