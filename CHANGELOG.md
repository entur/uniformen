# Changelog — Uniformen service

This file lists changes to what the running service renders: the header
markup, their styles and their behaviour.

Apps do not install these changes. Every app that fetches the layout gets them on its
next request, whatever version of [`@entur/uniformen`](./packages/uniformen) it uses.
That is why entries have dates instead of version numbers. Changes to the package's
API are listed in [its own changelog](./packages/uniformen/CHANGELOG.md).

## 2026-12-22

### Changed

- The colour mode that follows the operating system is now called `system` instead of
  `auto`, in `/ssr` and in `PATCH /api/preferences`. `auto` gets a `400`. No app used
  the old name.
- Uniformen reads the saved language from the claim `locale` instead of
  `https://entur.io/locale`. It saves `locale` and `color_mode` in `user_metadata`
  instead of `entur_locale` and `entur_color_mode`. Values that were saved in dev under
  the old names are not moved.

## 2026-12-21

### Added

- The top bar saves the language a signed-in user picks, with
  `PATCH <proxyUrl>/preferences` through the app's proxy. It only does this when the
  app sends `proxyUrl`. The request uses `keepalive`, so a reload right after
  `uniformen:locale` does not cancel it. The event is sent as before, also when the
  save fails.
- The header element has `data-uniformen-signed-in` when a user is signed in.

### Changed

- The user menu and the language switcher use the same CSS classes for the menu,
  the panel and the rows. Apps that style the old classes must use the new names:
  - `uniformen-user-menu` and `uniformen-locale-switcher` are now `uniformen-menu`.
  - `uniformen-user-menu__panel` and `uniformen-locale-switcher__panel` are now
    `uniformen-menu__panel`.
  - `uniformen-user-menu__item` is now `uniformen-menu__item`.
  - `uniformen-user-menu__panel--simple` is removed. It has no replacement.
- The top bar's requests to the proxy (read notification, chat and preferences) use
  one shared function. It removes trailing slashes from `proxyUrl` without a regular
  expression.

## 2026-12-17

### Changed

- The saved theme is now called `colorMode`, to match `data-color-mode`.
  `/ssr` returns `preferences.colorMode` instead of `preferences.theme`, and
  `PATCH /api/preferences` takes `colorMode` instead of `theme`. Uniformen reads the
  claim `https://entur.io/color_mode` and saves `entur_color_mode` in
  `user_metadata`. No app used the old names.

## 2026-12-15

### Added

- `/ssr` returns `locale`, the language the header is rendered in, and `preferences`
  with the language and theme that a signed-in user has saved, when there are any.
- `locale` can be left out. Then the header uses the user's saved language if the
  app lists it in `availableLocales`, and otherwise `nb-NO`. Apps that send `locale`
  get the same header as before.
- `PATCH /api/preferences` saves a signed-in user's language and theme in their
  Auth0 profile. It is only turned on in dev.

## 2026-12-11

### Changed

- The `uniformen:notification` event no longer has `action: "read"` in its detail.
  The event only fires when a notification is read, so the field said nothing.
  The detail is now `{ id, referenceId, href }`.

## 2026-12-09

### Changed

- The environment chip only opens a dropdown when the app runs in more than one
  environment.

## 2026-12-08

### Changed

