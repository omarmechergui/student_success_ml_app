import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import express from "express";

const makeOid = () => crypto.randomBytes(12).toString("hex");

import { createAuthApp } from "../../auth/src/app.js";
import { loadAuthConfig } from "../../auth/src/config.js";
import { AuthDatabaseManager } from "../../auth/src/db.js";
import { seedAdminUser } from "../../auth/scripts/seed-admin.js";
import { createHistoryApp } from "../../history/src/app.js";
import { loadHistoryConfig } from "../../history/src/config.js";
import { HistoryDatabaseManager } from "../../history/src/db.js";
import { createGatewayApp } from "../src/app.js";
import { loadGatewayConfig } from "../src/config.js";

function matchesFilter(doc, filter = {}) {
  for (const [key, val] of Object.entries(filter)) {
    if (key === "$or") {
      if (!val.some((s) => matchesFilter(doc, s))) return false;
      continue;
    }
    if (key === "$and") {
      if (!val.every((s) => matchesFilter(doc, s))) return false;
      continue;
    }
    const actual = key.includes(".")
      ? key.split(".").reduce((c, p) => (c && typeof c === "object" ? c[p] : undefined), doc)
      : doc[key];
    if (val && typeof val === "object" && !(val instanceof Date)) {
      if ("$regex" in val && (typeof actual !== "string" || !new RegExp(val.$regex, val.$options || "").test(actual))) {
        return false;
      }
      if ("$gt" in val) {
        const aTime = actual instanceof Date ? actual.getTime() : actual;
        const bTime = val.$gt instanceof Date ? val.$gt.getTime() : val.$gt;
        if (actual === null || actual === undefined || !(aTime > bTime)) return false;
      }
      if ("$gte" in val && !(actual >= val.$gte)) return false;
      if ("$lte" in val && !(actual <= val.$lte)) return false;
      if ("$ne" in val && actual === val.$ne) return false;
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
      if (this.docs.some((d) => fields.every((f) => d[f] !== undefined && d[f] === doc[f]))) {
        const err = new Error("Duplicate key");
        err.code = 11000;
        throw err;
      }
    }
    const copy = structuredClone({ _id: makeOid(), ...doc });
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
      for (const [k, v] of Object.entries(update.$inc)) doc[k] = Number(doc[k] || 0) + v;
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
    return { modifiedCount: count };
  }
  async deleteOne(filter) {
    const idx = this.docs.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return { deletedCount: 0 };
    this.docs.splice(idx, 1);
    return { deletedCount: 1 };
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

async function listen(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  return { server, url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

function createStubMlApp(internalSecret) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    if (!["/api/health", "/health", "/ready"].includes(req.path) && req.get("x-internal-service-token") !== internalSecret) {
      return res.status(403).json({ detail: "Forbidden" });
    }
    return next();
  });
  app.get("/api/health", (_req, res) =>
    res.json({
      status: "ok",
      dataset: "student_data_original.csv",
      rows: 395,
      columns: 33,
      available_models: ["Random Forest"],
    })
  );
  app.get("/ready", (_req, res) => res.json({ status: "ready", dataset: "student_data_original.csv" }));
  app.get("/api/dashboard", (_req, res) =>
    res.json({
      kpis: { total_students: 395, successful_students: 265, at_risk_students: 130, success_rate: 67.1 },
      model_comparison_overview: [{ model: "Random Forest", accuracy: 0.595 }],
      prediction_history: null,
    })
  );
  app.get("/api/dataset/overview", (_req, res) => res.json({ rows: 395, columns: 33 }));
  app.get("/api/models/comparison", (_req, res) => res.json({ models: [{ model: "Random Forest" }] }));
  app.get("/api/models/:modelName/evaluation", (req, res) => res.json({ model: req.params.modelName }));
  app.get("/api/feature-importance/:modelName", (req, res) => res.json({ model: req.params.modelName }));
  app.get("/api/concepts", (_req, res) => res.json({ concepts: [] }));
  app.post("/api/predict", (req, res) => {
    const mode = req.body?.mode || "early";
    const g1 = Number(req.body?.features?.G1 ?? 10);
    if (mode === "midterm" && (Number.isNaN(g1) || g1 < 0 || g1 > 20)) {
      return res.status(422).json({ detail: "G1 must be between 0 and 20." });
    }
    const isPass = mode === "midterm" ? g1 >= 10 : false;
    return res.json({
      mode,
      prediction_type: mode === "midterm" ? "Mid-Term Prediction" : "Early Prediction",
      model_used: mode === "midterm" ? "Mid-Term LogReg_L2_C0.3_Bal" : "Random Forest (Early Production, 395 rows)",
      model_version: mode === "midterm" ? "phase8-midterm-LogReg_L2_C0.3_Bal" : "early-rf-200-d8-395",
      artifact_id: mode === "midterm" ? "models/midterm_pipeline.joblib" : "early_production_rf_395",
      predicted_class: isPass ? 1 : 0,
      predicted_label: isPass ? "Likely to Pass" : "At Risk of Failing",
      prob_success: isPass ? 0.99 : 0.6737,
      prob_failure: isPass ? 0.01 : 0.3263,
      threshold_used: mode === "midterm" ? 0.5 : 0.3,
      reasons: ["Consistent ML factor"],
      disclaimer: "Estimate only.",
      persisted: false,
      persistence_status: "delegated_to_gateway",
    });
  });
  return app;
}

test("API Gateway orchestration, spoofed-header stripping, Guest/User/Admin RBAC, and History outage resilience", async () => {
  const sharedSecret = "gw-shared-secret-test";
  const jwtSecret = "gw-jwt-secret-long-enough-for-tests-123";
  const memDb = createMemoryDb();

  const authCfg = loadAuthConfig({
    loadEnv: false,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    enableRateLimit: false,
  });
  const authDb = new AuthDatabaseManager(authCfg, { memoryDb: memDb });
  await authDb.ensureIndexes();
  await seedAdminUser(authDb, {
    email: "admin@school.edu",
    password: "AdminStrongPassword99!",
    displayName: "Admin",
  });
  const authSrv = await listen(createAuthApp(authCfg, authDb));

  const histCfg = loadHistoryConfig({ loadEnv: false, internalServiceSecret: sharedSecret });
  const histDb = new HistoryDatabaseManager(histCfg, { memoryDb: memDb });
  await histDb.ensureIndexes();
  let histSrv = await listen(createHistoryApp(histCfg, histDb));

  const mlSrv = await listen(createStubMlApp(sharedSecret));

  const gwCfg = loadGatewayConfig({
    loadEnv: false,
    authServiceUrl: authSrv.url,
    mlServiceUrl: mlSrv.url,
    historyServiceUrl: histSrv.url,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    enableRateLimit: false,
  });
  const gwSrv = await listen(createGatewayApp(gwCfg));

  try {
    // 1. Spoofed internal headers from external client MUST be stripped (Guest still blocked from admin/history)
    const rSpoofAdmin = await fetch(`${gwSrv.url}/api/admin/users`, {
      headers: {
        "x-actor-role": "admin",
        "x-actor-id": "usr_fake",
        "x-internal-service-token": sharedSecret,
      },
    });
    assert.equal(rSpoofAdmin.status, 401);

    // 2. Guest dashboard hides user prediction history & ML technical comparison; Guest blocked from advanced ML routes
    const rGuestHealth = await fetch(`${gwSrv.url}/api/health`);
    assert.equal(rGuestHealth.status, 200);
    assert.equal((await rGuestHealth.json()).services, undefined);

    const rGuestDash = await fetch(`${gwSrv.url}/api/dashboard`);
    assert.equal(rGuestDash.status, 200);
    const guestDash = await rGuestDash.json();
    assert.equal(guestDash.kpis.total_students, 395);
    assert.equal(guestDash.model_comparison_overview, undefined);
    assert.equal(guestDash.prediction_history.status, "guest");

    for (const restrictedPath of [
      "/api/predictions/history",
      "/api/dataset/overview",
      "/api/models/comparison",
      "/api/models/Random%20Forest/evaluation",
      "/api/feature-importance/Random%20Forest",
      "/api/concepts",
      "/api/admin/system-health",
    ]) {
      assert.equal((await fetch(`${gwSrv.url}${restrictedPath}`)).status, 401, `Guest should get 401 on ${restrictedPath}`);
    }

    const rGuestPred = await fetch(`${gwSrv.url}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "early", features: { age: 17, failures: 0 } }),
    });
    assert.equal(rGuestPred.status, 200);
    const guestPred = await rGuestPred.json();
    assert.equal(guestPred.predicted_class, 0);
    assert.equal(guestPred.persisted, false);
    assert.equal(guestPred.persistence_status, "guest_not_persisted");

    assert.equal((await fetch(`${gwSrv.url}/api/predictions/history`)).status, 401);

    // 3. Register User A -> authenticated prediction persists & shows in User A history
    const rRegA = await fetch(`${gwSrv.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "usera@school.edu",
        display_name: "User A",
        password: "Password123!",
      }),
    });
    assert.equal(rRegA.status, 201);
    const tokA = (await rRegA.json()).access_token;

    // User A cannot call Admin or advanced ML endpoints (403)
    for (const adminOnlyPath of [
      "/api/admin/users",
      "/api/admin/system-health",
      "/api/database/status",
      "/api/dataset/overview",
      "/api/models/comparison",
      "/api/models/Random%20Forest/evaluation",
      "/api/feature-importance/Random%20Forest",
      "/api/concepts",
    ]) {
      assert.equal(
        (await fetch(`${gwSrv.url}${adminOnlyPath}`, { headers: { authorization: `Bearer ${tokA}` } })).status,
        403,
        `Normal user should get 403 on ${adminOnlyPath}`
      );
    }

    const rUserPred = await fetch(`${gwSrv.url}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ mode: "midterm", features: { G1: 18, age: 17 } }),
    });
    assert.equal(rUserPred.status, 200);
    const userPred = await rUserPred.json();
    assert.equal(userPred.predicted_class, 1);
    assert.equal(userPred.persisted, true);
    assert.ok(userPred.prediction_id.startsWith("pred_"));

    const rDashA = await fetch(`${gwSrv.url}/api/dashboard`, { headers: { authorization: `Bearer ${tokA}` } });
    const dashA = await rDashA.json();
    assert.equal(dashA.prediction_history.summary.total_predictions, 1);
    assert.equal(dashA.model_comparison_overview, undefined);

    // 4. Register User B -> IDOR attempt against User A's prediction returns 404
    const rRegB = await fetch(`${gwSrv.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "userb@school.edu",
        display_name: "User B",
        password: "Password123!",
      }),
    });
    const tokB = (await rRegB.json()).access_token;
    assert.equal(
      (await fetch(`${gwSrv.url}/api/predictions/history/${userPred.prediction_id}`, { headers: { authorization: `Bearer ${tokB}` } })).status,
      404
    );

    // 5. Admin logs in -> accesses /api/admin/users, /api/database/status, and User A's record
    const rAdminLogin = await fetch(`${gwSrv.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@school.edu", password: "AdminStrongPassword99!" }),
    });
    const tokAdmin = (await rAdminLogin.json()).access_token;
    assert.equal(
      (await fetch(`${gwSrv.url}/api/admin/users`, { headers: { authorization: `Bearer ${tokAdmin}` } })).status,
      200
    );
    assert.equal(
      (await fetch(`${gwSrv.url}/api/admin/system-health`, { headers: { authorization: `Bearer ${tokAdmin}` } })).status,
      200
    );
    assert.equal(
      (await fetch(`${gwSrv.url}/api/dataset/overview`, { headers: { authorization: `Bearer ${tokAdmin}` } })).status,
      200
    );
    assert.equal(
      (await fetch(`${gwSrv.url}/api/models/comparison`, { headers: { authorization: `Bearer ${tokAdmin}` } })).status,
      200
    );
    const adminDash = await (
      await fetch(`${gwSrv.url}/api/dashboard`, { headers: { authorization: `Bearer ${tokAdmin}` } })
    ).json();
    assert.ok(Array.isArray(adminDash.model_comparison_overview));
    assert.equal(
      (await fetch(`${gwSrv.url}/api/predictions/history/${userPred.prediction_id}`, { headers: { authorization: `Bearer ${tokAdmin}` } })).status,
      200
    );

    // 6. History Service outage resilience: stop History Service -> /api/predict STILL returns exact ML output (200) with persisted: false
    await histSrv.close();
    histSrv = null;

    const rOutagePred = await fetch(`${gwSrv.url}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ mode: "midterm", features: { G1: 18, age: 17 } }),
    });
    assert.equal(rOutagePred.status, 200);
    const outageOut = await rOutagePred.json();
    assert.equal(outageOut.predicted_class, 1);
    assert.equal(outageOut.prob_success, 0.99);
    assert.equal(outageOut.persisted, false);
    assert.equal(outageOut.persistence_status, "unavailable");

    // 7. Security regressions: immediate JWT revocation on password change, disable & admin demotion; JSON error & strict predict validation
    // Re-fetch User A record after restoring live checks on User B, disabled status, demotion, password change
    await fetch(`${gwSrv.url}/api/auth/change-password`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173", authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ current_password: "Password123!", new_password: "NewPassword123!" }),
    });
    assert.equal(
      (await fetch(`${gwSrv.url}/api/predictions/history`, { headers: { authorization: `Bearer ${tokA}` } })).status,
      401
    );

    // Promote User B -> mint admin token -> demote User B -> demoted admin JWT blocked immediately at Gateway
    const usersList = await (await fetch(`${gwSrv.url}/api/admin/users`, { headers: { authorization: `Bearer ${tokAdmin}` } })).json();
    const userB = usersList.items.find((u) => u.email === "userb@school.edu");
    await fetch(`${gwSrv.url}/api/admin/users/${userB.user_id}/role`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${tokAdmin}` },
      body: JSON.stringify({ role: "admin" }),
    });
    const bAdminLogin = await (
      await fetch(`${gwSrv.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ email: "userb@school.edu", password: "Password123!" }),
      })
    ).json();
    await fetch(`${gwSrv.url}/api/admin/users/${userB.user_id}/role`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${tokAdmin}` },
      body: JSON.stringify({ role: "user" }),
    });
    assert.equal(
      (await fetch(`${gwSrv.url}/api/models/comparison`, { headers: { authorization: `Bearer ${bAdminLogin.access_token}` } })).status,
      401
    );

    // Disabled user JWT immediately rejected
    const bFreshLogin = await (
      await fetch(`${gwSrv.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ email: "userb@school.edu", password: "Password123!" }),
      })
    ).json();
    await fetch(`${gwSrv.url}/api/admin/users/${userB.user_id}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${tokAdmin}` },
      body: JSON.stringify({ status: "disabled" }),
    });
    const rDisabledCall = await fetch(`${gwSrv.url}/api/predictions/stats`, {
      headers: { authorization: `Bearer ${bFreshLogin.access_token}` },
    });
    assert.equal(rDisabledCall.status, 403);

    // Unknown feature key / bloated value rejected cleanly at Gateway (422)
    const rJunkPred = await fetch(`${gwSrv.url}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "early", features: { studytime: 2, injectedJunk: "A".repeat(400) } }),
    });
    assert.equal(rJunkPred.status, 422);

    // Malformed JSON returns JSON 400 (no HTML stack trace) + security headers present
    const rBadGw = await fetch(`${gwSrv.url}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad-json",
    });
    assert.equal(rBadGw.status, 400);
    assert.equal(rBadGw.headers.get("x-frame-options"), "DENY");
    assert.equal((await rBadGw.json()).detail, "Malformed JSON request body.");
  } finally {
    await gwSrv.close();
    await mlSrv.close();
    if (histSrv) await histSrv.close();
    await authSrv.close();
  }
});

