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
    if (key === "$and") {
      if (!val.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const actual = doc[key];
    if (val && typeof val === "object" && !(val instanceof Date) && !(val instanceof ObjectId)) {
      if ("$regex" in val) {
        const rx = new RegExp(val.$regex, val.$options || "");
        if (typeof actual !== "string" || !rx.test(actual)) return false;
      }
      if ("$gt" in val) {
        const aTime = actual instanceof Date ? actual.getTime() : actual;
        const bTime = val.$gt instanceof Date ? val.$gt.getTime() : val.$gt;
        if (actual === null || actual === undefined || !(aTime > bTime)) return false;
      }
      if ("$gte" in val) {
        const aTime = actual instanceof Date ? actual.getTime() : actual;
        const bTime = val.$gte instanceof Date ? val.$gte.getTime() : val.$gte;
        if (actual === null || actual === undefined || !(aTime >= bTime)) return false;
      }
      if ("$lte" in val) {
        const aTime = actual instanceof Date ? actual.getTime() : actual;
        const bTime = val.$lte instanceof Date ? val.$lte.getTime() : val.$lte;
        if (actual === null || actual === undefined || !(aTime <= bTime)) return false;
      }
      if ("$ne" in val && actual === val.$ne) {
        return false;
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
        jwtAccessSecret: "change-me-dev-only-access-secret-min-32-chars",
        internalServiceSecret: "StrongInternalSecret123!",
        mongoUri: "mongodb://127.0.0.1:27017",
      }),
    /JWT_ACCESS_SECRET/
  );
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
  assert.throws(
    () =>
      loadAuthConfig({
        loadEnv: false,
        nodeEnv: "production",
        jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
        internalServiceSecret: "StrongInternalSecret123!",
        mongoUri: "",
      }),
    /MONGODB_URI/
  );
  assert.throws(
    () =>
      loadAuthConfig({
        loadEnv: false,
        nodeEnv: "production",
        jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
        internalServiceSecret: "StrongInternalSecret123!",
        mongoUri: "mongodb://mongo-prod.internal:27017",
        cookieSecure: false,
      }),
    /COOKIE_SECURE/
  );
  assert.throws(
    () =>
      loadAuthConfig({
        loadEnv: false,
        nodeEnv: "production",
        jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
        internalServiceSecret: "StrongInternalSecret123!",
        mongoUri: "mongodb://localhost:27017",
        cookieSecure: true,
      }),
    /Localhost MONGODB_URI/
  );
  assert.throws(
    () =>
      new AuthDatabaseManager(
        loadAuthConfig({
          loadEnv: false,
          nodeEnv: "production",
          jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
          internalServiceSecret: "StrongInternalSecret123!",
          mongoUri: "mongodb://mongo-prod.internal:27017",
          cookieSecure: true,
        }),
        { memoryDb: createMemoryDb() }
      ),
    /In-memory database cannot be used in production/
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

test("Refresh token concurrency, expiration, disabled user, password change, and DB failure resilience", async () => {
  const ctx = await startTestAuthServer();
  const internalHeaders = {
    "content-type": "application/json",
    "x-internal-service-token": "test-internal-secret",
  };

  try {
    // Register user for rotation & concurrency tests
    const rReg = await fetch(`${ctx.baseUrl}/auth/register`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({
        email: "race@school.edu",
        display_name: "Race Tester",
        password: "Password123!",
      }),
    });
    assert.equal(rReg.status, 201);
    const regBody = await rReg.json();
    const initialCookie = extractCookie(
      rReg.headers.getSetCookie?.() || rReg.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );
    assert.ok(initialCookie);

    // 1. Deterministic concurrency race: force two simultaneous /auth/refresh requests
    // to both read the unrevoked token via findOne before either reaches updateOne.
    const refreshCol = ctx.dbManager.refreshTokens();
    const origFindOne = refreshCol.findOne.bind(refreshCol);
    const origUpdateOne = refreshCol.updateOne.bind(refreshCol);
    const capturedUpdateFilters = [];
    let barrierReads = 0;
    let releaseBarrier;
    const bothReadPromise = new Promise((resolve) => {
      releaseBarrier = resolve;
    });

    refreshCol.findOne = async (filter) => {
      const doc = await origFindOne(filter);
      if (filter && "token_hash" in filter && !("token_id" in filter)) {
        barrierReads += 1;
        if (barrierReads <= 2) {
          if (barrierReads === 2) {
            releaseBarrier();
          } else {
            await bothReadPromise;
          }
        }
      }
      return doc;
    };
    refreshCol.updateOne = async (filter, update) => {
      capturedUpdateFilters.push({ filter, update });
      return origUpdateOne(filter, update);
    };

    const [resA, resB] = await Promise.all([
      fetch(`${ctx.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${initialCookie}` },
      }),
      fetch(`${ctx.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${initialCookie}` },
      }),
    ]);

    refreshCol.findOne = origFindOne;
    refreshCol.updateOne = origUpdateOne;

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 401]);

    // Verify atomic CAS filter checked token_id, token_hash, revoked_at: null, expires_at: { $gt }
    const casCalls = capturedUpdateFilters.filter((c) => "replaced_by_token_id" in (c.update?.$set || {}));
    assert.ok(casCalls.length >= 2);
    for (const { filter: f } of casCalls) {
      assert.ok(f.token_id);
      assert.ok(f.token_hash);
      assert.equal(f.revoked_at, null);
      assert.ok(f.expires_at && f.expires_at.$gt instanceof Date);
    }

    // At most one replacement token created for the user's family
    const allTokens = await refreshCol.find({ user_id: regBody.user.user_id }).toArray();
    assert.equal(allTokens.length, 2, "Exactly 1 initial token + 1 replacement token must exist");

    // Because concurrent reuse was detected by the losing request, the family is revoked;
    // using the winning replacement cookie is rejected (forcing safe re-login).
    const winnerRes = resA.status === 200 ? resA : resB;
    const winnerCookie = extractCookie(
      winnerRes.headers.getSetCookie?.() || winnerRes.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );
    assert.ok(winnerCookie);
    const rPostRaceUse = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${winnerCookie}` },
    });
    assert.equal(rPostRaceUse.status, 401);

    // 2. Fresh login -> expired token cannot be rotated
    const rLogin2 = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "race@school.edu", password: "Password123!" }),
    });
    assert.equal(rLogin2.status, 200);
    const cookieExp = extractCookie(
      rLogin2.headers.getSetCookie?.() || rLogin2.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );
    await refreshCol.updateMany(
      { user_id: regBody.user.user_id, revoked_at: null },
      { $set: { expires_at: new Date(Date.now() - 1000) } }
    );
    const rExpired = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookieExp}` },
    });
    assert.equal(rExpired.status, 401);

    // 3. Fresh login -> password change invalidates existing refresh sessions
    const rLogin3 = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "race@school.edu", password: "Password123!" }),
    });
    const login3Body = await rLogin3.json();
    const cookiePw = extractCookie(
      rLogin3.headers.getSetCookie?.() || rLogin3.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );
    const rPwChange = await fetch(`${ctx.baseUrl}/auth/change-password`, {
      method: "POST",
      headers: { ...internalHeaders, authorization: `Bearer ${login3Body.access_token}` },
      body: JSON.stringify({ current_password: "Password123!", new_password: "NewPassword456!" }),
    });
    assert.equal(rPwChange.status, 200);
    const rRefreshAfterPw = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookiePw}` },
    });
    assert.equal(rRefreshAfterPw.status, 401);

    // 4. Fresh login -> DB failure during successor insertOne fails securely without reactivating old token
    const rLogin4 = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "race@school.edu", password: "NewPassword456!" }),
    });
    const cookieDbFail = extractCookie(
      rLogin4.headers.getSetCookie?.() || rLogin4.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );
    const tokenCountBeforeFail = (await refreshCol.find({ user_id: regBody.user.user_id }).toArray()).length;
    const origInsertOne = refreshCol.insertOne.bind(refreshCol);
    refreshCol.insertOne = async () => {
      throw new Error("Simulated MongoDB write outage");
    };
    const rDbFail = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookieDbFail}` },
    });
    refreshCol.insertOne = origInsertOne;
    assert.equal(rDbFail.status, 500);
    const dbFailText = await rDbFail.text();
    assert.equal(dbFailText.includes("Simulated MongoDB"), false);
    const tokenCountAfterFail = (await refreshCol.find({ user_id: regBody.user.user_id }).toArray()).length;
    assert.equal(tokenCountAfterFail, tokenCountBeforeFail);

    // Old token must remain revoked and NOT replayable after successor failure
    const rReplayAfterDbFail = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookieDbFail}` },
    });
    assert.equal(rReplayAfterDbFail.status, 401);

    // 5. Disabled account cannot refresh
    const rLogin5 = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "race@school.edu", password: "NewPassword456!" }),
    });
    const cookieDisabled = extractCookie(
      rLogin5.headers.getSetCookie?.() || rLogin5.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );
    await ctx.dbManager.users().updateOne(
      { user_id: regBody.user.user_id },
      { $set: { status: "disabled" } }
    );
    const rDisabledRefresh = await fetch(`${ctx.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookieDisabled}` },
    });
    assert.equal(rDisabledRefresh.status, 403);

    // 6. Order-independent concurrency interleaving: loser runs updateMany BEFORE winner's insertOne;
    // successor token MUST still end up revoked so no concurrent race leaves an active successor.
    await ctx.dbManager.users().updateOne(
      { user_id: regBody.user.user_id },
      { $set: { status: "active" } }
    );
    const rLogin6 = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "race@school.edu", password: "NewPassword456!" }),
    });
    const cookieInterleave = extractCookie(
      rLogin6.headers.getSetCookie?.() || rLogin6.headers.get("set-cookie"),
      REFRESH_COOKIE_NAME
    );

    const origFind = refreshCol.findOne.bind(refreshCol);
    const origInsert = refreshCol.insertOne.bind(refreshCol);
    let readCount = 0;
    let releaseRead;
    const readWait = new Promise((r) => { releaseRead = r; });
    let releaseWinnerInsert;
    const loserDone = new Promise((r) => { releaseWinnerInsert = r; });

    refreshCol.findOne = async (filter) => {
      const doc = await origFind(filter);
      if (filter && "token_hash" in filter && !("token_id" in filter)) {
        readCount += 1;
        if (readCount === 2) releaseRead();
        else if (readCount === 1) await readWait;
      }
      return doc;
    };
    const origUpdateMany = refreshCol.updateMany.bind(refreshCol);
    refreshCol.updateMany = async (filter, update) => {
      const res = await origUpdateMany(filter, update);
      releaseWinnerInsert();
      return res;
    };
    refreshCol.insertOne = async (doc) => {
      await loserDone;
      return origInsert(doc);
    };

    const [rWin, rLose] = await Promise.all([
      fetch(`${ctx.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookieInterleave}` },
      }),
      fetch(`${ctx.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { ...internalHeaders, cookie: `${REFRESH_COOKIE_NAME}=${cookieInterleave}` },
      }),
    ]);

    refreshCol.findOne = origFind;
    refreshCol.updateMany = origUpdateMany;
    refreshCol.insertOne = origInsert;

    assert.equal(rWin.status, 401);
    assert.equal(rLose.status, 401);
    const latestFamilyTokens = await refreshCol.find({ user_id: regBody.user.user_id }).toArray();
    assert.equal(
      latestFamilyTokens.every((t) => t.revoked_at !== null),
      true,
      "All tokens in family including interleaved successor must be revoked"
    );
  } finally {
    await ctx.close();
  }
});

