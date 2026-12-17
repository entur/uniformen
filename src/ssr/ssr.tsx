import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { chatProxyConfig, issueChatToken } from "../chat/chatProxy";
import { isEnturOrganisation } from "../auth/enturOrganisation";
import { optionalAuth } from "../auth/optionalAuth";
import { type UserInfo, userInfoService } from "../auth/userInfo";
import { notificationService } from "../auth/notifications";
import { organisationIdFromClaims, organisationService } from "../auth/organisations";
import { preferencesFromClaims } from "../auth/preferences";
import { uniformenOrigin } from "../auth/browserTokens";
import { renderUniformenStyleTag, uniformenCssHash } from "./uniformenStyles";
import { TopNavigation } from "./TopNavigation";
import { renderComponentToString } from "./renderComponentToString";
import { renderUniformenScripts, uniformenScriptsHash } from "./uniformenScripts";
import { cookieBannerCsp, renderCookieBannerScript } from "./cookieBanner";
import {
  colorModeHeadScriptHash,
  renderColorModeHeadScript,
  renderUniformenHeadScript,
  uniformenHeadScriptHash,
} from "./uniformenHeadScript";
import { resolveLocale, topNavigationProps, uniformenQuerySchema } from "./uniformenQuery";
import { clientVersionLabel, ssrRequestMetric } from "../metrics";
import { LOCALES, THEMES } from "../types";
import { PostHog } from "posthog-node";
import { logger } from "../logging/logger";

const featureFlagTimeoutMs = 200;

// Without POSTHOG_API_KEY, the AI agent feature flag is off for everyone.
const posthogApiKey = process.env["POSTHOG_API_KEY"];
if (!posthogApiKey) logger.warn("AI agent flag is off. POSTHOG_API_KEY is not set.");
const posthog = posthogApiKey
  ? new PostHog(posthogApiKey, {
      host: "https://eu.i.posthog.com",
      featureFlagsRequestMaxRetries: 0,
      featureFlagsRequestTimeoutMs: featureFlagTimeoutMs,
    })
  : undefined;

const FLAG_CACHE_MS = 60_000;
const FLAG_CACHE_MAX_ENTRIES = 5000;

/**
 * The chat settings that `/ssr` uses. Only tests replace them, to simulate that
 * chat is off.
 */
export const chat = { config: chatProxyConfig };

export const aiAgentFlag = {
  /** Only changed by tests. */
  client: posthog as Pick<PostHog, "getFeatureFlagResult"> | undefined,
  /** The longest time a response waits for PostHog. Only changed by tests. */
  timeoutMs: featureFlagTimeoutMs,
  /** The flag per user `sub`. A failed request is stored as off. */
  cache: new Map<string, { on: boolean; expiresAt: number }>(),
  /** Flag requests that are running now, per user `sub`. */
  inFlight: new Map<string, Promise<boolean>>(),

  /**
   * Checks whether the `ai-agent` feature flag in PostHog is on for the user.
   * Returns false for an anonymous user and when PostHog is slow or fails. A user
   * has at most one request to PostHog at a time, and a failed request is not
   * repeated until the cached result expires.
   */
  async isOn(info: UserInfo | undefined): Promise<boolean> {
    if (!this.client || !info) return false;
    const sub = info.sub;
    const cached = this.cache.get(sub);
    if (cached && cached.expiresAt > Date.now()) return cached.on;
    const running = this.inFlight.get(sub);
    if (running) return running;

    // The SDK has its own timeout. The race is a second limit in case the SDK does
    // not stop in time.
    const request = Promise.race([
      this.client
        .getFeatureFlagResult("ai-agent", sub, {
          // The flag picks users by email. Only send a verified email, because anyone
          // can sign up with an address that belongs to someone else.
          personProperties: info.email_verified === true && info.email ? { email: info.email } : {},
          sendFeatureFlagEvents: false,
        })
        .catch(() => undefined),
      Bun.sleep(this.timeoutMs).then(() => undefined),
    ])
      .then((result) => {
        // The SDK returns undefined when the request fails or the flag does not exist.
        if (result === undefined) logger.warn("AI agent flag check failed or timed out.");
        const on = result?.enabled ?? false;
        // `Map` keeps keys in insertion order, and `set` does not move a key that
        // already exists. So delete the key first. Then the first key is always the
        // user whose flag was checked longest ago.
        this.cache.delete(sub);
        if (this.cache.size >= FLAG_CACHE_MAX_ENTRIES) {
          const oldest = this.cache.keys().next().value;
          if (oldest !== undefined) this.cache.delete(oldest);
        }
        this.cache.set(sub, { on, expiresAt: Date.now() + FLAG_CACHE_MS });
        return on;
      })
      .finally(() => this.inFlight.delete(sub));
    this.inFlight.set(sub, request);
    return request;
  },
};

