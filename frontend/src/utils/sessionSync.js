const DEFAULT_CHANNEL_NAME = "ss_auth_sync";
const DEFAULT_LOCK_NAME = "ss_auth_refresh_lock";
const CROSS_TAB_FRESH_WINDOW_MS = 5000;

/**
 * Coordinates single-flight token refresh within a tab and across same-origin tabs
 * using Web Locks (when available) + BroadcastChannel in-memory sync.
 * Never persists access or refresh tokens to localStorage/sessionStorage.
 */
export function createSessionCoordinator({
  refreshFn,
  onSessionUpdated,
  onSessionCleared,
  channelName = DEFAULT_CHANNEL_NAME,
  lockName = DEFAULT_LOCK_NAME,
  BroadcastChannelImpl = typeof BroadcastChannel !== "undefined" ? BroadcastChannel : null,
  locksApi = typeof navigator !== "undefined" && navigator?.locks?.request ? navigator.locks : null,
  nowFn = () => Date.now(),
  freshWindowMs = CROSS_TAB_FRESH_WINDOW_MS,
} = {}) {
  let inFlightPromise = null;
  let lastRefresh = null; // { token, user, timestamp }
  let lastClearedAt = 0;

  const channel = BroadcastChannelImpl ? new BroadcastChannelImpl(channelName) : null;

  if (channel) {
    channel.onmessage = (event) => {
      const msg = event?.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "SESSION_REFRESHED" && msg.session?.access_token && msg.session?.user) {
        lastRefresh = {
          token: msg.session.access_token,
          user: msg.session.user,
          timestamp: Number(msg.timestamp) || nowFn(),
        };
        onSessionUpdated?.(msg.session);
      } else if (msg.type === "SESSION_CLEARED") {
        lastRefresh = null;
        lastClearedAt = Number(msg.timestamp) || nowFn();
        onSessionCleared?.();
      }
    };
  }

  const post = (payload) => {
    try {
      channel?.postMessage(payload);
    } catch {
      // Ignore closed channel errors during teardown
    }
  };

  const withCrossTabLock = async (fn) => {
    if (locksApi && typeof locksApi.request === "function") {
      return locksApi.request(lockName, fn);
    }
    return fn();
  };

  const coordinateRefresh = async (staleAccessToken = null) => {
    if (inFlightPromise) {
      return inFlightPromise;
    }

    const startedAt = nowFn();
    inFlightPromise = (async () => {
      try {
        return await withCrossTabLock(async () => {
          const now = nowFn();
          if (
            lastRefresh &&
            lastRefresh.token &&
            now - lastRefresh.timestamp <= freshWindowMs &&
            lastRefresh.token !== staleAccessToken
          ) {
            onSessionUpdated?.({
              access_token: lastRefresh.token,
              user: lastRefresh.user,
            });
            return lastRefresh.token;
          }

          if (lastClearedAt > startedAt) {
            onSessionCleared?.();
            return null;
          }

          const res = await refreshFn();
          if (!res || typeof res.access_token !== "string" || !res.access_token || !res.user) {
            lastRefresh = null;
            lastClearedAt = nowFn();
            onSessionCleared?.();
            post({ type: "SESSION_CLEARED", timestamp: lastClearedAt });
            return null;
          }

          lastRefresh = {
            token: res.access_token,
            user: res.user,
            timestamp: nowFn(),
          };
          onSessionUpdated?.(res);
          post({
            type: "SESSION_REFRESHED",
            session: { access_token: res.access_token, user: res.user },
            timestamp: lastRefresh.timestamp,
          });
          return res.access_token;
        });
      } catch {
        lastRefresh = null;
        lastClearedAt = nowFn();
        onSessionCleared?.();
        post({ type: "SESSION_CLEARED", timestamp: lastClearedAt });
        return null;
      } finally {
        inFlightPromise = null;
      }
    })();

    return inFlightPromise;
  };

  const notifyLogin = (sessionData) => {
    if (!sessionData?.access_token || !sessionData?.user) return;
    lastRefresh = {
      token: sessionData.access_token,
      user: sessionData.user,
      timestamp: nowFn(),
    };
    post({
      type: "SESSION_REFRESHED",
      session: { access_token: sessionData.access_token, user: sessionData.user },
      timestamp: lastRefresh.timestamp,
    });
  };

  const notifyLogout = () => {
    lastRefresh = null;
    lastClearedAt = nowFn();
    post({ type: "SESSION_CLEARED", timestamp: lastClearedAt });
  };

  const close = () => {
    try {
      channel?.close();
    } catch {
      // Ignore
    }
  };

  return {
    coordinateRefresh,
    notifyLogin,
    notifyLogout,
    close,
  };
}
