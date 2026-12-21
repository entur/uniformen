import { prometheus } from "@hono/prometheus";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";
import { Counter, Registry } from "prom-client";
import { isPortalApplicationId } from "./components/portalApplications";

const registry = new Registry();

const { printMetrics, registerMetrics } = prometheus({
  registry,
  collectDefaultMetrics: true,
  metricOptions: {
    requestDuration: {
      // Use this name instead of 'http_request_duration_seconds', as described in
      // entur/ai observability.md.
      name: "http_server_requests_seconds",
      // These run after the handler, so index -1 gives the route that handled the
      // request instead of this middleware's "*". Set route here too, because
      // @hono/prometheus 1.0.3 reads c.req.routePath, which Hono 5 removed.
      // TODO: remove the route label when @hono/prometheus supports Hono 5.
      customLabels: {
        route: (c) => routePath(c, -1),
        uri: (c) => routePath(c, -1),
        consumer_app: (c) => consumerAppLabel(c.req.header("X-Uniformen-Consumer")),
      },
    },
    requestsTotal: { disabled: true },
  },
});

const metricsRoute = createMiddleware((c, next) =>
  // Do not count requests to the /actuator endpoints.
  c.req.path.startsWith("/actuator") ? next() : registerMetrics(c, next),
);

export const ssrRequestMetric = new Counter({
  name: "uniformen_ssr_requests",
  help: "SSR layout renders, by app, locale, whether a user is authenticated or not, and client package version",
  labelNames: ["rendered_app", "locale", "authenticated", "client_version"],
  registers: [registry],
});

/**
 * Returns the portal application id from the `X-Uniformen-Consumer` header. Returns
 * "none" when the header is missing or empty, and "other" for any value that is not a
 * portal application id. Anyone can send the header, so only known ids become label
 * values.
 */
export function consumerAppLabel(header: string | undefined): string {
  if (!header) return "none";
  return isPortalApplicationId(header) ? header : "other";
}

/**
 * The most client versions that get their own label value. Anyone can send the
 * header, and each new value creates a metric series that is kept for as long as
 * the process runs. This limit keeps the number of series small.
 */
export const MAX_CLIENT_VERSIONS = 50;

const seenClientVersions = new Set<string>();

/**
 * Returns the package version from the `X-Uniformen-Client` header, for example
 * `0.15.0`. Returns "none" when the header is missing and "unknown" when it has
 * another format. When `MAX_CLIENT_VERSIONS` versions have been seen, it returns
 * "other" for any new version.
 */
export function clientVersionLabel(header: string | undefined): string {
  if (header === undefined) return "none";
  const version = /^@entur\/uniformen@(\d+\.\d+\.\d+)$/.exec(header)?.[1];
  if (!version) return "unknown";
  if (seenClientVersions.has(version)) return version;
  if (seenClientVersions.size >= MAX_CLIENT_VERSIONS) return "other";
  seenClientVersions.add(version);
  return version;
}

export { printMetrics, metricsRoute };