- `actionsUrl` is now `proxyUrl`, and the routes moved from `/actions/` to `/api/`:
  `POST /api/notifications/{id}/read` and `POST /api/chat`. The markup has
  `data-uniformen-proxy-url`, and the browser sends the header `X-Uniformen: 1`
  instead of `X-Uniformen-Action: 1`. The old names are gone. See
  [Proxy](./README.md#proxy).

## 2026-12-03

### Added

- `actionsUrl` sends the bar's actions through the app's own server. Clicking a
  notification posts to `<actionsUrl>/notifications/<id>/read`, and the chat posts
  to `<actionsUrl>/chat`, with the app's cookies and the header
  `X-Uniformen-Action: 1`. The markup then has no notification or chat tokens, and
  `connect-src` only contains `'self'`. See [Actions](./README.md#actions).
- New routes `POST /actions/notifications/{id}/read` and `POST /actions/chat`.
  They need the user's access token. The notification center cannot mark a
  notification as read yet, so uniformen deletes it with the user's token, not
  uniformen's machine user.
- Clicking a notification dispatches a `uniformen:notification` event on `window`
  with `{ id, referenceId, href, action: "read" }`. On a plain left click, the app
  can call `preventDefault()` to navigate itself. Uniformen still marks the
  notification as read.
- A read notification gets the `data-uniformen-read` attribute and loses its red
  dot. It stays in the list. When the list has every notification and all of them
  are read, the red dot on the bell is hidden.

## 2026-12-01

### Removed

- The footer. `/ssr` no longer returns `footerHtml`, and the preview page no longer
  shows a footer. Apps that need a footer use the
  [Footer from the design system](https://linje.entur.no/komponenter/navigasjon/footer/beta).
  Clients on `@entur/uniformen` 0.x render an empty footer.
- The AI agent drawer always reaches the bottom of the window.

## 2026-11-27

### Added

- `app=backoffice` shows "ID-basert Backoffice" next to the logo. The app is
  not listed in the app switcher.
- The bar shows the signed-in user for an ID-basert Backoffice access token.

## 2026-11-26

### Changed

- The top bar has no drop shadow along the bottom in contrast mode.

## 2026-11-24

### Changed

- The top bar has a 1px border along the bottom in contrast mode and dark mode.
- The divider between the menu items in the top bar is darker in dark mode.
- The environment strip along the top and the arrow above the environment badge
  have their own colours in contrast mode, so they match the badge. The staging
  strip is a darker yellow in light mode and dark mode.
- The header and footer have a lighter background in dark mode.

## 2026-11-23

### Changed

- The preview page has a box for the left part of the bar and a box for the right
  part, on the same sides as those parts. The card between them has the controls
  for who is looking and for the whole page. The labels are in Norwegian, and the
  query parameter is shown in small text next to the label.
- "Hvem ser på?" picks a user who is not signed in, a signed-in user or a signed-in
  Entur employee. It replaces the separate `debugEnturUser` control. A signed-in
  user without a name gets the name "Navn Navnesen". The login link is shown with a
  user who is not signed in, and the logout link with a signed-in user. One click
  turns a link on with the path `/auth/login` or `/auth/logout`, which can then be
  changed.
- On the preview page, `debugEnturUser` only works together with `debugUser`.
- One "Varsler" control on the preview page sets both `hideNotifications` and
  `debugNotifications`. The copyable link now keeps `debugNotifications`.
- The preview page controls use the colours and sizes of the Entur design system's
  form components. Checkboxes and radio buttons are panels with a large click area,
  and the text fields have the label inside the box.
- A control that has no effect with the other choices is greyed out and says why.
- On the preview page, the bar stays at the top of the window when you scroll, and
  the page keeps its scroll position after a change.
- A preview link with an invalid value shows the preview page with an error message
  and the default values, instead of a JSON error. The status is still `400`.

## 2026-11-20

### Changed

- New icons for the sidebar toggle button. While the sidebar is collapsed, the icon
  shows a sidebar with a list.
- New look for the environment badge. All badges are the same size, with a 2px
  border and dark text. The text and the arrow are centred vertically, and the
  arrow turns with an animation when the switcher opens and closes. The switcher
  button gets a hover colour. Contrast mode and dark mode have their own badge
  colours.
- On screens up to 672 pixels wide, the environment badge shows only the first
  letter of the environment, so that the app name has more room.
- The icon buttons in the top bar are 36 by 36 pixels, and the buttons with a label
  are 36 pixels high. Without a label the icon is centred in the button. The dot on
  the notifications button is inside the button.

### Fixed

- An app name with a space, such as "Ops Center", no longer wraps onto two lines on
  screens between about 800 and 1000 pixels wide. The name stays on one line and is
  cut off with an ellipsis when there is not enough room.
- The arrow above the environment badge now has the same colour as the environment
  strip in every colour mode. Before, the colours were different for dev in
  contrast mode and for staging in every mode.
- The notifications panel opens with its left edge under the notifications button
  and extends to the right. When there is not room for that, it is lined up with
  the right end of the bar as before.

## 2026-11-16

### Added

- The service serves `/favicon.ico`, `/favicon.svg`, `/apple-touch-icon.png`,
  `/apple-touch-icon-precomposed.png` and `/robots.txt`. Before, these paths
  returned 404. `robots.txt` asks crawlers not to index the service.
- The preview page has a title and an Entur icon in the browser tab.

## 2026-11-12

### Changed

- The line under the user's name in the user menu shows the name of the user's
  organisation instead of the email. The name comes from the organisation register.
  If the user's profile has no organisation id, or the lookup fails, the line shows
  the email as before.
- The CSS class of this line is renamed from `uniformen-user-menu__email` to
  `uniformen-user-menu__subtitle`. Apps that style the old class must use the new
  name.
- The preview page parameter `debugEmail` is renamed to `debugOrganisation`.

## 2026-11-11

### Changed

- Links to Skoleskyss and Bedrift go to `proff.entur.no` (`proff.staging.entur.no`
  in staging) instead of `skoleskyss.entur.no`. Bedrift keeps its `/bedrift` path.

## 2026-11-5

### Fixed

- The environment chip is now 32px high, up from 27px, so it is easier to click.
- The AI chat closes when the user opens one of the bar's panels, such as the
  notifications or the app switcher. Before, the chat stayed open behind the panel.

### Changed

- The "Logg ut" row in the user menu has an icon, like the other rows.
- The app switcher button shows the text "Apper" ("Appar" in Nynorsk, "Apps" in
  English) next to the grid icon. The text is hidden on small screens. The button's
  accessible name is the same text, instead of "Velg applikasjon".
- The button that hides and shows the sidebar has a new icon. It is a rounded frame
  with a short line when the sidebar is open, and a full-height line when it is
  closed.
- In contrast mode, the bar and the footer have the background colour #292B6A,
  instead of #181C56.
- In contrast mode, the panels that open from the bar and the AI chat look the same
  as in light mode. Before, they were navy.
- Hover in the panels is lighter: #D9DAE8, the hover colour of the design system's
  side navigation, instead of #AEB7E2. The notifications menu uses the same hover
  colour as the other panels.

## 2026-11-4

### Fixed

- Content that scrolls under the bar now goes under the bar's shadow too. Before,
  positioned elements in the app, such as cards, covered the shadow. The bar now has
  the z-index of the popover level, so the app's popovers and modals still cover it.

## 2026-11-2

## Added

- An AI agent button in the bar, for a signed-in user who has the `ai-agent` feature
  flag on in PostHog. It is shown with `aiAgent=true`.
  It is only shown where the service is connected to the AI agent backend. Only the
  dev Helm values set this up for now. If PostHog is slow or fails, the bar is rendered
  without the button. The preview page shows the button without checking the flag.
- The button opens a chat drawer with example questions. The user can send questions,
  and start a new chat. Enter sends a question and Shift+Enter adds a new line.
  Clicking the close button or pressing Escape closes the drawer.
- The drawer shows the page the user is on. Replies can have paragraphs, lists, headings
  and bold text. Links in a reply are shown as plain text.
- The drawer sends questions from the browser to the service's `POST /chat-proxy`
  endpoint. The `connect-src` that `csp` already has allows this.

## 2026-10-30

### Added

- `hideNotifications=true` renders the bar without the notifications button, and the
  service does not look up the user's notifications. Use it in an app that shows its
  own notifications, so the page does not have two lists.
- The preview page has a `hideNotifications` control.

## 2026-10-28

### Added

- Dark mode. When the page has `data-color-mode="dark"` on `<html>` or another element
  around the header and footer, the bar, the footer and their panels use the design
  system's dark colours. This also applies with `contrast=true`, because the design
  system gives the standard and the contrast colours the same dark colours.
- The preview page has a `colorMode` control that turns on dark mode.

### Fixed

- The lines between rows in the notifications panel use the panel's border colour.
  In contrast mode they were light grey on the dark blue panel.

## 2026-10-27

### Added

- `app=omsetning` renders Omsetning beside the logo. It is not an entry in the app switcher.

## 2026-10-26

### Added

- Clicking a notification deletes it. The bar can still show it for up to 5 seconds
  after the click.

### Changed

- The `csp` field now has a `connect-src` directive, `'self'` and uniformen's own
  origin. Merge it into your page's Content-Security-Policy like the other
  directives. Without it the browser blocks the request that deletes a notification.
  If your policy has no `connect-src`, the browser uses your `default-src` for
  requests. Create `connect-src` with your `default-src` sources first, then add
  uniformen's. Otherwise the new directive replaces `default-src` for requests, and
  the browser blocks requests that worked before.

## 2026-10-22

### Added

- The preview page shows code that fetches the layout with `@entur/uniformen`, with
  the parameters selected on the page. One tab uses `fetchUniformenLayout` and one
  uses the React adapter. A button copies the code.

## 2026-10-16

### Changed

- The PROD environment badge is neutral: white with a dark blue text and a grey-blue
  border, instead of red.

## 2026-10-14

### Added

- The bell button in the bar opens a notifications menu. It lists the signed-in user's
  five newest notifications, each linking to the request it is about, and a link to see
  them all. A user with no notifications sees "Ingen nye varsler". The bell has a badge
  when there is something to read. `simple=true` still hides the whole button.
- On the preview page, `debugNotifications` chooses how many notifications to render.

- Varslingssenter is in the app switcher, and `app=varslingssenter` is accepted.

## 2026-10-09

### Changed

- The user menu has the `ph-no-capture` class. PostHog autocapture no longer records
  clicks in the menu, so the user's name and email are not sent to PostHog. Clicks in
  the rest of the bar are still captured.

## 2026-10-06

### Changed

- The footer is one line: the copyright and a link to entur.no on the left, Facebook,
  Instagram and LinkedIn on the right. The three columns and the blue background are
  gone.
- `contrast=true` paints the footer too.
- `locale` no longer changes the footer. Nothing in it is translated now.
- The contrast class is `uniformen-contrast` on both the bar and the footer, replacing
  `uniformen-top-nav--contrast`.

## 2026-09-24

### Fixed

- With `app=bedrift`, the logo links to `/bedrift` instead of `/`.

## 2026-09-23

### Added

- `app=bedrift` now renders Bedrift beside the logo.

## 2026-09-22

### Added

- `contrast=true` paints the top bar in the design system's contrast palette — the
  on-dark variant, the one `@entur/layout`'s `Contrast` puts its children on — for an
  app whose page behind the header is dark. The panels come with it.

## 2026-09-21

### Fixed

- The language options carry their roving `tabindex` as rendered — `0` on the current
  language, `-1` on the rest — instead of getting it from the inline script after
  parse. A React app hydrating the header found three attributes its own tree did not
  have and logged a hydration mismatch on every load. Keyboard behaviour is unchanged.

## 2026-09-14

### Changed

- The user menu's "Logg ut" row points where the new `logoutUrl` parameter says, and
  renders only when it is sent. There is no hardcoded `/auth/logout` any more. It
  takes a path on the consumer's own origin only, like `loginUrl`. An absolute URL,
  `//host` or `javascript:` is not allowed.

## 2026-09-04

### Changed

- The anonymous bar's login link points where the new `loginUrl` parameter says, and
  renders only when it is sent. There is no hardcoded `/auth/login` any more. It
  takes a path on the consumer's own origin only. An absolute URL, `//host` or
  `javascript:` is not allowed.

## 2026-08-18

### Changed

The "Varlser" / "Notifications" button is now hidden, as it is not yet ready for production.

## 2026-08-17

### Added

- `app=skoleskyss` renders Skoleskyss beside the logo. It is not an entry in the app switcher.
- The environment switcher offers the environments the named application is deployed to, not always all three environments.

## 2026-08-13

### Added

- The preview page renders its parameters as a form, so they can be found by opening
  the page instead of by knowing them already. Laid out like the bar — what moves its
  left end on the left, its right end on the right, what belongs to neither below
  both. A plain GET form back to the page, and a change applies itself: a box or a
  menu on the pick, a text field once you leave it. The URL it navigates to is the whole result, and the page prints that URL —
  validated, so unknown parameters and defaults drop out — with a button to copy it.
  Production gets no `debug` controls, which it ignores anyway. Nothing about the
  header or footer changes.

## 2026-08-12

### Changed

- The environment badge, and the switcher `app` turns it into, render only for users
  in the Entur organisation. Every other bar — another organisation's, and the
  anonymous one — loses the chip beside the logo and the pointer above it. Nothing to
  send: the service reads the organisation off the token it is given, and a userinfo
  lookup that fails renders the bar without the badge. The coloured strip along the
  top is untouched, in local, dev and staging as before: it warns whoever is looking
  at the page, and production has none.

## 2026-08-11

### Changed

- Every panel in the top bar — app switcher, environment switcher, user menu,
  language switcher — answers the keyboard the same way. Opening one moves focus
  into it, Up and Down step through its rows and wrap, Home and End jump to the
  ends, Escape closes it and hands focus back to the chip, and tabbing out of it
  closes it rather than leaving it open behind the focus. The language options are
  one tab stop between them instead of one each, which is what their
  `menuitemradio` roles said all along.
- The app switcher renders for signed-in users only: every application it lists is
  behind a login. The anonymous bar loses it, and the divider in front of it. The
  rest of that bar is unchanged.

### Removed

- The app switcher's favourites row, and the "Alle tjenester" heading it stood
  against. Five applications are one list under the panel's title.

## 2026-08-10 — with 0.8.0

### Added

- An `availableLocales` query param (a repeated key:
  `?availableLocales=nb-NO&availableLocales=en-GB`) renders a language switcher — a
  group of radio items under "Språk / Language", each named in its own language,
  with `locale` checked as rendered. Exactly the tags given, in their order: an app
  that translates two of the three offers two. No param renders no switcher. A
  repeat, an unknown tag, or a list not containing `locale` is a `400`, like any
  other unknown value.
- Picking a language dispatches `uniformen:locale` on `window` and does nothing else:
  no cookie, no storage, no reload, no re-labelling. The consuming app persists the
  choice and reloads — the header is rendered in one language and the app's texts in
  another until it does. Picking the current language dispatches nothing.
- Where the switcher sits follows the bar, and it is never in both places: a section
  of the user menu on a signed-in bar, and its own control — globe plus the current
  language, left of the login link — on the anonymous bar, which has no menu to hold
  it. `simple=true` keeps the language in the menu, unlike the rows it drops. Under
  the mobile breakpoint the chip is the globe alone, with the language in its
  `aria-label`.
- The control names itself in both languages — "Språk / Language" — wherever the
  locale is followed for every other string in the bar. It is the signpost for a user
  who cannot read the language the page came back in, and a Norwegian label is no use
  to them.

## 2026-08-06 — with 0.7.0

### Added

- A `simple` query param (`true`, `false`) hides the app switcher, the notifications
  bell, the sidebar toggle and "Mine tilganger". Left: logo, app name, environment
  badge, and a login link — or the user's name over a logout-only menu. For login,
  error and terms pages. Overrides `sidebar=true`. Footer unchanged.

## 2026-08-03 — with 0.6.0

### Changed

- `/ssr` says how its response may be cached. A request carrying an `Authorization`
  header gets `Cache-Control: private, no-store` — the bar names the signed-in user,
  so that response belongs to the one caller who asked for it. Everything else gets
  `public, max-age=60`, and both carry `Vary: Authorization`. If anything caches the
  layout between the service and your pages, a minute is now the longest a change
  here takes to reach them.

### Added

- A `locale` query param (BCP 47: `nb-NO` (default), `nn-NO`, `en-GB`) sets the
  language of every string the service renders, `aria-label`s included. Application
  names and environment labels (`DEV`, `PROD`, …) are untranslated. Tags match
  exactly — `nb` and `nb-no` are a `400`, like any other unknown value, never a
  fallback to bokmål.
- The preview page renders `<html lang>` as the locale it was given. Set the same on
  your own page.

## 2026-07-30

### Added

- The signed-in user's name in the top bar opens a menu. It names the user with
  their email underneath, links to their permissions in Entur Partner ("Mine
  tilganger"), and logs them out. Logging out is a relative `/auth/logout` link.

### Changed

- **Breaking:** the top bar's panels carry namespaced ids. `#app-switcher-panel` is
  now `#uniformen-app-switcher-panel`, and `#environment-switcher-panel` is now
  `#uniformen-environment-switcher-panel`. Every id the service renders is prefixed
  now, so none of them can collide with one of yours — but anything reaching for the
  old names, in styles, tests or screenshots, needs the new ones.
- The user's name is a `<button>` rather than a `<span>`, carrying `aria-expanded`
  and `aria-controls` for the menu it opens. Style it off
  `.uniformen-top-nav__user` as before.
- The app switcher and environment switcher toggles carry `aria-haspopup`, so a
  screen reader announces that they open something.

## 2026-07-29 — with 0.4.0 and 0.5.0

The sidebar contract became a single DOM attribute rather than a pair of events plus
a query param, and the app switcher started linking within the environment it is
served from, so a dev layout no longer hands your users production apps. See
[Sidebar](./packages/uniformen/README.md#sidebar) for the whole sidebar contract.

### Changed

- **Breaking:** the sidebar's state is `data-uniformen-sidebar` on `<html>`
  (`"expanded" | "collapsed"`), and it is the only place the state lives. Style your
  sidebar off that selector, and collapse it from anywhere by writing the attribute:
  `document.documentElement.dataset.uniformenSidebar = "collapsed"`. Replaces both
  the `uniformen:set-sidebar` event and the app-side state that had to be kept in
  sync with the button.
- **Breaking:** `uniformen:toggle-sidebar` is now `uniformen:sidebar`, with the same
  `{ collapsed: boolean }` detail. It fires for every change, not just button
  clicks, and is a convenience — the attribute is the contract.
- **Breaking:** the `sidebar` query parameter is whether the app has a sidebar at
  all, not what state it is in. `expanded` / `collapsed` are rejected with `400`.
- **Breaking:** `headAssets` carries an inline `<script>` alongside the styles, and
  it must be in `<head>`. Its hash is in `csp["script-src"]`, which now holds two.
  The whole sidebar lives there rather than in `scripts`: it restores the state
  before the first paint, and it has to be watching the attribute before the app's
  own scripts run, so an early write is announced and persisted like any other.
- The app switcher links to the environment the layout was fetched from, rather than
  always to production.
- The app switcher lists the portal applications ordered by name.
- Nplan and Ops Center are in the app switcher, and can be named beside the logo.
- The collapse button's chevron follows the sidebar state in CSS, so it no longer
  looks the same expanded and collapsed.

### Added

- The collapsed/expanded preference persists in `localStorage` under
  `uniformen:sidebar`, restored before paint. Apps no longer have to store it, and a
  server-rendered app no longer has to guess it.
- An app can pick its own sidebar default by server-rendering
  `<html data-uniformen-sidebar="collapsed">`. The head script only writes the
  attribute when the user has a stored preference, or when nothing has set it at
  all, so a value the app rendered is left alone.
- The `app` parameter marks that application as the current page in the app
  switcher, on top of naming it beside the logo.

### Fixed

- The app switcher highlighted Entur Partner as the current page in every app.

## 2026-07-28 — with 0.2.0 and 0.3.0

### Changed

- New top bar design. The header is white with a coloured environment strip along
  the top (none in production), the Entur logo and app name are rendered in brand
  blue and coral, and the app switcher moved to the right end of the bar.

### Added

- The `sidebar` query parameter renders a side navigation collapse control in the
  top bar. The consuming app owns the sidebar itself.
- The `app` query parameter names the application beside the Entur logo.

## Before that

The layout as of the first release, 2026-06-10: the header and footer, the app
switcher, and the signed-in and anonymous states of the bar. That is the baseline
every entry above changes.
