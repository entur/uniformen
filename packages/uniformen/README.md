# @entur/uniformen

Client library for the Uniformen layout service. It fetches the shared header and head assets from Uniformen, and it provides React components that render them in your app.

The service renders the layout, so changes to the header reach your app
without a new release of this package. These changes are listed in
[the service changelog](https://github.com/entur/uniformen/blob/main/CHANGELOG.md).

## What it does

Uniformen is the shared header for Entur's portal applications. This package fetches the SSR layout from the Uniformen service and gives you typed data and React components to add it to your application.

The fetched layout contains:

- **`headerHtml`** — rendered HTML for the top navigation
- **`headAssets`** — raw HTML (`<link>`/`<style>` tags) to add to `<head>`
- **`scripts`** — raw `<script>` HTML to add before `</body>`
- **`csp`** — CSP sources per directive (for example `{ "style-src": [...], "script-src": [...] }`) to merge into the Content-Security-Policy header of your page
- **`locale`** — the language the header is rendered in, for example `"nb-NO"`
- **`preferences`** — the language and colour mode a signed-in user has saved, for example `{ locale: "en-GB", colorMode: "dark" }`. Only there when the user has saved something. See [Saved language and colour mode](#saved-language-and-colour-mode)

## Installation

```sh
npm install @entur/uniformen
# or
bun add @entur/uniformen
```

The package needs React 18 or later as a peer dependency.

## Usage

### Fetch the layout

```ts
import { fetchUniformenLayout } from "@entur/uniformen";

const layout = await fetchUniformenLayout({
  token, // the signed-in user's Auth0 access token
  environment: "dev", // the Uniformen of the environment this app runs in
  params: {
    app: "partner",
    sidebar: true,
    locale: "nb-NO",
    availableLocales: ["nb-NO", "en-GB"],
    loginUrl: "/auth/login", // where the login link points when there is no token
    logoutUrl: "/auth/logout", // where the user menu's logout row points
  },
});

export default function app() {
  return html`
    <html lang="nb-NO">
      <head>
        ${layout.headAssets}
      </head>
      <body>
        ${layout.headerHtml}
        <main>{/* your app */}</main>
        ${layout.scripts}
      </body>
    </html>
`;
```

Pass the options as one object:

```ts
const layout = await fetchUniformenLayout({
  token, // Auth0 access token; adds the user to the nav
  environment: "dev", // "local" | "dev" | "staging" | "production" (default)
  params: { app: "partner", sidebar: true, locale: "nb-NO" }, // query params for the SSR endpoint
  timeoutMs: 1000, // how long to wait for the service (default)
});
```

`timeoutMs` (`number`, default `1000`) is how many milliseconds to wait for the
service, retry included. When the timeout is reached, the call handles it like every
other failure. See [Caching and failures](#caching-and-failures). Your page can then
render without the header instead of waiting for it.

`params.app` is the portal application that asks for the layout. The top bar shows the app name next to the Entur logo. The app switcher marks this application as the current one, unless the application is unlisted. An unknown value makes the service answer `400`, and the call returns `null`.

Params with an `undefined` value are left out of the query string. Array params are
sent as a repeated key (`?key=a&key=b`).

The app switcher is only shown to signed-in users. It links to the other portal
applications in the environment you fetched the layout from. For example, a `dev`
layout links to the dev instances, never to production.

The environment badge next to the logo is only shown to users in the Entur
organisation. You do not need to send anything for this, because the service reads
it from the token you pass. Other users see the top bar without the badge, but they
still see the colored strip along the top that shows the page is not production.
When `app` is set and your application is deployed in the environment the layout
comes from, the badge is a button. It opens a list of links to your application in
each environment it is deployed to. Otherwise the badge is a plain label.

`params.sidebar` (`boolean`, default `false`) shows a collapse button at the far
left of the top bar. Only set it if your app has a side navigation. Uniformen renders
the button, and your app renders the sidebar. See [Sidebar](#sidebar) for details.

`params.simple` (`boolean`, default `false`) hides the app switcher, notifications,
the sidebar button and "Mine tilganger". The top bar then shows the logo, the app
name and the login link from `params.loginUrl`, or the user's name with a menu that
only has the `params.logoutUrl` row. It overrides `params.sidebar`.

`params.hideNotifications` (`boolean`, default `false`) renders the top bar without
the notifications button, and the service does not look up the user's notifications.
Use it in an app that shows its own notifications, so the page does not have two
lists. With `params.simple` set, the button is hidden anyway.

`params.loginUrl` (`string`) is the path the "Logg inn" link in the top bar points
to when no `token` is passed. If you leave it out, no login link is shown. It must be
a path on your own origin. An absolute URL, `//host` or `javascript:` makes the
service answer `400`, and the call returns `null`.

`params.logoutUrl` (`string`) is the path the "Logg ut" row in the user menu points
to when a `token` is passed. If you leave it out, no logout row is shown. It must be
a path on your own origin. An absolute URL, `//host` or `javascript:` makes the
service answer `400`, and the call returns `null`.

`params.proxyUrl` (`string`) is the path in your app where the top bar sends its
requests, such as marking a notification as read or asking the chat a question. Mount
the proxy on the same path. See [Proxy](#proxy). If you leave it out, the browser
calls Uniformen directly. It must be a path on your own origin. An absolute URL,
`//host` or `javascript:` makes the service answer `400`, and the call returns `null`.

`params.locale` (BCP 47: `"nb-NO" | "nn-NO" | "en-GB"`) is the language of the
header. App names and environment labels are not translated. The tag must match
exactly. For example, `"nb"` makes the service answer `400`. If you leave it out,
Uniformen picks the language, see [Saved language and colour mode](#saved-language-and-colour-mode).
The layout's `locale` says which language the header uses. Set `<html lang>` to the
same value.

`params.availableLocales` (`Locale[]`) shows a language switcher with exactly these
tags, in this order. If you leave it out or pass an empty list, no switcher is shown.
See [Language](#language) for where it is shown and which values are accepted.

The same options apply to `fetchUniformenComponents` below.

### React adapter

```tsx
import { fetchUniformenComponents } from "@entur/uniformen/react";

const { HeadAssets, Header, Scripts, csp } = await fetchUniformenComponents({
  token,
  environment: "dev",
  params: { app: "partner", sidebar: true, locale: "nb-NO" },
});

export default function App() {
  return (
    <>
      <head>
        <HeadAssets />
      </head>
      <body>
        <Header />
        <main>{/* your app */}</main>
        <Scripts />
      </body>
    </>
  );
}
```

If the layout fetch fails, all components render nothing, `csp` is `{}`, and there
is no `locale` or `preferences`.

The adapter parses the layout HTML into real React elements.

`csp` is the same `Record<string, string[]>` that `fetchUniformenLayout` returns, so
you only need one fetch to set a `Content-Security-Policy` header. Merge these
sources into your own directives. `locale` and `preferences` are also the same as in
the layout.

- Place `<HeadAssets />` inside `<head>`.
- Place `<Header />` inside `<body>` before `<main>`.
- Place `<Scripts />` inside `<body>` as the last element.

### Footer

Uniformen does not render a footer. If your app needs one, use the
[Footer from the design system](https://linje.entur.no/komponenter/navigasjon/footer/beta).

### Using with Next.js

With Next.js, pass `Script` as the `loader` prop to `<HeadAssets>` and `<Scripts>`.
Otherwise Next.js can change the order in which scripts run, so scripts and components load in the wrong order.

```tsx
import Script from "next/script";

// The head script sets the sidebar state before the first paint, so it must be in
// the initial HTML. The default Next.js strategy adds scripts after hydration, and
// the user would see the sidebar jump.
const BeforeInteractiveScript: typeof Script = (props) => <Script {...props} strategy="beforeInteractive" />;

<head>
  <HeadAssets loader={BeforeInteractiveScript} />
</head>
<body>
  <Header />
  <main>{/* your app */}</main>
  <Scripts loader={Script} />
</body>;
```

## Caching and failures

`fetchUniformenLayout` keeps layouts in memory in your server process. Each
combination of `environment` and `params` has its own entry.

- An anonymous layout (no `token`) is used from memory for as long as the service's
  `Cache-Control: max-age` allows. Today that is 60 seconds. After that, the next call
  fetches it again.
- A signed-in layout contains the user's name, so it is fetched on every call. The
  package keeps the last one for each token, for one hour, and only uses it when the
  fetch fails. It stores a SHA-256 hash of the token, not the token itself.
- If a request fails with a network error or a `5xx` status, the package tries once
  more within the same `timeoutMs`. A `4xx` status is not retried.
- If the fetch fails, the call returns the last layout it got for the same options,
  and for a signed-in user also the same token. An anonymous layout is kept for this
  for one day. If there is no such layout, the call returns `null`.
- Calls with the same options, and for a signed-in user the same token, that run
  at the same time share one request to Uniformen. A call that joins a running
  request also uses that request's `timeoutMs`.
- The memory holds at most 100 anonymous and 100 signed-in layouts. When one of
  them is full, the layout that was used least recently is removed. Expired layouts
  are removed every time a new layout is stored, so a signed-in layout is gone soon
  after its hour, even if the user does not come back.
- Each layout you get is your own copy, so you can add your own sources to
  `layout.csp` without changing the cached layout.

To fetch new layouts at once, for example after a Uniformen deploy, call
`clearUniformenLayoutCache()`.

Every request sends an `X-Uniformen-Client` header with the package name and
version, for example `@entur/uniformen@0.15.0`. The service uses it to see which
versions are in use.

Set `consumerApp` to your app's id, usually the same value as `params.app`. The
package sends it in an `X-Uniformen-Consumer` header. The service uses it only to
see which apps call it, and it does not change the layout. Unlike `params.app`, it
does not show your app's name in the bar, so set it also on pages that leave out
`params.app`.

## Proxy

Some things in the top bar make a request when the user uses them: a click on a
notification marks it as read, and the chat sends the user's question. Send these
requests through a proxy in your own server. The browser then calls your app's origin
with your session cookie, and the proxy adds the user's access token. The token never
reaches the browser, and your `connect-src` does not need Uniformen.

1. Mount the proxy on `/uniformen/api/*` in your server, for every method.
2. Pass `params.proxyUrl: "/uniformen/api"` when you fetch the layout.

The proxy sends every request under the path to the Uniformen of `environment`, with
the user's token. It forwards `GET`, `POST`, `PUT`, `PATCH` and `DELETE` unchanged,
and has no list of routes. A new route in the top bar therefore needs no change in
your app and no new version of this package, as long as you mount the proxy on all
five methods. The proxy does not send your app's cookies or other headers. It
requires the header `X-Uniformen: 1`, rejects a request whose `Sec-Fetch-Site` is not
`same-origin`. The proxy itself never answers a CORS preflight, but a CORS
middleware in your app may answer it first. That is safe, because the browser still
sends `Sec-Fetch-Site`, and the proxy rejects any other value than `same-origin`.
It answers `401` itself when `getAccessToken` returns no token.

Create the proxy once. It takes a Fetch `Request` and returns a `Response`.
`getAccessToken` reads the token from wherever your app keeps the session:

```ts
import { createUniformenProxy } from "@entur/uniformen/proxy";

// Next.js App Router: app/uniformen/api/[...path]/route.ts
const proxy = createUniformenProxy({
  environment: "dev",
  getAccessToken: async () => (await auth())?.accessToken,
});
export const { GET, POST, PUT, PATCH, DELETE } = proxy.routes;

// TanStack Start: src/routes/uniformen/api/$.ts
const proxy = createUniformenProxy({
  environment: "dev",
  getAccessToken: async () => (await getSession()).accessToken,
});
const handle = ({ request }: { request: Request }) => proxy(request);
export const Route = createFileRoute("/uniformen/api/$")({
  server: {
    handlers: { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle },
  },
});

// Hono: the second argument to the proxy reaches getAccessToken.
const proxy = createUniformenProxy<Context>({
  environment: "dev",
  getAccessToken: (_request, c) => c.get("session")?.accessToken,
});
app.all("/uniformen/api/*", (c) => proxy(c.req.raw, c));
```

For Express, use the adapter. It needs no extra dependency:

```ts
import type { Request } from "express";
import { createUniformenExpressProxy } from "@entur/uniformen/express";

// Mount it before express.json() and other body parsers.
app.all(
  "/uniformen/api/*splat",
  createUniformenExpressProxy({
    getAccessToken: (req: Request) => req.session.accessToken,
    environment: "dev",
  }),
);
app.use(express.json());
```

If you mount the proxy on another path, pass the same path as `proxyUrl` to the
proxy and as `params.proxyUrl`. Pass the same `environment` to the proxy as when you
fetch the layout. The proxy has no default environment.

Check these when you add the proxy:

- Mount it on all five methods, also the ones the top bar does not use today.
- In Express, mount the adapter before `express.json()` and other body parsers. A
  parser that runs first leaves no body to send, and the adapter passes an error to
  `next`.
- In Next.js, make sure the matcher in `proxy.ts` (`middleware.ts` before Next.js 16)
  does not send `/uniformen/api/*` to the login page. The proxy answers `401` itself.
  Next.js' `proxy.ts` is not where this proxy goes: mount it in the route file.
- A proxy in front of your app must not buffer or cache the answers. The proxy sets
  `Cache-Control: no-store`.

When the user clicks a notification, the top bar dispatches `uniformen:notification`
on `window` before it sends anything. On a plain left click, call `preventDefault()`
to navigate yourself, for example with your router. The link is then not followed,
but the top bar still marks the notification as read. Call it before your first
`await`. `event.detail.href` is an absolute URL, often in another app, so only stop
the click when the link is on your own origin:

```ts
window.addEventListener("uniformen:notification", (event) => {
  if (!event.cancelable) return;
  const url = new URL(event.detail.href);
  if (url.origin !== location.origin) return;
  event.preventDefault();
  router.navigate(url.pathname + url.search + url.hash);
});
```

The event cannot be cancelled when the click opens a new tab, for example a
ctrl-click or a middle click.

## Sidebar

Pass `params.sidebar: true` to show a collapse button at the far left of the top
bar. Uniformen does not render the sidebar itself.

The state is stored only in this attribute on the root element:

```html
<html data-uniformen-sidebar="expanded | collapsed"></html>
```

The sidebar code is in `headAssets`, so `<HeadAssets />` must be in `<head>`. It
sets the stored state before the first paint, so a collapsed sidebar does not jump.
It also starts watching the attribute before your own scripts run, so it sees every
write to the attribute, even early ones.

**Style your sidebar based on the attribute.** Then you need no JavaScript state,
and the sidebar is correct on the first frame. This also works in a server-rendered
app, where the server does not know the user's preference:

```css
:root[data-uniformen-sidebar="collapsed"] .my-sidebar {
  width: 0;
  /* Also hide it from screen readers and the tab order. With only width: 0, the
     links can still get focus and screen readers still read them. */
  visibility: hidden;
}
```

If the collapse is animated, add a transition on `visibility` together with the
width (`transition: width 150ms ease, visibility 150ms ease`). Then the content stays
visible until the animation has finished.

If your sidebar is inside a shadow root, the `:root[…]` selector does not reach it.
Set a custom property on the root instead. Custom properties are inherited into the
shadow root, so the styles inside it can use the value:

```css
:root {
  --my-sidebar-width: 240px;
}
:root[data-uniformen-sidebar="collapsed"] {
  --my-sidebar-width: 0px;
}
```

**To use a different default**, render `<html data-uniformen-sidebar="collapsed">` on
the server. Uniformen only writes the attribute when the user has a stored
preference or when the attribute is not set, so your value is kept.

Uniformen treats the value you render as the start state, not as a change. It is
not saved to `localStorage`, and no `uniformen:sidebar` event fires for it. When the
user collapses or expands the sidebar for the first time, that choice _is_ saved,
and from then on it is used instead of the default you render. If your app stores
the preference on the server and wants its own value to be used, clear the
`uniformen:sidebar` key when it saves its own copy.

**To collapse it from other places**, for example a close button in the sidebar, a
keyboard shortcut or a route change, write the same attribute. The top bar button
does the same:

```ts
document.documentElement.dataset.uniformenSidebar = "collapsed";
```

**To react to changes in script**, listen for the event. Use the CSS above when you
can. The event fires for every change, from the button or from your app, and has the
new state:

```ts
window.addEventListener("uniformen:sidebar", (event) => {
  setCollapsed(event.detail.collapsed);
});
```

**If a component needs the state in JavaScript**, for example a sidebar component
with a `collapsed` prop, read the attribute and watch it. A `MutationObserver` sees
every write to the attribute. Unlike the event, it also works on a page where the
Uniformen head script is missing, for example when the layout fetch failed. Then
your sidebar works the same way with and without the top bar. In React:

```tsx
import { useCallback, useSyncExternalStore } from "react";

const ATTRIBUTE = "data-uniformen-sidebar";
const root = () => document.documentElement;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(root(), { attributeFilter: [ATTRIBUTE] });
  return () => observer.disconnect();
}

export function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribe,
    () => root().getAttribute(ATTRIBUTE) === "collapsed",
    // The server does not know the user's preference.
    () => false,
  );
  const setCollapsed = useCallback((next: boolean) => {
    root().setAttribute(ATTRIBUTE, next ? "collapsed" : "expanded");
  }, []);
  return [collapsed, setCollapsed] as const;
}
```

In a server-rendered app, the server renders the expanded sidebar. If the user's
preference is collapsed, the sidebar changes after hydration, and the user sees it
jump. The CSS approach does not have this problem, so use it for everything that
CSS can do. In a single-page app that renders only in the browser, the state is
correct from the first render.

`event.detail` is typed. This event and `uniformen:locale` are declared on
`WindowEventMap`, so in a project that imports from the package, every file gets
them typed without an extra import or a cast.

Uniformen updates the rest from the attribute: the direction of the arrow on the
button, its `aria-expanded`, and the preference it saves to `localStorage` under
`uniformen:sidebar`.

## Language

`params.locale` is the language of everything the service renders.
`params.availableLocales` adds a control where the user can change the language:

```ts
const layout = await fetchUniformenLayout({
  token,
  params: { app: "partner", locale, availableLocales: ["nb-NO", "en-GB"] },
});
```

The languages are a group of radio items. The server renders `locale` as the
selected one, so there is no client state and the label is right from the start.
Each language is named in its own language ("Norsk bokmål", "English"). The control
is always labelled "Språk / Language", whatever `locale` is, so users can find it
even if they cannot read the current language.

**Where the control is shown depends on the top bar.** It is only shown in one
place:

- When a user is signed in, it is a "Språk / Language" section in the user menu,
  above the logout row. It stays there when `params.simple` is set.
- On the anonymous top bar, which has no menu, it is a separate control to the left
  of the login link. It shows a globe and the current language. On small screens
  the text is hidden, and the globe has an `aria-label` with the language name.

Only list the tags your own app is translated into. Uniformen supports three, but
offering a language your pages do not have is worse than not offering it. You choose
the order. If you send `locale`, it must be in the list. If the list has a repeated
tag, an unknown tag or does not contain the `locale` you sent, the service answers
`400` and the call returns `null`.

**Your app must handle the choice.** When the user picks a language, the top bar
dispatches one event and does nothing else. It does not set a cookie, write to
`localStorage`, reload or change the labels in the bar:

```ts
import { writeLocaleCookie } from "@entur/uniformen";

// The tags your app is translated into. Send them as `params.availableLocales`.
const SUPPORTED = ["nb-NO", "en-GB"] as const;

window.addEventListener("uniformen:locale", (event) => {
  writeLocaleCookie(event.detail.locale);
  window.location.reload();
});
```

The reload changes the language. The server renders the header in one language,
and your own texts are loaded when your modules load. If the top bar changed its
labels without a reload, the rest of the page would still be in the old language.

If the user picks the language that is already shown, no event is dispatched, so the
page does not reload.

### Choose the language on the server

On the next render, send the stored choice as `params.locale` and set `<html lang>`
to the same value. `readLocaleCookie` and `resolveLocale` take plain strings, so they
work with any server framework:

```ts
import { fetchUniformenLayout, readLocaleCookie, resolveLocale } from "@entur/uniformen";

const SUPPORTED = ["nb-NO", "en-GB"] as const;

const locale = resolveLocale({
  chosen: readLocaleCookie(request.headers.get("cookie")),
  acceptLanguage: request.headers.get("accept-language"),
  supported: SUPPORTED,
  fallback: "nb-NO",
});

const layout = await fetchUniformenLayout({
  token,
  params: { app: "partner", locale, availableLocales: [...SUPPORTED] },
});
// Render <html lang={locale}> with the layout.
```

`resolveLocale` uses the first of these that your app supports:

1. `chosen`, the language the user picked. A value your app does not support is
   ignored, so an old or changed cookie cannot break the page.
2. The languages in `acceptLanguage`, sorted by their `q` values. Tags with `q=0`
   and `*` are left out.
3. `fallback`.

A tag matches when it is the same tag, in any case, or when its language part
matches: `en-US` gives `en-GB`, and `nb` and `no` give `nb-NO`. Browsers often send
only these short or regional tags, so an exact match alone would miss many users.

The return type is the type of your `supported` list, so the result can be used
where your app expects its own locale type.

**Use the same function in the browser** if your own texts pick their language
there. Pass `navigator.languages`, which is used in its own order. The browser
builds `Accept-Language` from the same list, so the page and the header get the
same language, also on the first visit before the cookie is set:

```ts
const locale = resolveLocale({
  chosen: readLocaleCookie(document.cookie),
  acceptLanguage: navigator.languages,
  supported: SUPPORTED,
  fallback: "nb-NO",
});
```

### Saved language and colour mode

A signed-in user can save a language and a colour mode in Uniformen. The values follow the
user to other apps and devices. The layout gives your app two fields:

- `locale` is the language the header is rendered in. The service always sends it.
- `preferences` has the user's saved `locale`, `colorMode` or both. It is only there for
  a signed-in user who has saved something.

A value this version of the package does not know is left out, so a new language or
colour mode in the service never makes the call fail. Your app keeps working if it does
not read the fields.

When you leave out `params.locale`, Uniformen picks the language like this:

1. The user's saved language, but only if it is in `params.availableLocales`.
2. Otherwise `nb-NO`, or the first language in `params.availableLocales` when
   `nb-NO` is not in the list.

Uniformen does not read `Accept-Language`. When you send `params.locale`, the header
always uses it, also when the user has saved another language. So send it only when
the user has picked a language in your app, for example in the `entur_locale`
cookie. Leave it out on the first visit and right after login, and render your page
in the layout's `locale`. If your app picks a first-time visitor's language from
`Accept-Language`, as in the example above, it always sends `params.locale`, and the
saved language is never used.

```ts
import { fetchUniformenLayout, readLocaleCookie, resolveLocale } from "@entur/uniformen";

const SUPPORTED = ["nb-NO", "en-GB"] as const;
const chosen = readLocaleCookie(request.headers.get("cookie"));

const layout = await fetchUniformenLayout({
  token,
  params: {
    app: "partner",
    // `chosen` is not checked, so only send it when your app supports it.
    locale: SUPPORTED.find((locale) => locale === chosen),
    availableLocales: [...SUPPORTED],
  },
});

// The layout is `null` when the fetch fails. Then pick the language yourself.
const locale = resolveLocale({
  chosen: layout?.locale ?? chosen,
  supported: SUPPORTED,
  fallback: "nb-NO",
});
// Render <html lang={locale}> with the layout.
```

`preferences.colorMode` is `light`, `dark` or `auto`. Use it when the user has not picked
a colour mode in your app. For `auto`, read `prefers-color-scheme` in the browser and set
`data-color-mode` yourself, see
[Dark mode](https://github.com/entur/uniformen#dark-mode) in the service README.

See [Saved language and colour mode](https://github.com/entur/uniformen#saved-language-and-colour-mode)
in the service README for when your app may delete its language cookie, and for how
long a saved value can take to reach every instance of the service.

#### Save the user's choice

`saveUniformenPreferences` saves a signed-in user's language, colour mode or both. A
value you leave out keeps its saved value. It runs in the browser and sends
`PATCH <proxyUrl>/preferences` through the [proxy](#proxy) in your app, so mount the
proxy and send `params.proxyUrl` when you fetch the layout. The function reads the
`proxyUrl` from the top bar on the page, so you do not pass it again. Pass
`{ proxyUrl }` only when you call the function before the top bar is on the page.

```ts
import { saveUniformenPreferences, writeLocaleCookie } from "@entur/uniformen";

window.addEventListener("uniformen:locale", async (event) => {
  const { locale } = event.detail;
  writeLocaleCookie(locale);
  // Save for other apps and devices. The page works the same if the save fails.
  await saveUniformenPreferences({ locale });
  window.location.reload();
});
```

The function does not throw when the server answers or the network fails. It returns
a `UniformenApiResult`: `{ ok: true }`, or `{ ok: false, reason }`. Later actions in the
package return the same type, so one error handler works for all of them:

| `reason`       | When                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid`      | A value is not a language or colour mode that Uniformen knows, or both are missing. Nothing is sent, or `400`.                                  |
| `unauthorized` | No user is signed in, or the session has expired (`401`).                                                                                       |
| `forbidden`    | The token does not belong to a user who can save preferences (`403`).                                                                           |
| `rate-limited` | The user has saved too often (`429`). `retryAfterSeconds` says when they may try again, if it is known.                                         |
| `unavailable`  | There is no `proxyUrl`, so nothing is sent. Or saving is not turned on in this environment, or Uniformen cannot check tokens right now (`503`). |
| `failed`       | Any other answer, a network error, or no answer within `timeoutMs` (default 10 seconds).                                                        |

It throws a `TypeError` only when `proxyUrl` is not a path on your own origin.

### The `entur_locale` cookie

`writeLocaleCookie` writes the `entur_locale` cookie (`LOCALE_COOKIE`) for the whole
site and for one year, with `SameSite=Lax`, and with `Secure` on HTTPS. Only your app
reads it. The Uniformen service does not. Use the name so that all Entur apps store
the choice the same way.

By default the cookie belongs to the host that sets it. Pass `domain`, for example
`writeLocaleCookie(locale, { domain: "entur.org" })`, to share the choice with other
apps on the same domain. **All apps on a domain must then do the same.** If one app
sets the cookie with `domain` and another without, the browser sends two cookies with
the same name, and the order between them is not reliable. `readLocaleCookie` returns
the first one. `domain` must be the page's host or a parent of it, so it does not work
on `localhost`. With another domain, the browser ignores the cookie without an error.

If you move an app from a host-only cookie to `domain`, delete the old host-only
cookie before you write the new one:
`document.cookie = "entur_locale=; path=/; max-age=0"`.

## Project structure

```
packages/uniformen/
├── src/
│   ├── index.ts               # Public API: fetchUniformenLayout, the locale helpers and the types
│   ├── types.ts               # UniformenLayout type definition
│   ├── index.test.ts          # Tests for fetchUniformenLayout
│   ├── locale.test.ts         # Tests for the locale helpers
│   ├── reactAdapter.tsx       # React adapter: fetchUniformenComponents
│   ├── proxy.ts               # Proxy for the top bar: createUniformenProxy
│   ├── express.ts             # Express adapter for the proxy
│   ├── version.ts             # Package version, updated by release-please
│   └── lib/
│       ├── fetchUniformenLayout.ts  # Fetches layout from the Uniformen SSR endpoint
│       ├── locale.ts                # Locale cookie and resolveLocale
│       ├── knownValues.ts           # Checks for the languages and colour modes Uniformen supports
│       ├── environments.ts          # Uniformen's URL in each environment
│       └── layoutCache.ts           # In-memory cache of fetched layouts
├── dist/                      # Compiled output (generated by bun run build)
├── tsconfig.json              # TypeScript config for type checking and local dev
├── tsconfig.build.json        # TypeScript config for emitting .d.ts declaration files
└── package.json
```

## Building

```sh
bun run build
```

## Publishing

release-please creates all releases. Do not release by hand: do not run
`bun publish` or `npm publish` locally, and do not edit `version` in `package.json`
or [CHANGELOG.md](CHANGELOG.md).

On every push to `main`, release-please collects the commits that change
`packages/uniformen/`. It keeps a release pull request open with the next version and
the generated changelog. When you merge it, the release is tagged, and the
[Release workflow](../../.github/workflows/release.yml) builds, tests and publishes
`@entur/uniformen` to npm.

The version is based on the commit subjects, so they must use
[Conventional Commits](https://www.conventionalcommits.org/):

```text
feat(uniformen): add loginUrl to the render options
```

| Type                                                  | Effect on the published version |
| ----------------------------------------------------- | ------------------------------- |
| `feat`                                                | Minor bump                      |
| `fix`                                                 | Patch bump                      |
| `feat!`, or any type with a `BREAKING CHANGE:` footer | Major bump                      |
| `chore`, `docs`, `refactor`, `test`, `build`, `ci`    | No release                      |

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the full commit and release rules.
