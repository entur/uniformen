import { config, type AuthTenant } from "../config";
import { CachedLookup } from "./cachedLookup";
import type { Notifications } from "../types";
import { correlationHeaders, logger } from "../logging/logger";
import { createReadNotificationToken, MESSAGES_PATH } from "./notificationsProxy";

/** One notification text in one language. `language` is an ISO 639-3 code, e.g. "nob". */
export type LocalisedMessage = {
  language: string;
  title: string;
  body: string;
};

/**
 * One notification from the notification center.
 *
 * `service`, `type` and `variant` are plain strings, not unions, because the API
 * can add new values without us changing this file. Values seen so far are
 * `service: "PERMISSION_ADMIN"`, `type: "ROLE_REQUEST"` and
 * `variant: "INFORMATION"`.
 */
export type NotificationResponseItem = {
  id: number;
  /** The id of the thing the notification is about. The API can leave it out. */
  referenceId: string | null;
  /** When the notification was created, as an ISO 8601 timestamp. */
  created: string;
  /** The Auth0 tenant the user belongs to, e.g. "partner". */
  authority: string;
  /** The user's `sub` claim. */
  subject: string;
  service: string;
  type: string;
  variant: string;
  messages: LocalisedMessage[];
};

/** What the notification center returns: the user's notifications, newest first. */
export type NotificationResponse = NotificationResponseItem[];

export type NotificationService = {
  /**
   * Fetches the signed-in user's notifications. Returns `undefined` on any
   * failure and never throws, so callers can render the bar without a try/catch.
   * `items` holds at most the five newest notifications, and `totalCount` counts
   * all of them. A user with no notifications gets an empty `items` and a
   * `totalCount` of 0, which is different from a failed lookup.
   */
  getNotifications(
    tenantName: AuthTenant["name"],
    token: string,
    sub: string,
    options?: { browserTokens?: boolean },
  ): Promise<Notifications | undefined>;

  /**
   * Removes the user's cached notifications on this instance, so the next
   * `getNotifications` fetches them again.
   */
  forget(tenantName: AuthTenant["name"], sub: string): void;
};

export type NotificationServiceOptions = {
  /** How long a successful fetch is cached. Default 5 seconds. */
  positiveTtlMs?: number;
  /** How long a failed lookup is cached. Default 30 seconds. */
  negativeTtlMs?: number;
  /** Timeout for the request. Defaults to 1 second. */
  timeoutMs?: number;
  /** Maximum number of cached users. When the cache is full, the oldest entry is removed. Default 5000. */
  maxEntries?: number;
};

/**
 * Fetches notifications and caches them in memory.
 *
 * The cache key is `tenant|sub`, the same as for userinfo. There is one endpoint
 * for both tenants, and the API reads the user from the access token, so the
 * tenant and `sub` are only used for the key. The times to live are much shorter
 * than for userinfo, because a notification list goes out of date quickly.
 *
 * Each instance of uniformen has its own cache. `forget` only clears the cache on the
 * instance that marks the notification as read, so another instance can show the
 * notification as unread for up to 5 seconds.
 */
export class NotificationServiceImpl implements NotificationService {
  private readonly notificationMessagesUri: string;
  private readonly timeoutMs: number;
  private readonly cache: CachedLookup<NotificationResponse>;

  /** `apiBaseUri` is the notification center without a path, e.g. `https://api.dev.entur.io/notification-center`. */
  constructor(apiBaseUri: string, options: NotificationServiceOptions = {}) {
    this.notificationMessagesUri = apiBaseUri + MESSAGES_PATH;
    this.timeoutMs = options.timeoutMs ?? 1_000;
    this.cache = new CachedLookup({
      positiveTtlMs: options.positiveTtlMs ?? 5_000,
      negativeTtlMs: options.negativeTtlMs ?? 30_000,
      maxEntries: options.maxEntries ?? 5_000,
    });
  }

  async getNotifications(
    tenantName: AuthTenant["name"],
    token: string,
    sub: string,
    { browserTokens = true }: { browserTokens?: boolean } = {},
  ): Promise<Notifications | undefined> {
    if (!token) return undefined;

    const response = await this.cache.get(`${tenantName}|${sub}`, () =>
      this.fetchNotifications(token),
    );

    return transformNotificationResponse(response, sub, browserTokens);
  }

  forget(tenantName: AuthTenant["name"], sub: string): void {
    this.cache.delete(`${tenantName}|${sub}`);
  }

  private async fetchNotifications(token: string): Promise<NotificationResponse | undefined> {
    try {
      const res = await fetch(this.notificationMessagesUri, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...correlationHeaders(),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) {
        logger.warn(`notifications fetch failed: HTTP ${res.status}`);
        return undefined;
      }
      const body = await res.json();
      if (!Array.isArray(body)) {
        logger.warn("notifications fetch failed: response was not an array");
        return undefined;
      }
      return body as NotificationResponse;
    } catch (error) {
      // Timeout, network error or invalid JSON. The caller renders without notifications.
      logger.warn({ err: error }, "notifications fetch failed");
      return undefined;
    }
  }
}

/**
 * The notification service for the configured API. Call `getNotifications` with
 * the values that `validateJwt` sets on the context: `authTenant`, `authToken`
 * and `jwtPayload.sub`.
 */
export const notificationService: NotificationService = new NotificationServiceImpl(
  config.notificationApiBaseUri,
);

/**
 * Transform raw Notification response to Notifications type.
 * Temporary till Notification Service has been rewritten
 *
 * Without `browserTokens`, the items get no `markAsReadToken`. The browser then
 * marks a notification as read through the app's `actionsUrl`.
 */
async function transformNotificationResponse(
  response: NotificationResponse | undefined,
  sub: string,
  browserTokens: boolean,
): Promise<Notifications | undefined> {
  if (!response) return undefined;
  const filteredItems = response.filter((r) => Array.isArray(r?.messages) && r.messages[0]);

  const notifications = await Promise.all(
    filteredItems.slice(0, 5).map(async (item) => {
      let markAsReadToken: string | undefined;
      if (browserTokens) {
        try {
          markAsReadToken = await createReadNotificationToken(sub, item.id);
        } catch (error) {
          logger.warn({ err: error }, "failed to create markAsReadToken");
        }
      }

      return {
        id: String(item.id),
        referenceId: item.referenceId,
        date: item.created,
        message: item.messages[0]!.body,
        markAsReadToken,
      };
    }),
  );
  return { items: notifications, totalCount: filteredItems.length };
}