const uniformenHeaderSchema = z.object({
  // Define any headers we want to validate here
});

// The name to show when the identity provider returns no name or email.
const texts = {
  "nb-NO": { brukerUtenNavn: "Bruker uten navn" },
  "nn-NO": { brukerUtenNavn: "Brukar utan namn" },
  "en-GB": { brukerUtenNavn: "User without a name" },
} as const;

// CSP sources per directive. The consumer merges them into its own CSP header.
const cspContributionSchema = z.record(z.string(), z.array(z.string()));

const preferencesSchema = z
  .object({
    locale: z.enum(LOCALES).optional().openapi({ description: "The language the user saved." }),
    theme: z.enum(THEMES).optional().openapi({
      description: "The colour theme the user saved. `auto` follows the operating system.",
    }),
  })
  .openapi({
    description:
      "The language and theme that the signed-in user has saved. Only present for a signed-in user who has saved at least one of them.",
  });

const uniformenBodySchema = z.object({
  headAssets: z.string(),
  headerHtml: z.string(),
  scripts: z.string(),
  csp: cspContributionSchema,
  locale: z.enum(LOCALES).openapi({
    description:
      "The language the header is rendered in. It is the `locale` from the query when the app sends one. Without it, it is the user's saved language if the app lists it in `availableLocales`, and otherwise the default.",
  }),
  preferences: preferencesSchema.optional(),
});

