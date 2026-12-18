import { describe, expect, test } from "bun:test";
import { app } from "../index";
import {
  previewChatAccessToken,
  previewIsEnturUser,
  previewNotifications,
  previewUser,
} from "./preview";
import { PreviewControls, previewCode } from "./PreviewControls";
import { renderComponentToString } from "./renderComponentToString";
import type { Environment } from "../config";

/** Requests the preview page. `chrome` is the part of the HTML before `<main>`. */
async function preview(query = "") {
  const res = await app.request(`/${query}`);
  const html = await res.text();
  // The controls in `<main>` repeat the query values. Tests that count matches use
  // `chrome`, so the controls are not counted.
  return { res, html, chrome: html.slice(0, html.indexOf("<main")) };
}

/** Returns the contents of each inline script. These are the blocks the CSP hashes must cover. */
async function scriptBlocks(html: string): Promise<string[]> {
  const blocks: string[] = [];
  let current = "";
  await new HTMLRewriter()
    .on("script", {
      text(chunk) {
        current += chunk.text;
        if (chunk.lastInTextNode) {
          blocks.push(current);
          current = "";
        }
      },
    })
    .transform(new Response(html))
    .text();
  return blocks;
}

async function sha256(source: string): Promise<string> {
  return `'sha256-${new Bun.CryptoHasher("sha256").update(source).digest("base64")}'`;
}

describe("preview page debug user", () => {
  test("debugUser renders the signed-in bar, with its menu", async () => {
    const { res, html, chrome } = await preview(
      "?debugUser=Navn+Navnesen&debugOrganisation=Testorganisasjon&logoutUrl=/auth/logout",
    );
    expect(res.status).toBe(200);
    expect(html).toContain('id="uniformen-user-menu-panel"');
    // The name appears on the chip and in the panel.
    expect(chrome.match(/Navn Navnesen/g)).toHaveLength(2);
    expect(html).toContain('class="uniformen-user-menu__subtitle">Testorganisasjon<');
    expect(html).toContain('href="/auth/logout"');
    expect((await scriptBlocks(html)).join("")).toContain("data-uniformen-user-menu-toggle");
  });

  // The page inlines the stylesheet, so these class names always appear in it as
  // selectors. The tests check for the `class="..."` attribute instead.
  test("debugOrganisation is optional", async () => {
    const { html } = await preview("?debugUser=Navne+Navnesen");
    expect(html).toContain('id="uniformen-user-menu-panel"');
    expect(html).not.toContain('class="uniformen-user-menu__subtitle"');
  });

  test("no debugUser renders the anonymous bar", async () => {
    const { html } = await preview("?loginUrl=/auth/login");
    expect(html).not.toContain('id="uniformen-user-menu-panel"');
    expect(html).not.toContain('class="uniformen-menu uniformen-user-menu ph-no-capture"');
    expect(html).toContain('href="/auth/login"');
  });

  test("the knob is the preview page's alone, never /ssr's", async () => {
    // If `/ssr` used this param, any consumer could show any name in the signed-in bar.
    const res = await app.request("/ssr?debugUser=Spoofet+Bruker&debugOrganisation=Spoofet+AS");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("Spoofet Bruker");
    expect(body.headerHtml).not.toContain("Spoofet AS");
    expect(body.headerHtml).not.toContain("uniformen-user-menu");
  });

  test("production renders nobody, whatever the URL says", async () => {
    // The test server runs as dev (see test/authTestSetup), so this test calls
    // previewUser with each environment directly.
    const query = { debugUser: "Navn Navnesen", debugOrganisation: "Entur" };
    expect(previewUser(query, "production")).toBeUndefined();
    for (const env of ["local", "dev", "staging"] satisfies Environment[]) {
      expect(previewUser(query, env)).toEqual({ name: "Navn Navnesen", subtitle: "Entur" });
    }
  });

  test("an empty or oversized value is rejected rather than rendered", async () => {
    for (const query of [
      "?debugUser=",
      "?debugOrganisation=",
      `?debugUser=${"a".repeat(121)}`,
      `?debugUser=Navn&debugOrganisation=${"a".repeat(121)}`,
    ]) {
      const { res } = await preview(query);
      expect(res.status).toBe(400);
    }
  });
});