test("Auth DB outage and automatic readiness recovery transitions", async () => {
  let dbOnline = false;
  const memDb = createMemoryDb();
  const fakeClient = {
    async connect() {
      if (!dbOnline) throw new Error("MongoDB unreachable");
    },
    db(name) {
      if (name === "admin") {
        return {
          async command() {
            if (!dbOnline) throw new Error("Ping failed");
            return { ok: 1 };
          },
        };
      }
      return memDb;
    },
    async close() {},
  };

  const cfg = loadAuthConfig({
    loadEnv: false,
    mongoUri: "mongodb://127.0.0.1:27017",
    internalServiceSecret: "outage-test-secret",
    jwtAccessSecret: "outage-test-jwt-secret-long-enough-123",
    enableRateLimit: false,
  });
  const dbManager = new AuthDatabaseManager(cfg, { clientFactory: () => fakeClient });
  assert.equal(await dbManager.connect(), false);
  const app = createAuthApp(cfg, dbManager);
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  try {
    // During outage: /ready is 503, DB-backed login fails safely with 503 (never falls back to in-memory)
    assert.equal((await fetch(`${baseUrl}/ready`)).status, 503);
    assert.equal(
      (
        await fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-service-token": "outage-test-secret" },
          body: JSON.stringify({ email: "x@y.com", password: "Password123!" }),
        })
      ).status,
      503
    );

    // Restore MongoDB availability -> /ready automatically recovers to 200 after cooldown
    dbOnline = true;
    dbManager._lastReconnectAttemptAt = 0;
    const rReady = await fetch(`${baseUrl}/ready`);
    assert.equal(rReady.status, 200);
    assert.equal((await rReady.json()).status, "ready");
  } finally {
    await new Promise((r) => srv.close(r));
    await dbManager.close();
  }
});

