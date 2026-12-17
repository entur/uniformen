import { config } from "../config";
import { logger } from "../logging/logger";
import type { Locale, ColorMode } from "../types";
import { MachineTokenProvider } from "./machineToken";

/** The user's choices. A value that is `undefined` is not changed. */
export type UserPreferences = {
  locale?: Locale;
  colorMode?: ColorMode;
};

/**
 * `ok` when Auth0 saved the change. `failed` covers every other answer, a timeout
 * and a missing machine token.
 */
export type UpdateResult = "ok" | "failed";

export type UserMetadataServiceOptions = {
  /** The Auth0 Management API, for example `https://tenant.eu.auth0.com/api/v2/`. */
  apiBaseUri: string;
  tokens: Pick<MachineTokenProvider, "getToken" | "clear">;
  /** Timeout for the request to Auth0. Default 5 seconds. */
  timeoutMs?: number;
};

/**
 * Writes a user's preferences to `user_metadata` in Auth0, with uniformen's own
 * Management API client.
 */
export class UserMetadataService {
  private readonly usersUri: string;
  private readonly tokens: UserMetadataServiceOptions["tokens"];
  private readonly timeoutMs: number;

  constructor(options: UserMetadataServiceOptions) {
    this.usersUri = new URL("users/", withTrailingSlash(options.apiBaseUri)).href;
    this.tokens = options.tokens;
    this.timeoutMs = options.timeoutMs ?? 5_000;
  }

  /**
   * Saves `preferences` for the user with the id `sub`. Auth0 merges the keys into
   * the user's existing `user_metadata`, so keys that are left out keep their value.
   *
   * `sub` must come from a verified access token. The client can change any user in
   * the tenant, so a value from the request would let one user change another.
   */
  async update(sub: string, preferences: UserPreferences): Promise<UpdateResult> {
    const first = await this.send(sub, preferences);
    if (first !== 401) return first;
    // Auth0 no longer accepts the cached token, for example after the client's
    // credentials were rotated. Get a new token and try once more.
    this.tokens.clear();
    const second = await this.send(sub, preferences);
    if (second !== 401) return second;
    logger.warn("user_metadata update failed: HTTP 401 with a new token");
    return "failed";
  }

  private async send(sub: string, preferences: UserPreferences): Promise<UpdateResult | 401> {
    const token = await this.tokens.getToken();
    if (!token) return "failed";
    try {
      const res = await fetch(this.usersUri + encodeURIComponent(sub), {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ user_metadata: toUserMetadata(preferences) }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.ok) return "ok";
      if (res.status === 401) return 401;
      // Do not log the body. Auth0 can include the user's profile in it.
      logger.warn(`user_metadata update failed: HTTP ${res.status}`);
      return "failed";
    } catch (error) {
      // Timeout or network error.
      logger.warn({ err: error }, "user_metadata update failed");
      return "failed";
    }
  }
}

/** Returns the preferences with the key names they have in Auth0's `user_metadata`. */
function toUserMetadata({ locale, colorMode }: UserPreferences) {
  return {
    ...(locale && { entur_locale: locale }),
    ...(colorMode && { entur_color_mode: colorMode }),
  };
}

function withTrailingSlash(uri: string): string {
  return uri.endsWith("/") ? uri : `${uri}/`;
}

/** `undefined` when the partner Management API client is not configured. */
export const partnerUserMetadataService = config.partnerManagementClient
  ? new UserMetadataService({
      apiBaseUri: config.partnerManagementClient.apiBaseUri,
      tokens: new MachineTokenProvider(config.partnerManagementClient),
    })
  : undefined;