describe("preview page debug Entur user", () => {
  test("debugEnturUser renders the environment chip, and the switcher with an app", async () => {
    const { res, html } = await preview("?debugEnturUser=true&app=nplan&debugUser=Navn");
    expect(res.status).toBe(200);
    expect(html).toContain('class="uniformen-env-badge__label">DEV');
    expect(html).toContain("data-uniformen-env-switcher-toggle");
    expect(html).toContain('id="uniformen-environment-switcher-panel"');
  });

  test("no param, or false, leaves the bar without one", async () => {
    for (const query of ["?app=nplan&debugUser=Navn", "?debugEnturUser=false&app=nplan"]) {
      const { html } = await preview(query);
      // The page inlines the stylesheet, so these class names always appear in it as
      // selectors. Check the attributes instead.
      expect(html).not.toContain('class="uniformen-env-badge');
      expect(html).not.toContain('data-uniformen-env-switcher-toggle="');
    }
  });

  test("the chip does not ride along with the debug user", async () => {
    const { html } = await preview("?debugUser=Navn+Navnesen&app=nplan");
    expect(html).toContain("Navn Navnesen");
    expect(html).not.toContain('class="uniformen-env-badge');
  });

  test("the knob is the preview page's alone, never /ssr's", async () => {
    const res = await app.request("/ssr?debugEnturUser=true&app=nplan");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headerHtml).not.toContain("uniformen-env-badge");
  });

  test("production renders no chip, whatever the URL says", async () => {
    const query = { debugUser: "Navn", debugEnturUser: "true" } as const;
    expect(previewIsEnturUser(query, "production")).toBe(false);
    for (const env of ["local", "dev", "staging"] satisfies Environment[]) {
      expect(previewIsEnturUser(query, env)).toBe(true);
      expect(previewIsEnturUser({ debugUser: "Navn" }, env)).toBe(false);
    }
  });

  test("without a debug user there is no chip, and the link leaves the param out", async () => {
    const { html } = await preview("?debugEnturUser=true&app=nplan");
    expect(html).not.toContain('class="uniformen-env-badge');
    expect(html).toContain(">/?app=nplan&amp;locale=nb-NO<");
    expect(previewIsEnturUser({ debugEnturUser: "true" }, "dev")).toBe(false);
  });

  test("anything other than true or false is rejected", async () => {
    for (const query of ["?debugEnturUser=yes", "?debugEnturUser=1", "?debugEnturUser="]) {
      expect((await preview(query)).res.status).toBe(400);
    }
  });
});

