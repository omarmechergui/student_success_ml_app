import assert from "node:assert/strict";
import test from "node:test";

import { api, configureApiAuth } from "../src/services/api.js";
import { sanitizeRedirectPath } from "../src/utils/redirect.js";
import { createSessionCoordinator } from "../src/utils/sessionSync.js";

test("sanitizeRedirectPath allows safe internal paths and rejects all untrusted redirect inputs", () => {
  // Normal internal paths
  assert.equal(sanitizeRedirectPath("/"), "/");
  assert.equal(sanitizeRedirectPath("/history"), "/history");
  assert.equal(sanitizeRedirectPath("/predict"), "/predict");
  assert.equal(sanitizeRedirectPath("/admin/users?role=user"), "/admin/users?role=user");

  // External absolute URLs
  assert.equal(sanitizeRedirectPath("https://evil.example"), "/");
  assert.equal(sanitizeRedirectPath("http://evil.example/login"), "/");
  assert.equal(sanitizeRedirectPath("javascript:alert(1)"), "/");

  // Protocol-relative URLs
  assert.equal(sanitizeRedirectPath("//evil.example"), "/");
  assert.equal(sanitizeRedirectPath("//evil.example/path"), "/");

  // Backslash-based redirect attempts
  assert.equal(sanitizeRedirectPath("/\\evil.example"), "/");
  assert.equal(sanitizeRedirectPath("\\evil.example"), "/");
  assert.equal(sanitizeRedirectPath("\\/evil.example"), "/");
  assert.equal(sanitizeRedirectPath("/history\\evil"), "/");

  // Encoded redirect attempts
  assert.equal(sanitizeRedirectPath("/%2fevil.example"), "/");
  assert.equal(sanitizeRedirectPath("/%2F/evil.example"), "/");
  assert.equal(sanitizeRedirectPath("/%5cevil.example"), "/");
  assert.equal(sanitizeRedirectPath("%2f%2fevil.example"), "/");
  assert.equal(sanitizeRedirectPath("/%0d%0aSet-Cookie:a=b"), "/");
  assert.equal(sanitizeRedirectPath("/%09/evil.example"), "/");
  assert.equal(sanitizeRedirectPath("/bad%zz"), "/");
  assert.equal(sanitizeRedirectPath("/%252f/evil.example"), "/");

  // Missing or malformed redirect state
  assert.equal(sanitizeRedirectPath(undefined), "/");
  assert.equal(sanitizeRedirectPath(null), "/");
  assert.equal(sanitizeRedirectPath(""), "/");
  assert.equal(sanitizeRedirectPath("   "), "/");
  assert.equal(sanitizeRedirectPath({ pathname: "/history" }), "/");
  assert.equal(sanitizeRedirectPath(123), "/");
});

