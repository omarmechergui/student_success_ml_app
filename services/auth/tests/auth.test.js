import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";

import { seedAdminUser } from "../scripts/seed-admin.js";
import { createAuthApp, REFRESH_COOKIE_NAME } from "../src/app.js";
import { loadAuthConfig } from "../src/config.js";
import { AuthDatabaseManager } from "../src/db.js";
import { hashPassword, verifyPassword } from "../src/password.js";

function matchesFilter(doc, filter = {}) {
  for (const [key, val] of Object.entries(filter)) {
    if (key === "$or") {
      if (!val.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const actual = doc[key];
    if (val && typeof val === "object" && !(val instanceof Date) && !(val instanceof ObjectId)) {
      if ("$regex" in val) {
        const rx = new RegExp(val.$regex, val.$options || "");
        if (typeof actual !== "string" || !rx.test(actual)) return false;
      }
    } else if (actual !== val) {
      return false;
    }
  }
  return true;
}

class MemoryCollection {
  constructor() {
    this.docs = [];
    this.indexes = [];
  }
  async createIndex(keys, opts = {}) {
    this.indexes.push({ keys, ...opts });
  }
  async insertOne(doc) {
    for (const idx of this.indexes) {
      if (!idx.unique) continue;
      const fields = Object.keys(idx.keys);
      const conflict = this.docs.some((d) => fields.every((f) => d[f] !== undefined && d[f] === doc[f]));
      if (conflict) {
        const err = new Error(`Duplicate key on ${fields.join(",")}`);
        err.code = 11000;
        throw err;
      }
    }
    const copy = structuredClone({ _id: new ObjectId(), ...doc });
    this.docs.push(copy);
    return { insertedId: copy._id };
  }
  async findOne(filter) {
    const found = this.docs.find((d) => matchesFilter(d, filter));
    return found ? structuredClone(found) : null;
  }
  async updateOne(filter, update) {
    const doc = this.docs.find((d) => matchesFilter(d, filter));
    if (!doc) return { matchedCount: 0, modifiedCount: 0 };
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        doc[k] = Number(doc[k] || 0) + v;
      }
    }
    return { matchedCount: 1, modifiedCount: 1 };
  }
  async updateMany(filter, update) {
    let count = 0;
    for (const doc of this.docs) {
      if (matchesFilter(doc, filter)) {
        if (update.$set) Object.assign(doc, structuredClone(update.$set));
        count += 1;
      }
    }
    return { matchedCount: count, modifiedCount: count };
  }
  async countDocuments(filter = {}) {
    return this.docs.filter((d) => matchesFilter(d, filter)).length;
  }
  find(filter = {}) {
    let results = this.docs.filter((d) => matchesFilter(d, filter)).map((d) => structuredClone(d));
    const cursor = {
      sort(spec) {
        const [[k, dir]] = Object.entries(spec);
        results.sort((a, b) => (a[k] < b[k] ? -dir : a[k] > b[k] ? dir : 0));
        return cursor;
      },
      skip(n) {
        results = results.slice(n);
        return cursor;
      },
      limit(n) {
        results = results.slice(0, n);
        return cursor;
      },
      async toArray() {
        return results;
      },
    };
    return cursor;
  }
}

function createMemoryDb() {
  const cols = new Map();
  return {
    collection(name) {
      if (!cols.has(name)) cols.set(name, new MemoryCollection());
      return cols.get(name);
    },
  };
}

function extractCookie(setCookieHeader, name) {
  if (!setCookieHeader) return null;
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const raw of list) {
    if (raw.startsWith(`${name}=`)) {
      return raw.split(";")[0].slice(name.length + 1);
    }
  }
  return null;
}