describe("preview page demo sidebar", () => {
  test("sidebar=true renders a sidebar with content to collapse", async () => {
    const { res, html } = await preview("?sidebar=true");
    expect(res.status).toBe(200);
    expect(html).toContain('class="preview-sidebar"');
    expect(html).toContain("Bestillinger");
    expect(html).toContain("data-preview-sidebar-close");
  });

  test("no param leaves the page without one", async () => {
    const { html } = await preview();
    expect(html).not.toContain('class="preview-sidebar"');
    // Check the rendered attribute, not the bare name. The page's own script always
    // contains the name.
    expect(html).not.toContain('data-preview-sidebar-close="');
  });

  test("the collapsed width is CSS off the root attribute, not script", async () => {
    const { html } = await preview("?sidebar=true");
    expect(html).toMatch(/:root\[data-uniformen-sidebar="collapsed"\] \.preview-sidebar/);
  });

  test("collapsing hides it from the a11y tree, not just from the eye", async () => {
    const { html } = await preview("?sidebar=true");
    const collapsed = html.match(
      /:root\[data-uniformen-sidebar="collapsed"\] \.preview-sidebar \{([^}]*)\}/,
    )?.[1];
    expect(collapsed).toContain("width: 0");
    expect(collapsed).toContain("visibility: hidden");
  });

  test("the demo's own close button writes the attribute, like any app would", async () => {
    const { html } = await preview("?sidebar=true");
    const closeHandler = (await scriptBlocks(html)).find((block) =>
      block.includes("data-preview-sidebar-close"),
    );
    expect(closeHandler).toContain('setAttribute("data-uniformen-sidebar", "collapsed")');
    expect(closeHandler).not.toContain("uniformen:sidebar");
  });

  test("every inline script the page renders is hashed in its own CSP", async () => {
    const { res, html } = await preview("?sidebar=true");
    const csp = res.headers.get("content-security-policy") ?? "";
    const blocks = await scriptBlocks(html);
    expect(blocks).toHaveLength(3);
    for (const block of blocks) expect(csp).toContain(await sha256(block));
  });

  test("the page is never stored", async () => {
    const { res } = await preview("?debugUser=Navn+Navnesen");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("preview page simple", () => {
  test("the page previews the barebones bar, signed in and out", async () => {
    const anonymous = await preview("?simple=true&app=partner&loginUrl=/auth/login");
    expect(anonymous.res.status).toBe(200);
    expect(anonymous.html).toContain('href="/auth/login"');
    expect(anonymous.html).not.toContain('aria-label="Apper"');

    const signedIn = await preview("?simple=true&debugUser=Navn+Navnesen&logoutUrl=/auth/logout");
    expect(signedIn.html).toContain("Navn Navnesen");
    expect(signedIn.html).toContain('href="/auth/logout"');
    expect(signedIn.html).not.toContain("Mine tilganger");
  });

  test("simple wins over sidebar, so the demo sidebar goes with the control", async () => {
    const { html } = await preview("?simple=true&sidebar=true");
    // Check the rendered attribute, not the bare name. The head script always
    // contains the name.
    expect(html).not.toContain('data-uniformen-sidebar-toggle="');
    expect(html).not.toContain('class="preview-sidebar"');
    expect(html).not.toContain('data-preview-sidebar-close="');
  });
});

describe("preview page hideNotifications", () => {
  test("the signed-in preview loses the button, and keeps the rest of the bar", async () => {
    const { html } = await preview("?hideNotifications=true&debugUser=Navn+Navnesen&app=partner");
    // Look for the button's label, not the attribute name. The stylesheet and the
    // handler mention the attribute on every page.
    expect(html).not.toContain('aria-label="Varsler"');
    expect(html).toContain('aria-label="Apper"');
  });

  test("without it the button is there", async () => {
    const { html } = await preview("?debugUser=Navn+Navnesen");
    expect(html).toContain('aria-label="Varsler"');
  });

  test("the copyable link carries it", async () => {
    const { html } = await preview("?hideNotifications=true");
    expect(html).toContain(">/?hideNotifications=true&amp;locale=nb-NO<");
  });

  test("the control is also in production, because production reads the parameter", async () => {
    const query = { locale: "nb-NO", hideNotifications: "true" } as const;
    const prod = await renderComponentToString(
      <PreviewControls query={query} environment="production" />,
    );
    expect(prod).toContain('name="notifications" value="hidden" checked=""');
    expect(prod).toContain('name="hideNotifications" value="true" data-preview-hide-notifications');
    expect(prod).not.toContain('name="debugNotifications"');
    expect(prod).toContain(">/?hideNotifications=true&amp;locale=nb-NO<");
  });
});

describe("preview page contrast", () => {
  test("the page behind the header goes dark with the bar", async () => {
    const { html } = await preview("?contrast=true");
    expect(html).toContain('class="uniformen-top-nav uniformen-contrast"');
    expect(html).toContain('<body class="preview--contrast">');
  });

  // Check the class attribute on the header, not the class name anywhere on the page.
  // The page inlines the stylesheet, which always contains the contrast rules.
  test("without it the page and the bar are both light", async () => {
    const { html } = await preview();
    expect(html).toContain('class="uniformen-top-nav"');
    expect(html).toContain("<body>");
  });

  test("the copyable link carries it", async () => {
    const { html } = await preview("?contrast=true");
    expect(html).toContain("contrast=true");
  });
});

describe("preview page aiAgent", () => {
  test("aiAgent=true checks the control and is kept in the copyable link", async () => {
    const { res, html, chrome } = await preview("?aiAgent=true");
    expect(res.status).toBe(200);
    expect(html).toContain('name="aiAgent" value="true" checked=""');
    expect(html).toContain(">/?aiAgent=true&amp;locale=nb-NO<");
    expect(chrome).toContain("data-uniformen-ai-agent-toggle");
  });

  test("aiAgent=false leaves the control unchecked and the link without it", async () => {
    const { res, html, chrome } = await preview("?aiAgent=false");
    expect(res.status).toBe(200);
    expect(html).toContain('name="aiAgent" value="true"/>');
    expect(html).toContain(">/?locale=nb-NO<");
    expect(chrome).not.toContain("data-uniformen-ai-agent-toggle");
  });

  test("anything other than true or false is rejected", async () => {
    for (const query of ["?aiAgent=yes", "?aiAgent=1", "?aiAgent="]) {
      expect((await preview(query)).res.status).toBe(400);
    }
  });

  test("only local development gets a chat token, and only for a debug user", async () => {
    const query = { debugUser: "Test", aiAgent: "true" } as const;
    expect(await previewChatAccessToken(query, "local")).toEqual({
      url: expect.stringMatching(/\/chat-proxy$/),
      token: expect.any(String),
    });
    for (const env of ["dev", "staging", "production"] as const) {
      expect(await previewChatAccessToken(query, env)).toBeUndefined();
    }
    expect(await previewChatAccessToken({ aiAgent: "true" }, "local")).toBeUndefined();
    expect(
      await previewChatAccessToken({ debugUser: "Test", aiAgent: "false" }, "local"),
    ).toBeUndefined();
  });

  test("the drawer on the dev preview page has no chat token", async () => {
    const { chrome } = await preview("?aiAgent=true&debugUser=Test");
    expect(chrome).not.toContain("data-uniformen-chat-token");
  });
});

describe("preview page dark mode", () => {
  test("colorMode=dark sets the attribute on the page, the way an app does", async () => {
    const { html } = await preview("?colorMode=dark");
    expect(html).toContain('<html lang="nb-NO" data-color-mode="dark">');
    expect(html).toContain('name="colorMode" value="dark" checked=""');
  });

  test("without it the page has no colour mode", async () => {
    const { html } = await preview();
    expect(html).toContain('<html lang="nb-NO">');
  });

  test("the copyable link carries it", async () => {
    const { html } = await preview("?colorMode=dark");
    expect(html).toContain("colorMode=dark");
  });

  test("anything other than light or dark is rejected", async () => {
    expect((await preview("?colorMode=auto")).res.status).toBe(400);
  });
});

describe("preview page controls", () => {
  test("the parameters are on the page, as a form that sets them", async () => {
    const { html } = await preview();
    expect(html).toContain('<form class="preview-controls__form" method="get" action="/"');
    for (const param of [
      "app",
      "sidebar",
      "simple",
      "contrast",
      "locale",
      "availableLocales",
      "debugUser",
    ]) {
      expect(html).toContain(`name="${param}"`);
    }
    expect(html).toContain('value="ops-center"');
    expect(html).toContain('value="nn-NO"');
  });

  test("the controls come back set from the query the server validated", async () => {
    const { html } = await preview(
      "?app=nplan&sidebar=true&locale=en-GB&availableLocales=nb-NO&availableLocales=en-GB&debugUser=Navn",
    );
    expect(html).toContain('<option value="nplan" selected="">');
    expect(html).toContain('name="sidebar" value="true" checked=""');
    expect(html).toContain('name="locale" value="en-GB" checked=""');
    expect(html).toContain('name="availableLocales" value="nb-NO" checked=""');
    expect(html).toContain('name="availableLocales" value="nn-NO"/>');
    expect(html).toContain('name="debugUser" value="Navn"');
  });

  test("an empty control is dropped rather than submitted as a rejected value", async () => {
    const { html } = await preview();
    const handler = (await scriptBlocks(html)).find((block) =>
      block.includes("data-preview-controls"),
    );
    expect(handler).toContain("field.disabled");
    for (const query of ["?app=", "?debugUser="]) {
      expect((await preview(query)).res.status).toBe(400);
    }
  });

  test("the language being rendered is locked into availableLocales", async () => {
    const { html } = await preview("?locale=nn-NO&availableLocales=nn-NO&availableLocales=en-GB");
    expect(html).toContain('<input type="checkbox" checked="" disabled=""/>');
    expect(html).toContain('<input type="hidden" name="availableLocales" value="nn-NO"');
    expect(html).not.toContain('name="availableLocales" value="nn-NO" checked=""');
    expect(html).toContain('name="availableLocales" value="en-GB" checked=""');
    expect(html).toContain('name="availableLocales" value="nb-NO"/>');
  });

  test("picking a language adds it to the list rather than sending a 400", async () => {
    expect((await preview("?locale=nn-NO&availableLocales=nb-NO")).res.status).toBe(400);
    const handler = (await scriptBlocks((await preview()).html)).find((block) =>
      block.includes("data-preview-controls"),
    );
    expect(handler).toContain("input[name=locale]:checked");
    expect(handler).toContain("box.checked =");
  });

  test("the locked language alone is no list, and is dropped on the way out", async () => {
    const { html } = await preview();
    expect(html).toContain('<input type="checkbox" checked="" disabled=""/>');
    expect(html).not.toContain('aria-checked="true" lang="nb-NO"');
    expect(html).toContain(">/?locale=nb-NO<");
    const handler = (await scriptBlocks(html)).find((block) =>
      block.includes("data-preview-controls"),
    );
    expect(handler).toContain("data-preview-locale");
    expect(handler).toContain("locked.disabled");
  });

  test("a control sits in the box for the part of the bar it changes", async () => {
    const { html } = await preview();
    const sections = html.split(/class="preview-controls__section preview-controls__section--/);
    const where = (param: string) =>
      sections.find((section) => section.includes(`name="${param}"`))?.match(/^[a-z]+/)?.[0];
    for (const param of ["app", "sidebar"]) expect(where(param)).toBe("left");
    for (const param of [
      "locale",
      "availableLocales",
      "aiAgent",
      "notifications",
      "hideNotifications",
      "debugNotifications",
    ]) {
      expect(where(param)).toBe("right");
    }
    for (const param of [
      "viewer",
      "debugUser",
      "debugOrganisation",
      "debugEnturUser",
      "loginUrl",
    ]) {
      expect(where(param)).toBe("viewer");
    }
    expect(where("logoutUrl")).toBeUndefined();
    const signedIn = (await preview("?debugUser=Navn")).html.split(
      /class="preview-controls__section preview-controls__section--/,
    );
    const logout = signedIn.find((section) => section.includes('name="logoutUrl"'));
    expect(logout?.match(/^[a-z]+/)?.[0]).toBe("viewer");
    for (const param of ["simple", "contrast", "colorMode"]) expect(where(param)).toBe("page");
  });

  test("a change applies itself, and the reload it costs keeps the focus", async () => {
    const handler = (await scriptBlocks((await preview()).html)).find((block) =>
      block.includes("data-preview-controls"),
    );
    expect(handler).toContain('addEventListener("change"');
    expect(handler).toContain("requestSubmit()");
    expect(handler).toContain("sessionStorage.setItem");
    expect(handler).toContain("sessionStorage.removeItem");
    expect(handler).toContain(".focus(");
    expect(handler).toContain("window.scrollTo");
  });

  test("the page prints the query it validated, not the URL it was asked for", async () => {
    const { html } = await preview("?sidebar=false&app=nplan&nonsense=1&locale=nb-NO");
    expect(html).toContain(">/?app=nplan&amp;locale=nb-NO<");
    expect(html).not.toContain("nonsense");
  });

  test("loginUrl reaches the bar, and the URL it was set from", async () => {
    const { html } = await preview("?loginUrl=/oauth/start");
    expect(html).toContain('href="/oauth/start"');
    expect(html).toContain(">/?loginUrl=%2Foauth%2Fstart&amp;locale=nb-NO<");
  });

  test("logoutUrl reaches the menu, and the URL it was set from", async () => {
    const { html } = await preview("?debugUser=Navn+Navnesen&logoutUrl=/oauth/end");
    expect(html).toContain('href="/oauth/end"');
    expect(html).toContain(
      ">/?logoutUrl=%2Foauth%2Fend&amp;locale=nb-NO&amp;debugUser=Navn+Navnesen<",
    );
  });

  test("the copy button copies the printed URL, address bar or not", async () => {
    const handler = (await scriptBlocks((await preview()).html)).find((block) =>
      block.includes("data-preview-copy"),
    );
    expect(handler).toContain("data-preview-url");
    expect(handler).toContain("clipboard.writeText");
  });

  test("production is given no knob it ignores", async () => {
    const query = { locale: "nb-NO", debugUser: "Navn", debugEnturUser: "true" } as const;
    const prod = await renderComponentToString(
      <PreviewControls query={query} environment="production" />,
    );
    expect(prod).not.toContain("debugUser");
    expect(prod).not.toContain("debugEnturUser");
    expect(prod).toContain(">/?locale=nb-NO<");

    const dev = await renderComponentToString(<PreviewControls query={query} environment="dev" />);
    expect(dev).toContain('name="debugUser" value="Navn"');
    expect(dev).toContain(">/?locale=nb-NO&amp;debugUser=Navn&amp;debugEnturUser=true<");
  });
});

describe("preview page viewer", () => {
  test("the query picks one of the three viewers", async () => {
    const checked = async (query: string) =>
      (await preview(query)).html.match(/name="viewer" value="([a-z]+)" checked=""/)?.[1];
    expect(await checked("")).toBe("anonymous");
    expect(await checked("?debugUser=Navn")).toBe("external");
    expect(await checked("?debugUser=Navn&debugEnturUser=true")).toBe("entur");
    expect(await checked("?debugEnturUser=true")).toBe("anonymous");
  });

  test("the name fields are hidden and not submitted without a signed-in user", async () => {
    const anonymous = (await preview()).html;
    expect(anonymous).toMatch(/<fieldset class="preview-controls__person" hidden="" disabled=""/);
    expect(anonymous).toContain('name="debugEnturUser" value="true" disabled=""');

    const entur = (await preview("?debugUser=Navn&debugEnturUser=true")).html;
    expect(entur).toContain('<fieldset class="preview-controls__person" data-preview-person');
    expect(entur).toContain('name="debugEnturUser" value="true" data-preview-entur');
  });

  test("the page script turns the choices into parameters before it submits", async () => {
    const handler = (await scriptBlocks((await preview()).html)).find((block) =>
      block.includes("data-preview-controls"),
    );
    expect(handler).toContain("[data-preview-viewer]:checked");
    expect(handler).toContain("person.disabled");
    expect(handler).toContain("entur.disabled");
    expect(handler).toContain("[data-preview-notifications]:checked");
    expect(handler).toContain("helper.disabled");
  });

  test("a picked user without a name gets the default name", async () => {
    const { html } = await preview();
    expect(html).toContain('data-default="Navn Navnesen"');
  });
});

describe("preview page notifications control", () => {
  test("one choice covers both the button and the amount", async () => {
    const checked = async (query: string) =>
      (await preview(query)).html.match(/name="notifications" value="([a-z]+)" checked=""/)?.[1];
    expect(await checked("?debugUser=Navn")).toBe("max");
    expect(await checked("?debugUser=Navn&debugNotifications=some")).toBe("some");
    expect(await checked("?debugUser=Navn&hideNotifications=true")).toBe("hidden");
  });

  test("the copyable link keeps an amount other than the default", async () => {
    const { html } = await preview("?debugUser=Navn&debugNotifications=none");
    expect(html).toContain("debugNotifications=none");
    expect((await preview("?debugUser=Navn&debugNotifications=max")).html).not.toContain(
      "debugNotifications=max",
    );
  });
});

describe("preview page inactive controls", () => {
  test("a control that has no effect says why", async () => {
    const simple = (await preview("?simple=true")).html;
    expect(simple.match(/Skjult fordi «Enkel side» er på\./g)?.length).toBe(3);
    expect((await preview()).html).toContain("Vises bare for innlogget bruker.");
    expect((await preview("?debugUser=Navn")).html).not.toContain(
      "Vises bare for innlogget bruker.",
    );
  });

  test("only the link for the current viewer is shown, and the other one is kept", async () => {
    const anonymous = (await preview("?logoutUrl=/auth/logout")).html;
    expect(anonymous).toContain('name="loginUrl"');
    expect(anonymous).toContain('<input type="hidden" name="logoutUrl" value="/auth/logout"/>');

    const signedIn = (await preview("?debugUser=Navn&loginUrl=/auth/login")).html;
    expect(signedIn).toContain('<input type="hidden" name="loginUrl" value="/auth/login"/>');
    expect(signedIn).toContain('name="logoutUrlOn" value="true" data-preview-link="logoutUrl"');
  });

  test("one click turns a link on with a default path", async () => {
    const off = (await preview()).html;
    expect(off).toContain('name="loginUrlOn" value="true" data-preview-link="loginUrl"');
    expect(off).toContain(
      '<input type="hidden" name="loginUrl" value="/auth/login" disabled="" data-default="/auth/login"/>',
    );

    const on = (await preview("?loginUrl=/oauth/start")).html;
    expect(on).toContain('name="loginUrlOn" value="true" checked=""');
    expect(on).toContain('type="text" name="loginUrl" value="/oauth/start"');

    const handler = (await scriptBlocks(off)).find((block) => block.includes("data-preview-link"));
    expect(handler).toContain("path.disabled = !toggle.checked");
  });
});

describe("preview page rejected query", () => {
  test("the page is rendered with the defaults and the error, still with status 400", async () => {
    const { res, html } = await preview("?app=finnes-ikke&sidebar=true");
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("content-security-policy")).toContain("script-src");
    expect(html).toContain('class="preview-controls__error" role="alert"');
    expect(html).toContain("app:");
    expect(html).not.toContain('class="preview-sidebar"');
  });
});

describe("preview page sticky bar", () => {
  test("the bar stays in view while the controls scroll", async () => {
    const { html } = await preview();
    expect(html).toMatch(/#top-navigation \{\s*position: sticky;/);
  });
});

describe("preview page locale", () => {
  test("the page is marked with the language the chrome is rendered in", async () => {
    expect((await preview()).html).toContain('<html lang="nb-NO">');
    expect((await preview("?locale=en-GB")).html).toContain('<html lang="en-GB">');
    expect((await preview("?locale=nn-NO")).html).toContain('<html lang="nn-NO">');
  });

  test("without locale, picks the language the same way as /ssr", async () => {
    const { html } = await preview("?availableLocales=en-GB&availableLocales=nn-NO");
    expect(html).toContain('<html lang="en-GB">');
  });

  test("availableLocales renders the switcher, checked at the language the page is in", async () => {
    const { html } = await preview(
      "?locale=en-GB&availableLocales=nb-NO&availableLocales=en-GB&debugUser=Navn",
    );
    expect(html).toContain("uniformen-locale-menu");
    expect(html).toContain('aria-checked="true" lang="en-GB"');
    expect(html).toContain('aria-checked="false" lang="nb-NO"');
  });

  test("an anonymous preview gets the standalone chip, so a login page can be looked at", async () => {
    const { html } = await preview("?simple=true&availableLocales=nb-NO&availableLocales=en-GB");
    expect(html).toContain("data-uniformen-locale-switcher-toggle");
    expect(html).toContain('aria-label="Språk / Language: Norsk bokmål"');
  });

  test("the page finishes a pick the way an app does: persist, then load a new document", async () => {
    const { html } = await preview("?availableLocales=nb-NO&availableLocales=en-GB&debugUser=Navn");
    const handler = (await scriptBlocks(html)).find((block) =>
      block.includes('addEventListener("uniformen:locale"'),
    );
    expect(handler).toContain('searchParams.set("locale"');
    expect(handler).toContain("location.assign");
  });

  test("every inline script is still hashed on a page with no sidebar", async () => {
    const { res, html } = await preview(
      "?availableLocales=nb-NO&availableLocales=en-GB&debugUser=Navn",
    );
    const csp = res.headers.get("content-security-policy") ?? "";
    const blocks = await scriptBlocks(html);
    expect(blocks).toHaveLength(3);
    for (const block of blocks) expect(csp).toContain(await sha256(block));
  });

  test("the locale reaches the chrome the page renders", async () => {
    const { html } = await preview("?locale=en-GB&debugUser=Navn+Navnesen&logoutUrl=/auth/logout");
    expect(html).toContain(">Log out<");
  });
});

describe("preview page code example", () => {
  test("the code has the selected parameters, without defaults or debug parameters", () => {
    const code = previewCode(
      {
        app: "partner",
        sidebar: "true",
        simple: "false",
        locale: "en-GB",
        availableLocales: ["nb-NO", "en-GB"],
        loginUrl: "/auth/login",
        debugUser: "Navn",
      },
      "layout",
      "dev",
    );
    expect(code).toBe(
      [
        'import { fetchUniformenLayout } from "@entur/uniformen";',
        "",
        "const layout = await fetchUniformenLayout({",
        "  token, // the signed-in user's Auth0 access token",
        '  environment: "dev",',
        "  params: {",
        '    app: "partner",',
        '    locale: "en-GB",',
        '    availableLocales: ["nb-NO", "en-GB"],',
        "    sidebar: true,",
        '    loginUrl: "/auth/login",',
        "  },",
        "});",
      ].join("\n"),
    );
  });

  test("aiAgent=true adds aiAgent: true, and aiAgent=false leaves it out", () => {
    expect(previewCode({ locale: "nb-NO", aiAgent: "true" }, "layout", "dev")).toContain(
      "    aiAgent: true,",
    );
    expect(previewCode({ locale: "nb-NO", aiAgent: "false" }, "layout", "dev")).not.toContain(
      "aiAgent",
    );
  });

  test("the React example imports the adapter", () => {
    const code = previewCode({ locale: "nb-NO" }, "react", "staging");
    expect(code).toContain('import { fetchUniformenComponents } from "@entur/uniformen/react";');
    expect(code).toContain("const { HeadAssets, Header, Scripts, csp } = await");
    expect(code).toContain('environment: "staging"');
  });

  test("proxyUrl reaches the snippet", () => {
    const code = previewCode({ locale: "nb-NO", proxyUrl: "/uniformen/api" }, "layout", "dev");
    expect(code).toContain('proxyUrl: "/uniformen/api",');
    expect(previewCode({ locale: "nb-NO" }, "layout", "dev")).not.toContain("proxyUrl");
  });

  test("proxyUrl has a box for a signed-in viewer, and is kept for an anonymous one", async () => {
    const signedIn = (await preview("?debugUser=Navn")).html;
    expect(signedIn).toContain('name="proxyUrlOn" value="true" data-preview-link="proxyUrl"');

    const anonymous = (await preview("?proxyUrl=/uniformen/api")).html;
    expect(anonymous).toContain('<input type="hidden" name="proxyUrl" value="/uniformen/api"/>');
    // The page has no app server to forward to, so the bar keeps the direct routes.
    expect(anonymous).not.toContain('data-uniformen-proxy-url="');
  });

  test("hideNotifications reaches the snippet, so it renders the bar on the page", () => {
    const code = previewCode({ locale: "nb-NO", hideNotifications: "true" }, "layout", "dev");
    expect(code).toContain("hideNotifications: true,");
    expect(previewCode({ locale: "nb-NO" }, "layout", "dev")).not.toContain("hideNotifications");
  });

  test("production is left out, because it is the package's default", () => {
    expect(previewCode({ locale: "nb-NO" }, "layout", "production")).not.toContain("environment");
  });

  test("the page shows both examples for the query, with a copy button", async () => {
    const { html } = await preview("?app=nplan&contrast=true");
    expect(html).toContain('data-preview-code="layout"');
    expect(html).toContain('data-preview-code="react"');
    expect(html).toContain("app: &quot;nplan&quot;,");
    expect(html).toContain("contrast: true,");
    expect(html).toContain("data-preview-copy-code");
  });
});

describe("preview notifications", () => {
  // Without this, a developer with DEV_ACCESS_TOKEN in .env gets their own
  // notifications here and the test checks the wrong list.
  const withoutDevToken = async <T,>(run: () => Promise<T>): Promise<T> => {
    const devToken = process.env["DEV_ACCESS_TOKEN"];
    delete process.env["DEV_ACCESS_TOKEN"];
    try {
      return await run();
    } finally {
      if (devToken !== undefined) process.env["DEV_ACCESS_TOKEN"] = devToken;
    }
  };

  test("the made-up notifications carry no token, so a click deletes nothing", async () => {
    const notifications = await withoutDevToken(() => previewNotifications({}));

    expect(notifications?.items.length).toBeGreaterThan(0);
    for (const notification of notifications?.items ?? []) {
      expect(notification.markAsReadToken).toBeUndefined();
    }
  });

  test("the preview page renders no token attribute", async () => {
    const { html } = await withoutDevToken(() => preview("?debugUser=Navn+Navnesen"));

    expect(html).toContain("uniformen-notifications-menu__item");
    // The inline handler mentions the attribute name, so look for it as an attribute.
    expect(html).not.toContain('data-uniformen-notification-token="');
  });

  test("the page may call uniformen, so the notification request is not blocked", async () => {
    const { res } = await preview("?debugUser=Navn+Navnesen");

    expect(res.headers.get("content-security-policy")).toContain("connect-src 'self' ");
  });
});
