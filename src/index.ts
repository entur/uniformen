import { OpenAPIHono } from "@hono/zod-openapi";
import { serveStatic } from "hono/bun";
import { HTTPException } from "hono/http-exception";
import { actionRoutes } from "./actions/actionRoutes";
import { chatProxyConfig, chatProxyRoutes } from "./chat/chatProxy";
import { environment } from "./config";
import { beginShutdown, isReady } from "./lifecycle";
import { previewRoutes } from "./ssr/preview";
import { uniformenSsrRoutes } from "./ssr/ssr";
import { printMetrics, metricsRoute } from "./metrics";
import { notificationsProxyRoute } from "./auth/notificationsProxy";
import { logger, logUncaughtErrors } from "./logging/logger";
import { requestLogging } from "./logging/requestLogging";

export const app = new OpenAPIHono();

const PORT = 4123;

/**
 * How long the server keeps accepting requests after SIGTERM.
 *
 * Kubernetes stops routing to a pod and sends SIGTERM at about the same time, so
 * requests can still arrive for a short while after the signal. Serving them
 * means no requests fail during a rollout. The whole shutdown must finish within
 * Kubernetes' 30-second grace period.
 */
const SHUTDOWN_DRAIN_MS = 5_000;

/** How long open requests get to finish before their connections are closed. */
const SHUTDOWN_STOP_MS = 10_000;

/**
 * Files that browsers and crawlers ask for at the root of the site, mapped to the
 * file on disk. Browsers ask for the icons even when the page does not link to them.
 */
const ROOT_FILES: Record<string, string> = {
  "/favicon.ico": "./src/static/icons/favicon.ico",
  "/favicon.svg": "./src/static/icons/favicon.svg",
  "/apple-touch-icon.png": "./src/static/icons/apple-touch-icon.png",
  "/apple-touch-icon-precomposed.png": "./src/static/icons/apple-touch-icon.png",
  "/robots.txt": "./src/static/robots.txt",
};

// Do not log health checks, metrics, static files or CORS preflight requests.
app.use(
  "*",
  requestLogging(
    (method, path) =>
      method === "OPTIONS" ||
      path.startsWith("/actuator") ||
      path.startsWith("/static/") ||
      path in ROOT_FILES,
  ),
);
// Returns the same responses as Hono's default error handler, but does not print the
// error. See `requestLogging`.
app.onError((error, c) => {
  if (error instanceof HTTPException) {
    const res = error.getResponse();
    return c.newResponse(res.body, res);
  }
  return c.text("Internal Server Error", 500);
});

app.use("*", metricsRoute);
app.get("/actuator/prometheus", printMetrics);

// Liveness says the process is running. Readiness says the pod should get
// traffic, and it fails as soon as shutdown starts.
app.get("/actuator/health/liveness", (c) => c.json({ status: "UP" }));
app.get("/actuator/health/readiness", (c) =>
  isReady() ? c.json({ status: "UP" }) : c.json({ status: "OUT_OF_SERVICE" }, 503),
);

app.use("/static/*", serveStatic({ root: "./src" }));
for (const [route, file] of Object.entries(ROOT_FILES)) {
  app.get(
    route,
    serveStatic({
      path: file,
      onFound: (_path, c) => {
        // The files rarely change, so browsers can keep them for a week. The names
        // have no hash, so a new icon can take up to a week to show everywhere.
        c.header("Cache-Control", "public, max-age=604800");
      },
    }),
  );
}

uniformenSsrRoutes(app);
previewRoutes(app);
chatProxyRoutes(app, chatProxyConfig, environment);
notificationsProxyRoute(app);
actionRoutes(app, chatProxyConfig);

app.doc("/doc", {
  openapi: "3.0.0",
  info: {
    version: "1.0.0",
    title: "Uniformen",
  },
});

// Only start the server when this file is run directly. Tests import `app`
// without starting a server.
if (import.meta.main) {
  logUncaughtErrors();

  // Bun closes a connection that has been quiet for 10 seconds by default. A chat
  // answer can take up to `CHAT_DEADLINE_MS`, so keep this higher.
  const server = Bun.serve({ port: PORT, fetch: app.fetch, idleTimeout: 60 });
  logger.info(`Uniformen is running on ${server.url}`);

  /**
   * Fails readiness, keeps serving for `SHUTDOWN_DRAIN_MS`, then stops accepting
   * new connections and lets open requests finish. Without this, requests that
   * arrive during a rollout would get a dropped connection.
   */
  const shutdown = async (signal: string) => {
    if (!beginShutdown()) return;
    logger.info(`${signal} received, draining for ${SHUTDOWN_DRAIN_MS}ms`);
    await Bun.sleep(SHUTDOWN_DRAIN_MS);
    // Wait for open requests to finish, but at most `SHUTDOWN_STOP_MS`. Then close
    // all connections, so a connection that never ends does not keep the pod alive.
    await Promise.race([server.stop(), Bun.sleep(SHUTDOWN_STOP_MS)]);
    await server.stop(true);
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}