export function uniformenSsrRoutes(server: OpenAPIHono): void {
  server.openAPIRegistry.registerComponent("securitySchemes", "Bearer", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
  });

  // Public endpoint. A valid Auth0 token is optional. It is only used to add the
  // user to the rendered header.
  server.use("/ssr", optionalAuth);

  const rootRoute = createRoute({
    method: "get",
    path: "/ssr",
    // Bearer is optional: sending a valid token adds the user to the nav.
    security: [{ Bearer: [] }],
    request: {
      query: uniformenQuerySchema,
      header: uniformenHeaderSchema,
    },
    responses: {
      200: {
        content: { "application/json": { schema: uniformenBodySchema } },
        headers: z.object({
          "Cache-Control": z.string().openapi({
            description:
              "private, no-store for a request carrying an Authorization header; " +
              "public, max-age=60 otherwise.",
          }),
          Vary: z.string().openapi({ description: "Authorization" }),
        }),
        description: "HTML for rendering the header server-side.",
      },
    },
  });

  server.openapi(rootRoute, async (ctx) => {
    const payload = ctx.get("jwtPayload");
    const token = ctx.get("authToken");
    const tenant = ctx.get("authTenant");
    const query = ctx.req.valid("query");
    const navProps = topNavigationProps(query);

    // Get the user's profile and notifications in parallel. The organisation name is
    // looked up after the profile, because the organisation id comes from userinfo.
    // Each lookup is cached, and each resolves to undefined when it fails. If
    // userinfo fails, render the anonymous header. Never show the raw `sub`.
    const auth = payload?.sub && token && tenant ? { tenant, token, sub: payload.sub } : undefined;
    const [[info, organisationName], notifications] = auth
      ? await Promise.all([
          userInfoService.getUserInfo(auth.tenant, auth.token, auth.sub).then(async (profile) => {
            const organisationId = organisationIdFromClaims(profile);
            const name =
              organisationId === undefined
                ? undefined
                : await organisationService.getOrganisationName(
                    auth.tenant,
                    organisationId,
                    auth.token,
                  );
            return [profile, name] as const;
          }),
          navProps.simple || navProps.hideNotifications
            ? Promise.resolve(undefined)
            : notificationService.getNotifications(auth.tenant, auth.token, auth.sub, {
                // With `proxyUrl`, the browser deletes notifications through the
                // app, so the markup needs no tokens.
                browserTokens: !navProps.proxyUrl,
              }),
        ])
      : [[undefined, undefined], undefined];

    const preferences = preferencesFromClaims(info);
    const locale = resolveLocale(query, preferences?.locale);

    // Only signed-in users get a user menu. If the profile has no name, show the
    // email instead, or a placeholder if there is no email either. The subtitle
    // shows the organisation name. Without it, the subtitle shows the email, but
    // only when the name is shown, so the email is not shown twice.
    const user = info
      ? {
          name: info.name ?? info.email ?? texts[locale].brukerUtenNavn,
          subtitle: organisationName ?? (info.name ? info.email : undefined),
        }
      : undefined;

    // Without a chat proxy config, which Helm only sets in some environments, the
    // button would only show the error text. So it is not rendered at all. PostHog
    // is only called when the app asks for the agent and chat is configured.
    const aiAgentRequested = navProps.aiAgent;
    const aiAgent = aiAgentRequested && chat.config !== undefined && (await aiAgentFlag.isOn(info));

    // Only a user with a profile gets a chat token. This keeps machine tokens out,
    // but it also means a signed-in user has no chat while userinfo fails. Without
    // a token, the drawer shows the error text for every question. With
    // `proxyUrl`, the browser sends questions through the app and needs no token.
    const chatAccessToken =
      info && tenant && payload?.sub && aiAgent && !navProps.proxyUrl
        ? await issueChatToken(chat.config, `${tenant}|${payload.sub}`)
        : undefined;

    // A response for a signed-in user contains the user's name, so no cache may
    // store it. Any request with an `Authorization` header is treated this way, even
    // if the token is invalid, so a personal response is never shared. Other
    // responses are the same for everyone, so caches may keep them for 60 seconds.
    // A layout change then reaches the consumers' pages within a minute. `Vary`
    // stops caches from mixing the two kinds of response.
    ctx.header("Vary", "Authorization");
    ctx.header(
      "Cache-Control",
      ctx.req.header("Authorization") ? "private, no-store" : "public, max-age=60",
    );

    ssrRequestMetric.inc({
      rendered_app: query.app ?? "none",
      locale,
      authenticated: String(!!info),
      client_version: clientVersionLabel(ctx.req.header("X-Uniformen-Client")),
    });

    return ctx.json(
      {
        headAssets: [
          renderUniformenStyleTag(),
          renderUniformenHeadScript(),
          navProps.themeSwitcher ? renderColorModeHeadScript() : "",
          navProps.cookieBanner ? renderCookieBannerScript() : "",
        ].join(""),
        // Put `user`, `isEnturUser` and `aiAgent` after `navProps` so the query cannot
        // override them. They depend on the verified token, never only on the URL.
        headerHtml: await renderComponentToString(
          <TopNavigation
            {...navProps}
            locale={locale}
            user={user}
            isEnturUser={isEnturOrganisation(info)}
            notifications={notifications}
            aiAgent={aiAgent}
            chatAccessToken={chatAccessToken}
          />,
        ),
        scripts: renderUniformenScripts(),
        // The app renders its page in this language, so the header and the page
        // match also when the app sent no `locale`.
        locale,
        ...(preferences && { preferences }),
        csp: {
          "style-src": [uniformenCssHash],
          "script-src": [
            uniformenHeadScriptHash,
            uniformenScriptsHash,
            ...(navProps.themeSwitcher ? [colorModeHeadScriptHash] : []),
            ...(navProps.cookieBanner ? cookieBannerCsp["script-src"] : []),
          ],
          // Clicking a notification or sending a chat question both send a request,
          // to the app's `proxyUrl` or else straight to uniformen. `'self'` is the
          // embedding page's own origin, which most pages need anyway, and it costs
          // nothing to repeat for a page that already allows it.
          "connect-src": [
            "'self'",
            ...(navProps.proxyUrl ? [] : [uniformenOrigin]),
            ...(navProps.cookieBanner ? cookieBannerCsp["connect-src"] : []),
          ],
          ...(navProps.cookieBanner && {
            "img-src": cookieBannerCsp["img-src"],
            "frame-src": cookieBannerCsp["frame-src"],
          }),
        },
      },
      200,
    );
  });
}