async function startTestAuthServer() {
  const config = loadAuthConfig({
    loadEnv: false,
    internalServiceSecret: "test-internal-secret",
    jwtAccessSecret: "test-jwt-secret-must-be-long-enough-123",
    enableRateLimit: false,
  });
  const dbManager = new AuthDatabaseManager(config, { memoryDb: createMemoryDb() });
  await dbManager.ensureIndexes();
  const app = createAuthApp(config, dbManager);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    dbManager,
    config,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("Argon2id password hashing produces PHC digest and verifies accurately", async () => {
  const hash = await hashPassword("StudentPass2026!");
  assert.ok(hash.startsWith("$argon2id$v=19$"));
  assert.equal(await verifyPassword("StudentPass2026!", hash), true);
  assert.equal(await verifyPassword("WrongPassword1!", hash), false);
});

test("Auth lifecycle: register, role escalation block, login, rotation, reuse revocation, logout", async () => {
  const ctx = await startTestAuthServer();
  const internalHeaders = {
    "content-type": "application/json",
    "x-internal-service-token": "test-internal-secret",
  };

  try {
    // Direct access without internal token must fail (403)
    const rNoSecret = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@b.com", password: "Password123" }),
    });
    assert.equal(rNoSecret.status, 403);

    // Public registration must reject client-supplied role="admin"
    const rEscalate = await fetch(`${ctx.baseUrl}/auth/register`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({
        email: "hacker@school.edu",
        display_name: "Evil User",
        password: "Password123!",
        role: "admin",
      }),
    });
    assert.equal(rEscalate.status, 400);

    // Valid registration creates normal user
    const rReg = await fetch(`${ctx.baseUrl}/auth/register`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({
        email: "alice@school.edu",
        display_name: "Alice Student",
        password: "Password123!",
      }),
    });
    assert.equal(rReg.status, 201);
    const regBody = await rReg.json();
    assert.equal(regBody.user.role, "user");
    assert.ok(regBody.access_token);
    assert.equal(regBody.user.password_hash, undefined);

    const cookie1 = extractCookie(rReg.headers.getSetCookie?.() || rReg.headers.get("set-cookie"), REFRESH_COOKIE_NAME);
    assert.ok(cookie1);

    // /auth/me succeeds with access token
    const rMe = await fetch(`${ctx.baseUrl}/auth/me`, {
      headers: { ...internalHeaders, authorization: `Bearer ${regBody.access_token}` },
    });
    assert.equal(rMe.status, 200);
    assert.equal((await rMe.json()).user.email, "alice@school.edu");

    // Normal user cannot reach /admin/users
    const rUserAdmin = await fetch(`${ctx.baseUrl}/admin/users`, {
      headers: { ...internalHeaders, authorization: `Bearer ${regBody.access_token}` },
    });
    assert.equal(rUserAdmin.status, 403);

    // Wrong password returns 401
    const rBadLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "alice@school.edu", password: "WrongPassword123!" }),
    });
    assert.equal(rBadLogin.status, 401);

    // Refresh token rotation
    const rRef1 = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookie1}` },
    });
    assert.equal(rRef1.status, 200);
    const refBody1 = await rRef1.json();
    const cookie2 = extractCookie(rRef1.headers.getSetCookie?.() || rRef1.headers.get("set-cookie"), REFRESH_COOKIE_NAME);
    assert.ok(cookie2 && cookie2 !== cookie1);

    // Reuse detection: replaying cookie1 revokes cookie2's entire family
    const rReplay = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookie1}` },
    });
    assert.equal(rReplay.status, 401);

    const rAfterRevoke = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookie2}` },
    });
    assert.equal(rAfterRevoke.status, 401);

    // Re-login and logout cleanly revokes new session
    const rLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "alice@school.edu", password: "Password123!" }),
    });
    assert.equal(rLogin.status, 200);
    const cookie3 = extractCookie(rLogin.headers.getSetCookie?.() || rLogin.headers.get("set-cookie"), REFRESH_COOKIE_NAME);
    const rLogout = await fetch(`${ctx.baseUrl}/auth/logout`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookie3}` },
    });
    assert.equal(rLogout.status, 200);
    const rPostLogoutRefresh = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookie3}` },
    });
    assert.equal(rPostLogoutRefresh.status, 401);
  } finally {
    await ctx.close();
  }
});

test("Admin bootstrap CLI, role/status management, and immediate session revocation", async () => {
  const ctx = await startTestAuthServer();
  const internalHeaders = {
    "content-type": "application/json",
    "x-internal-service-token": "test-internal-secret",
  };

  try {
    const seedRes = await seedAdminUser(ctx.dbManager, {
      email: "admin@school.edu",
      password: "AdminStrongPassword99!",
      displayName: "Chief Admin",
    });
    assert.equal(seedRes.created, true);

    // Login as Admin
    const rAdminLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "admin@school.edu", password: "AdminStrongPassword99!" }),
    });
    assert.equal(rAdminLogin.status, 200);
    const adminBody = await rAdminLogin.json();
    assert.equal(adminBody.user.role, "admin");

    // Register normal user Bob
    const rBob = await fetch(`${ctx.baseUrl}/auth/register`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({
        email: "bob@school.edu",
        display_name: "Bob User",
        password: "BobPassword123!",
      }),
    });
    const bobBody = await rBob.json();

    // Admin lists users cleanly
    const rUsers = await fetch(`${ctx.baseUrl}/admin/users`, {
      headers: {
        ...internalHeaders,
        authorization: `Bearer ${adminBody.access_token}`,
        "x-actor-role": "admin",
      },
    });
    assert.equal(rUsers.status, 200);
    assert.equal((await rUsers.json()).total, 2);

    // Admin disables Bob -> Bob's existing access token immediately fails (/auth/me -> 403)
    const rDisable = await fetch(`${ctx.baseUrl}/admin/users/${bobBody.user.user_id}/status`, {
      method: "PATCH",
      headers: {
        ...internalHeaders,
        authorization: `Bearer ${adminBody.access_token}`,
        "x-actor-role": "admin",
      },
      body: JSON.stringify({ status: "disabled" }),
    });
    assert.equal(rDisable.status, 200);

    const rBobMe = await fetch(`${ctx.baseUrl}/auth/me`, {
      headers: { ...internalHeaders, authorization: `Bearer ${bobBody.access_token}` },
    });
    assert.equal(rBobMe.status, 403);

    // Disabled user cannot log in
    const rBobLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "bob@school.edu", password: "BobPassword123!" }),
    });
    assert.equal(rBobLogin.status, 403);

    // Admin cannot self-demote
    const rSelfDemote = await fetch(`${ctx.baseUrl}/admin/users/${adminBody.user.user_id}/role`, {
      method: "PATCH",
      headers: {
        ...internalHeaders,
        authorization: `Bearer ${adminBody.access_token}`,
        "x-actor-role": "admin",
      },
      body: JSON.stringify({ role: "user" }),
    });
    assert.equal(rSelfDemote.status, 400);
  } finally {
    await ctx.close();
  }
});

test("Security regressions: fail-closed internal secret, production config checks, CSRF rejection, JSON error handler, and stale lockout reset", async () => {
  assert.throws(() => loadAuthConfig({ loadEnv: false, nodeEnv: "production" }), /JWT_ACCESS_SECRET/);
  assert.throws(
    () =>
      loadAuthConfig({
        loadEnv: false,
        nodeEnv: "production",
        jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
        internalServiceSecret: "",
      }),
    /INTERNAL_SERVICE_SECRET/
  );

  // Unconfigured internalServiceSecret must fail closed (503) rather than open
  const noSecretCfg = loadAuthConfig({ loadEnv: false, enableRateLimit: false, internalServiceSecret: "" });
  const noSecretDb = new AuthDatabaseManager(noSecretCfg, { memoryDb: createMemoryDb() });
  await noSecretDb.ensureIndexes();
  const noSecretApp = createAuthApp(noSecretCfg, noSecretDb);
  const noSecretSrv = await new Promise((resolve) => {
    const s = noSecretApp.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const p = noSecretSrv.address().port;
    const r = await fetch(`http://127.0.0.1:${p}/admin/users`);
    assert.equal(r.status, 503);
  } finally {
    await new Promise((r) => noSecretSrv.close(r));
  }

  const ctx = await startTestAuthServer();
  const internalHeaders = {
    "content-type": "application/json",
    "x-internal-service-token": "test-internal-secret",
  };
  try {
    // Malformed JSON must return clean JSON 400 without HTML stack trace
    const rBadJson = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: "{bad-json",
    });
    assert.equal(rBadJson.status, 400);
    const badText = await rBadJson.text();
    assert.equal(badText.includes("<html"), false);
    assert.equal(JSON.parse(badText).detail, "Malformed JSON request body.");

    // Non-string email object (NoSQL-style) returns 422
    const rObjEmail = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: { $ne: "" }, password: "Password123!" }),
    });
    assert.equal(rObjEmail.status, 422);

    // CSRF defense on /auth/refresh rejects form-encoded / untrusted-Referer without Origin
    const rReg = await fetch(`${ctx.baseUrl}/auth/register`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "csrf@school.edu", display_name: "Csrf User", password: "Password123!" }),
    });
    const cookie = extractCookie(rReg.headers.getSetCookie?.() || rReg.headers.get("set-cookie"), REFRESH_COOKIE_NAME);
    const rCsrfForm = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: {
        "x-internal-service-token": "test-internal-secret",
        "content-type": "application/x-www-form-urlencoded",
        referer: "https://evil.example/form.html",
        cookie: `${REFRESH_COOKIE_NAME}=${cookie}`,
      },
    });
    assert.equal(rCsrfForm.status, 403);

    // Expired lockout window resets stale failed_login_attempts so a single failure doesn't re-lock
    await ctx.dbManager.users().updateOne(
      { email: "csrf@school.edu" },
      { $set: { failed_login_attempts: 5, locked_until: new Date(Date.now() - 60_000) } }
    );
    const rAfterExpiredLock = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "csrf@school.edu", password: "WrongPassword1!" }),
    });
    assert.equal(rAfterExpiredLock.status, 401);
    const updatedUser = await ctx.dbManager.users().findOne({ email: "csrf@school.edu" });
    assert.equal(updatedUser.failed_login_attempts, 1);
    assert.equal(updatedUser.locked_until, null);
  } finally {
    await ctx.close();
  }
});