test("API client omits Authorization header on refreshSession/logout, never leaks omitAuthHeader to fetch, and retries single-flight on 401", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let currentToken = "expired.access.token";
  let refreshCallCount = 0;

  try {
    configureApiAuth({
      getAccessToken: () => currentToken,
      onUnauthorizedRefresh: async () => {
        refreshCallCount += 1;
        const refreshed = await api.refreshSession();
        currentToken = refreshed.access_token;
        return currentToken;
      },
    });

    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url, init });
      const path = new URL(url).pathname;

      if (path === "/api/auth/refresh") {
        // Must NOT send expired Bearer token and must NOT leak custom options
        assert.equal(init.headers.Authorization, undefined);
        assert.equal(init.headers.authorization, undefined);
        assert.equal("omitAuthHeader" in init, false);
        assert.equal("skipAutoRefresh" in init, false);
        assert.equal(init.credentials, "include");
        assert.equal(init.headers["X-Requested-With"], "XMLHttpRequest");
        assert.equal(init.headers["Content-Type"], "application/json");
        return new Response(
          JSON.stringify({ access_token: "fresh.access.token", user: { user_id: "usr_1", role: "user" } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (path === "/api/auth/logout") {
        assert.equal(init.headers.Authorization, undefined);
        assert.equal("omitAuthHeader" in init, false);
        assert.equal(init.credentials, "include");
        return new Response(JSON.stringify({ logged_out: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (path === "/api/predictions/history") {
        if (init.headers.Authorization === "Bearer expired.access.token") {
          return new Response(JSON.stringify({ detail: "Invalid or expired access token." }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        }
        if (init.headers.Authorization === "Bearer fresh.access.token") {
          return new Response(JSON.stringify({ total: 0, items: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
      }

      return new Response(JSON.stringify({ detail: "Not found" }), { status: 404 });
    };

    const historyRes = await api.getPredictionHistory();
    assert.deepEqual(historyRes, { total: 0, items: [] });
    assert.equal(refreshCallCount, 1);
    assert.equal(calls.length, 3);
    assert.equal(new URL(calls[0].url).pathname, "/api/predictions/history");
    assert.equal(new URL(calls[1].url).pathname, "/api/auth/refresh");
    assert.equal(new URL(calls[2].url).pathname, "/api/predictions/history");

    // Verify logout also omits stale token even if tokenProvider returns one
    currentToken = "stale.token.before.logout";
    const logoutRes = await api.logout();
    assert.deepEqual(logoutRes, { logged_out: true });

    // Verify 401 on refreshSession itself does NOT trigger recursive auto-refresh
    globalThis.fetch = async (url) => {
      calls.push({ url });
      return new Response(JSON.stringify({ detail: "Refresh cookie missing." }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    };
    const countBefore = calls.length;
    await assert.rejects(() => api.refreshSession(), /Refresh cookie missing/);
    assert.equal(calls.length - countBefore, 1);
  } finally {
    globalThis.fetch = originalFetch;
    configureApiAuth({ getAccessToken: () => null, onUnauthorizedRefresh: null });
  }
});

test("Cross-tab session coordinator serializes simultaneous refreshes, syncs BroadcastChannel, and clears on incomplete/failed refresh", async () => {
  const channels = new Map();
  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      if (!channels.has(name)) channels.set(name, new Set());
      channels.get(name).add(this);
    }
    postMessage(data) {
      for (const peer of channels.get(this.name) || []) {
        if (peer !== this && typeof peer.onmessage === "function") {
          peer.onmessage({ data: structuredClone(data) });
        }
      }
    }
    close() {
      channels.get(this.name)?.delete(this);
    }
  }

  let lockChain = Promise.resolve();
  const mockLocks = {
    request(_name, fn) {
      const next = lockChain.then(() => fn());
      lockChain = next.catch(() => {});
      return next;
    },
  };

  let networkRefreshCalls = 0;
  let tabASession = null;
  let tabBSession = null;
  let tabACleared = 0;
  let tabBCleared = 0;

  const coordA = createSessionCoordinator({
    BroadcastChannelImpl: MockBroadcastChannel,
    locksApi: mockLocks,
    refreshFn: async () => {
      networkRefreshCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { access_token: "rotated.token.v2", user: { user_id: "usr_1", role: "user" } };
    },
    onSessionUpdated: (s) => {
      tabASession = s;
    },
    onSessionCleared: () => {
      tabASession = null;
      tabACleared += 1;
    },
  });

  const coordB = createSessionCoordinator({
    BroadcastChannelImpl: MockBroadcastChannel,
    locksApi: mockLocks,
    refreshFn: async () => {
      networkRefreshCalls += 1;
      return { access_token: "should.not.happen", user: { user_id: "usr_1", role: "user" } };
    },
    onSessionUpdated: (s) => {
      tabBSession = s;
    },
    onSessionCleared: () => {
      tabBSession = null;
      tabBCleared += 1;
    },
  });

  try {
    // Both tabs hit 401 with the same expired token simultaneously
    const [tokA, tokB] = await Promise.all([
      coordA.coordinateRefresh("expired.token.v1"),
      coordB.coordinateRefresh("expired.token.v1"),
    ]);

    assert.equal(networkRefreshCalls, 1, "Only ONE network refresh should occur across two tabs");
    assert.equal(tokA, "rotated.token.v2");
    assert.equal(tokB, "rotated.token.v2");
    assert.equal(tabASession?.access_token, "rotated.token.v2");
    assert.equal(tabBSession?.access_token, "rotated.token.v2");

    // Logout in Tab A clears Tab B immediately
    coordA.notifyLogout();
    assert.equal(tabBSession, null);
    assert.equal(tabBCleared, 1);

    // Incomplete refresh response (missing user or token) clears session rather than leaving inconsistent state
    const coordIncomplete = createSessionCoordinator({
      BroadcastChannelImpl: MockBroadcastChannel,
      locksApi: mockLocks,
      refreshFn: async () => ({ access_token: "orphan.only" }),
      onSessionUpdated: () => {
        throw new Error("Should not apply incomplete session");
      },
      onSessionCleared: () => {
        tabACleared += 1;
      },
    });
    const badTok = await coordIncomplete.coordinateRefresh("stale");
    assert.equal(badTok, null);
    assert.ok(tabACleared >= 1);
    coordIncomplete.close();
  } finally {
    coordA.close();
    coordB.close();
  }
});