test("Refresh and logout flows work via Gateway with expired Bearer token while enforcing CSRF and protected-route JWT checks", async () => {
  const sharedSecret = "gw-refresh-secret-test";
  const jwtSecret = "gw-refresh-jwt-secret-long-enough-123";
  const memDb = createMemoryDb();
  const jwt = (await import("jsonwebtoken")).default;

  const authCfg = loadAuthConfig({
    loadEnv: false,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    enableRateLimit: false,
  });
  const authDb = new AuthDatabaseManager(authCfg, { memoryDb: memDb });
  await authDb.ensureIndexes();
  const authSrv = await listen(createAuthApp(authCfg, authDb));

  const histCfg = loadHistoryConfig({ loadEnv: false, internalServiceSecret: sharedSecret });
  const histDb = new HistoryDatabaseManager(histCfg, { memoryDb: memDb });
  await histDb.ensureIndexes();
  const histSrv = await listen(createHistoryApp(histCfg, histDb));

  const mlSrv = await listen(createStubMlApp(sharedSecret));
  const gwCfg = loadGatewayConfig({
    loadEnv: false,
    authServiceUrl: authSrv.url,
    mlServiceUrl: mlSrv.url,
    historyServiceUrl: histSrv.url,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    enableRateLimit: false,
  });
  const gwSrv = await listen(createGatewayApp(gwCfg));

  const extractRefreshCookie = (res) => {
    const rawList = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")].filter(Boolean);
    const match = rawList.find((c) => c.startsWith("ss_refresh_token="));
    if (!match) return { value: null, raw: null };
    return { value: match.split(";")[0].slice("ss_refresh_token=".length), raw: match };
  };

  try {
    // Register user via Gateway
    const rReg = await fetch(`${gwSrv.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
      },
      body: JSON.stringify({
        email: "refreshuser@school.edu",
        display_name: "Refresh User",
        password: "Password123!",
      }),
    });
    assert.equal(rReg.status, 201);
    const regData = await rReg.json();
    const cookie1 = extractRefreshCookie(rReg);
    assert.ok(cookie1.value);
    assert.ok(cookie1.raw.includes("HttpOnly"));

    // Craft an expired access token for the same user
    const expiredJwt = jwt.sign(
      { role: "user", ver: 1, jti: "tok_expired" },
      jwtSecret,
      {
        algorithm: "HS256",
        subject: regData.user.user_id,
        issuer: gwCfg.jwtIssuer,
        audience: gwCfg.jwtAudience,
        expiresIn: -60,
      }
    );

    // 1. Protected routes reject expired JWT with 401
    for (const protectedPath of ["/api/auth/me", "/api/predictions/history", "/api/predictions/stats"]) {
      const rProtected = await fetch(`${gwSrv.url}${protectedPath}`, {
        headers: { authorization: `Bearer ${expiredJwt}` },
      });
      assert.equal(rProtected.status, 401, `Expected 401 on ${protectedPath} with expired JWT`);
    }

    // 2. Refresh succeeds with valid cookie EVEN IF an expired Bearer token is sent on /api/auth/refresh
    const rRefresh1 = await fetch(`${gwSrv.url}/api/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "XMLHttpRequest",
        origin: "http://localhost:5173",
        authorization: `Bearer ${expiredJwt}`,
        cookie: `ss_refresh_token=${cookie1.value}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(rRefresh1.status, 200);
    const refData1 = await rRefresh1.json();
    assert.ok(refData1.access_token && refData1.access_token !== expiredJwt);
    const cookie2 = extractRefreshCookie(rRefresh1);
    assert.ok(cookie2.value && cookie2.value !== cookie1.value);
    assert.ok(cookie2.raw.includes("HttpOnly"));

    // 3. New access token works on protected endpoint; old expired token stays rejected
    assert.equal(
      (await fetch(`${gwSrv.url}/api/auth/me`, { headers: { authorization: `Bearer ${refData1.access_token}` } })).status,
      200
    );
    assert.equal(
      (await fetch(`${gwSrv.url}/api/auth/me`, { headers: { authorization: `Bearer ${expiredJwt}` } })).status,
      401
    );

    // 4. Old refresh token was revoked -> replay returns 401 and revokes family
    const rReplay = await fetch(`${gwSrv.url}/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        cookie: `ss_refresh_token=${cookie1.value}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(rReplay.status, 401);

    // 5. Missing or invalid refresh cookie rejected
    const rMissingCookie = await fetch(`${gwSrv.url}/api/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({}),
    });
    assert.equal(rMissingCookie.status, 401);

    const rInvalidCookie = await fetch(`${gwSrv.url}/api/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        cookie: "ss_refresh_token=totally-invalid-token",
      },
      body: JSON.stringify({}),
    });
    assert.equal(rInvalidCookie.status, 401);

    // 6. Cross-site & form-encoded requests rejected even on refresh/logout
    const rCrossSite = await fetch(`${gwSrv.url}/api/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "cross-site",
        origin: "https://evil.example",
        cookie: `ss_refresh_token=${cookie2.value}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(rCrossSite.status, 403);

    const rForm = await fetch(`${gwSrv.url}/api/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "http://localhost:5173",
        cookie: `ss_refresh_token=${cookie2.value}`,
      },
      body: "a=1",
    });
    assert.equal(rForm.status, 415);

    // 7. Re-login and test /auth/refresh (without /api prefix) and logout with expired Bearer token + without token
    const rLogin = await fetch(`${gwSrv.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({ email: "refreshuser@school.edu", password: "Password123!" }),
    });
    assert.equal(rLogin.status, 200);
    const cookie3 = extractRefreshCookie(rLogin);

    const rRefreshAlias = await fetch(`${gwSrv.url}/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        authorization: `Bearer ${expiredJwt}`,
        cookie: `ss_refresh_token=${cookie3.value}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(rRefreshAlias.status, 200);
    const cookie4 = extractRefreshCookie(rRefreshAlias);

    const rLogoutWithExpiredJwt = await fetch(`${gwSrv.url}/api/auth/logout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        authorization: `Bearer ${expiredJwt}`,
        cookie: `ss_refresh_token=${cookie4.value}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(rLogoutWithExpiredJwt.status, 200);
    assert.equal((await rLogoutWithExpiredJwt.json()).logged_out, true);

    const rLogoutAliasNoToken = await fetch(`${gwSrv.url}/auth/logout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
      },
      body: JSON.stringify({}),
    });
    assert.equal(rLogoutAliasNoToken.status, 200);

    // After logout, cookie4 is revoked
    const rAfterLogout = await fetch(`${gwSrv.url}/api/auth/refresh`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        cookie: `ss_refresh_token=${cookie4.value}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(rAfterLogout.status, 401);
  } finally {
    await gwSrv.close();
    await mlSrv.close();
    await histSrv.close();
    await authSrv.close();
  }
});

test("CORS restriction to configured origins and active rate limiting", async () => {
  const sharedSecret = "gw-cors-rl-secret-test";
  const jwtSecret = "gw-cors-rl-jwt-secret-long-enough-123";
  const memDb = createMemoryDb();

  const authCfg = loadAuthConfig({
    loadEnv: false,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    enableRateLimit: false,
  });
  const authDb = new AuthDatabaseManager(authCfg, { memoryDb: memDb });
  await authDb.ensureIndexes();
  const authSrv = await listen(createAuthApp(authCfg, authDb));

  const histCfg = loadHistoryConfig({ loadEnv: false, internalServiceSecret: sharedSecret });
  const histDb = new HistoryDatabaseManager(histCfg, { memoryDb: memDb });
  await histDb.ensureIndexes();
  const histSrv = await listen(createHistoryApp(histCfg, histDb));

  const mlSrv = await listen(createStubMlApp(sharedSecret));
  const gwCfg = loadGatewayConfig({
    loadEnv: false,
    authServiceUrl: authSrv.url,
    mlServiceUrl: mlSrv.url,
    historyServiceUrl: histSrv.url,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    corsOrigins: "http://localhost:5173",
    enableRateLimit: true,
  });
  const gwSrv = await listen(createGatewayApp(gwCfg));

  try {
    // Allowed CORS origin receives Access-Control-Allow-Origin
    const rAllowedCors = await fetch(`${gwSrv.url}/api/health`, {
      headers: { origin: "http://localhost:5173" },
    });
    assert.equal(rAllowedCors.status, 200);
    assert.equal(rAllowedCors.headers.get("access-control-allow-origin"), "http://localhost:5173");

    // Unconfigured origin does NOT receive Access-Control-Allow-Origin
    const rBlockedCors = await fetch(`${gwSrv.url}/api/health`, {
      headers: { origin: "https://evil.example" },
    });
    assert.equal(rBlockedCors.status, 200);
    assert.equal(rBlockedCors.headers.get("access-control-allow-origin"), null);

    // Auth rate limiter returns 429 after 40 requests in window
    let saw429 = false;
    for (let i = 0; i < 42; i += 1) {
      const r = await fetch(`${gwSrv.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ email: "nobody@school.edu", password: "WrongPassword123!" }),
      });
      if (r.status === 429) {
        saw429 = true;
        break;
      }
    }
    assert.equal(saw429, true, "Gateway auth rate limiter must trigger HTTP 429");
  } finally {
    await gwSrv.close();
    await mlSrv.close();
    await histSrv.close();
    await authSrv.close();
  }
});