test("Login enumeration protection: uniform 401 for unknown/disabled/locked wrong-password and dummy Argon2id timing", async () => {
  const ctx = await startTestAuthServer();
  const internalHeaders = {
    "content-type": "application/json",
    "x-internal-service-token": "test-internal-secret",
  };
  try {
    // Register active, disabled, and locked synthetic accounts
    for (const email of ["active-enum@school.edu", "disabled-enum@school.edu", "locked-enum@school.edu"]) {
      const r = await fetch(`${ctx.baseUrl}/auth/register`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ email, display_name: "Enum Test", password: "ValidPassword123!" }),
      });
      assert.equal(r.status, 201);
    }

    await ctx.dbManager.users().updateOne(
      { email: "disabled-enum@school.edu" },
      { $set: { status: "disabled" } }
    );
    await ctx.dbManager.users().updateOne(
      { email: "locked-enum@school.edu" },
      { $set: { failed_login_attempts: 5, locked_until: new Date(Date.now() + 600_000) } }
    );

    const probeWrong = async (email) => {
      const t0 = performance.now();
      const res = await fetch(`${ctx.baseUrl}/auth/login`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ email, password: "WrongPassword123!" }),
      });
      const elapsedMs = performance.now() - t0;
      const body = await res.json();
      return { status: res.status, detail: body.detail, elapsedMs };
    };

    const rUnknown = await probeWrong("unknown-enum@school.edu");
    const rActiveWrong = await probeWrong("active-enum@school.edu");
    const rDisabledWrong = await probeWrong("disabled-enum@school.edu");
    const rLockedWrong = await probeWrong("locked-enum@school.edu");

    assert.equal(rUnknown.status, 401);
    assert.equal(rActiveWrong.status, 401);
    assert.equal(rDisabledWrong.status, 401);
    assert.equal(rLockedWrong.status, 401);
    assert.equal(rUnknown.detail, "Invalid email or password.");
    assert.equal(rActiveWrong.detail, rUnknown.detail);
    assert.equal(rDisabledWrong.detail, rUnknown.detail);
    assert.equal(rLockedWrong.detail, rUnknown.detail);

    // Dummy Argon2id verification must run for unknown emails (not a ~1ms fast-exit)
    assert.ok(
      rUnknown.elapsedMs >= 25,
      `Expected dummy Argon2id verification >= 25ms for unknown email, got ${rUnknown.elapsedMs.toFixed(2)}ms`
    );

    // Account lockout still blocks valid password with 423
    const rLockedValid = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: "POST",
      headers: internalHeaders,
      body: JSON.stringify({ email: "locked-enum@school.edu", password: "ValidPassword123!" }),
    });
    assert.equal(rLockedValid.status, 423);
  } finally {
    await ctx.close();
  }
});