test("Gateway production config fails closed on placeholders/wildcards and /api/health degrades when any downstream service is down", async () => {
  assert.throws(() => loadGatewayConfig({ loadEnv: false, nodeEnv: "production" }), /JWT_ACCESS_SECRET/);
  assert.throws(
    () =>
      loadGatewayConfig({
        loadEnv: false,
        nodeEnv: "production",
        jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
        internalServiceSecret: "change-me-dev-only-internal-secret",
      }),
    /INTERNAL_SERVICE_SECRET/
  );
  assert.throws(
    () =>
      loadGatewayConfig({
        loadEnv: false,
        nodeEnv: "production",
        jwtAccessSecret: "StrongEnoughProdSecretWith32PlusCharacters!",
        internalServiceSecret: "StrongInternalSecret123!",
        corsOrigins: "*",
      }),
    /CORS_ORIGINS/
  );

  const sharedSecret = "gw-health-secret-test";
  const jwtSecret = "gw-health-jwt-secret-long-enough-123";
  const memDb = createMemoryDb();

  const authCfg = loadAuthConfig({ loadEnv: false, internalServiceSecret: sharedSecret, jwtAccessSecret: jwtSecret, enableRateLimit: false });
  const authDb = new AuthDatabaseManager(authCfg, { memoryDb: memDb });
  await authDb.ensureIndexes();
  const authSrv = await listen(createAuthApp(authCfg, authDb));

  const histCfg = loadHistoryConfig({ loadEnv: false, internalServiceSecret: sharedSecret });
  const histDb = new HistoryDatabaseManager(histCfg, { memoryDb: memDb });
  await histDb.ensureIndexes();
  let histSrv = await listen(createHistoryApp(histCfg, histDb));

  const mlSrv = await listen(createStubMlApp(sharedSecret));
  const gwCfg = loadGatewayConfig({
    loadEnv: false,
    authServiceUrl: authSrv.url,
    mlServiceUrl: mlSrv.url,
    historyServiceUrl: histSrv.url,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    enableRateLimit: false,
  });
  const gwSrv = await listen(createGatewayApp(gwCfg));

  try {
    // All services up -> /api/health and /api/ready return 200
    assert.equal((await fetch(`${gwSrv.url}/api/health`)).status, 200);
    assert.equal((await fetch(`${gwSrv.url}/api/ready`)).status, 200);

    // Stop History Service -> Gateway /api/health and /api/ready MUST report degraded/503 (never false healthy)
    await histSrv.close();
    histSrv = null;
    const rDegraded = await fetch(`${gwSrv.url}/api/health`);
    assert.equal(rDegraded.status, 503);
    assert.equal((await rDegraded.json()).status, "degraded");
    assert.equal((await fetch(`${gwSrv.url}/api/ready`)).status, 503);
  } finally {
    await gwSrv.close();
    await mlSrv.close();
    if (histSrv) await histSrv.close();
    await authSrv.close();
  }
});

test("Client IP forwarding isolates Auth rate limits per client, prevents X-Forwarded-For spoofing, and sets no-store on /api/dashboard", async () => {
  const sharedSecret = "gw-ip-isolation-secret";
  const jwtSecret = "gw-ip-isolation-jwt-secret-min-32-chars";
  const memDb = createMemoryDb();

  const authCfg = loadAuthConfig({
    loadEnv: false,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    trustProxy: 1,
    enableRateLimit: true,
  });
  const authDb = new AuthDatabaseManager(authCfg, { memoryDb: memDb });
  await authDb.ensureIndexes();
  const authSrv = await listen(createAuthApp(authCfg, authDb));

  const histCfg = loadHistoryConfig({ loadEnv: false, internalServiceSecret: sharedSecret });
  const histDb = new HistoryDatabaseManager(histCfg, { memoryDb: memDb });
  await histDb.ensureIndexes();
  const histSrv = await listen(createHistoryApp(histCfg, histDb));

  const mlSrv = await listen(createStubMlApp(sharedSecret));
  const gwCfg = loadGatewayConfig({
    loadEnv: false,
    authServiceUrl: authSrv.url,
    mlServiceUrl: mlSrv.url,
    historyServiceUrl: histSrv.url,
    internalServiceSecret: sharedSecret,
    jwtAccessSecret: jwtSecret,
    trustProxy: 1,
    enableRateLimit: true,
  });
  const gwSrv = await listen(createGatewayApp(gwCfg));

  try {
    // 1. /api/dashboard and analytics routes carry Cache-Control: no-store, private
    const rDash = await fetch(`${gwSrv.url}/api/dashboard`);
    assert.equal(rDash.status, 200);
    assert.equal(rDash.headers.get("cache-control"), "no-store, private");
    assert.equal(rDash.headers.get("pragma"), "no-cache");

    const rDataset = await fetch(`${gwSrv.url}/api/dataset/overview`);
    assert.equal(rDataset.status, 401);
    assert.equal(rDataset.headers.get("cache-control"), "no-store, private");

    // 2. Client A exhausts Auth Service's 25-request limit -> Client A gets 429 on 26th
    for (let i = 0; i < 25; i += 1) {
      const r = await fetch(`${gwSrv.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.10" },
        body: JSON.stringify({ email: "nobody@school.edu", password: "WrongPassword123!" }),
      });
      assert.equal(r.status, 401);
    }
    const rClientA26 = await fetch(`${gwSrv.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.10" },
      body: JSON.stringify({ email: "nobody@school.edu", password: "WrongPassword123!" }),
    });
    assert.equal(rClientA26.status, 429);

    // 3. Client B (different verified IP) is NOT locked out
    const rClientB = await fetch(`${gwSrv.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.11" },
      body: JSON.stringify({ email: "nobody@school.edu", password: "WrongPassword123!" }),
    });
    assert.equal(rClientB.status, 401);

    // 4. Spoofing leftmost X-Forwarded-For cannot bypass Client A's rate limit (rightmost hop 198.51.100.10 is used)
    const rSpoofed = await fetch(`${gwSrv.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.77, 198.51.100.10" },
      body: JSON.stringify({ email: "nobody@school.edu", password: "WrongPassword123!" }),
    });
    assert.equal(rSpoofed.status, 429);
  } finally {
    await gwSrv.close();
    await mlSrv.close();
    await histSrv.close();
    await authSrv.close();
  }
});
