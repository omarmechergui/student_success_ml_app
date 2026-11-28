import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";

import { createHistoryApp } from "../src/app.js";
import { loadHistoryConfig } from "../src/config.js";
import { backfillLegacyPredictions, HistoryDatabaseManager } from "../src/db.js";

function getNested(doc, key) {
  return key.split(".").reduce((cur, p) => (cur && typeof cur === "object" ? cur[p] : undefined), doc);
}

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
    const actual = key.includes(".") ? getNested(doc, key) : doc[key];
    if (val && typeof val === "object" && !(val instanceof Date) && !(val instanceof ObjectId)) {
      if ("$exists" in val) {
        if (val.$exists ? actual === undefined : actual !== undefined) return false;
      }
      if ("$regex" in val) {
        const rx = new RegExp(val.$regex, val.$options || "");
        if (typeof actual !== "string" || !rx.test(actual)) return false;
      }
      if ("$gte" in val && (!(actual >= val.$gte))) return false;
      if ("$lte" in val && (!(actual <= val.$lte))) return false;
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
    const copy = structuredClone({ _id: new ObjectId(), ...doc });
    this.docs.push(copy);
    return { insertedId: copy._id };
  }
  async findOne(filter) {
    const found = this.docs.find((d) => matchesFilter(d, filter));
    return found ? structuredClone(found) : null;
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

async function startTestHistoryServer({ connected = true } = {}) {
  const config = loadHistoryConfig({
    loadEnv: false,
    internalServiceSecret: "hist-secret",
    mongoUri: connected ? "" : "",
  });
  const dbManager = new HistoryDatabaseManager(config, {
    memoryDb: connected ? createMemoryDb() : null,
  });
  if (connected) await dbManager.ensureIndexes();
  const app = createHistoryApp(config, dbManager);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    dbManager,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const samplePayload = (mode = "early", reason = "course") => ({
  mode,
  model_name: mode === "midterm" ? "Mid-Term LogReg_L2_C0.3_Bal" : "Random Forest (Early Production, 395 rows)",
  model_version: "v1",
  predicted_class: mode === "midterm" ? 1 : 0,
  prob_success: mode === "midterm" ? 0.95 : 0.67,
  prob_failure: mode === "midterm" ? 0.05 : 0.33,
  threshold_used: mode === "midterm" ? 0.5 : 0.3,
  reasons: ["Sample factor"],
  features: { age: 17, failures: 0, absences: 2, reason, school: "GP" },
});

test("History ownership, IDOR protection, legacy_unassigned, filters, and admin visibility", async () => {
  const ctx = await startTestHistoryServer();
  const hGuest = { "content-type": "application/json", "x-internal-service-token": "hist-secret", "x-actor-role": "guest" };
  const hUserA = {
    "content-type": "application/json",
    "x-internal-service-token": "hist-secret",
    "x-actor-role": "user",
    "x-actor-id": "usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  };
  const hUserB = {
    "content-type": "application/json",
    "x-internal-service-token": "hist-secret",
    "x-actor-role": "user",
    "x-actor-id": "usr_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  };
  const hAdmin = {
    "content-type": "application/json",
    "x-internal-service-token": "hist-secret",
    "x-actor-role": "admin",
    "x-actor-id": "usr_cccccccccccccccccccccccccccccccc",
  };

  try {
    // Seed a pre-auth legacy record (lacking user_id) & run backfill
    const legacyId = "pred_11111111111111111111111111111111";
    await ctx.dbManager.collection().insertOne({
      prediction_id: legacyId,
      mode: "early",
      model_name: "Random Forest (Early Production, 395 rows)",
      predicted_class: 0,
      predicted_label: "At Risk of Failing",
      prob_success: 0.65,
      prob_failure: 0.35,
      threshold_used: 0.3,
      features: { age: 18, school: "MS" },
      created_at: new Date("2026-01-01T00:00:00Z"),
    });
    const backfillRes = await backfillLegacyPredictions(ctx.dbManager);
    assert.equal(backfillRes.modifiedCount, 1);

    // Without internal secret -> 403
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history`)).status, 403);

    // Guest cannot persist (401) or read history (401)
    assert.equal(
      (await fetch(`${ctx.baseUrl}/internal/predictions`, { method: "POST", headers: hGuest, body: JSON.stringify(samplePayload()) })).status,
      401
    );
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history`, { headers: hGuest })).status, 401);

    // User A creates 2 predictions (early & midterm); User B creates 1
    const pA1 = await (await fetch(`${ctx.baseUrl}/internal/predictions`, { method: "POST", headers: hUserA, body: JSON.stringify(samplePayload("early", "reputation")) })).json();
    const pA2 = await (await fetch(`${ctx.baseUrl}/internal/predictions`, { method: "POST", headers: hUserA, body: JSON.stringify(samplePayload("midterm", "home")) })).json();
    const pB1 = await (await fetch(`${ctx.baseUrl}/internal/predictions`, { method: "POST", headers: hUserB, body: JSON.stringify(samplePayload("early", "course")) })).json();
    assert.equal(pA1.persisted, true);

    // Duplicate prediction_id returns 409
    const rDup = await fetch(`${ctx.baseUrl}/internal/predictions`, {
      method: "POST",
      headers: hUserA,
      body: JSON.stringify({ ...samplePayload(), prediction_id: pA1.prediction_id }),
    });
    assert.equal(rDup.status, 409);

    // User A sees ONLY User A's 2 records (not B's, not legacy) even if trying ?user_id=usr_bbb...
    const listA = await (
      await fetch(`${ctx.baseUrl}/api/predictions/history?user_id=usr_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, { headers: hUserA })
    ).json();
    assert.equal(listA.total, 2);

    // Filter + search + pagination on User A
    const filteredA = await (
      await fetch(`${ctx.baseUrl}/api/predictions/history?mode=midterm&search=home&limit=1&offset=0`, { headers: hUserA })
    ).json();
    assert.equal(filteredA.total, 1);
    assert.equal(filteredA.items[0].prediction_id, pA2.prediction_id);

    // IDOR prevention: User B cannot view or delete User A's record or legacy record -> 404
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history/${pA1.prediction_id}`, { headers: hUserB })).status, 404);
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history/${legacyId}`, { headers: hUserB })).status, 404);
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history/${pA1.prediction_id}`, { method: "DELETE", headers: hUserB })).status, 404);

    // NoSQL injection & invalid IDs blocked cleanly
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history/bad$id`, { headers: hUserA })).status, 400);
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history?sort_by=$where`, { headers: hUserA })).status, 400);
    assert.equal(
      (await fetch(`${ctx.baseUrl}/internal/predictions`, { method: "POST", headers: hUserA, body: JSON.stringify({ ...samplePayload(), features: { "$ne": 1 } }) })).status,
      422
    );

    // User A stats only reflect A's 2 records; Admin stats reflect all 4 records (2 A + 1 B + 1 legacy)
    const statsA = await (await fetch(`${ctx.baseUrl}/api/predictions/stats`, { headers: hUserA })).json();
    assert.equal(statsA.summary.total_predictions, 2);
    const statsAdmin = await (await fetch(`${ctx.baseUrl}/api/predictions/stats`, { headers: hAdmin })).json();
    assert.equal(statsAdmin.summary.total_predictions, 4);

    // Admin can filter legacy records & inspect/delete any user's record; normal user blocked from /api/database/status
    assert.equal((await fetch(`${ctx.baseUrl}/api/database/status`, { headers: hUserA })).status, 403);
    assert.equal((await fetch(`${ctx.baseUrl}/api/database/status`, { headers: hAdmin })).status, 200);
    const legList = await (await fetch(`${ctx.baseUrl}/api/predictions/history?owner_type=legacy_unassigned`, { headers: hAdmin })).json();
    assert.equal(legList.total, 1);

    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history/${pB1.prediction_id}`, { method: "DELETE", headers: hAdmin })).status, 200);
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history/${pA1.prediction_id}`, { method: "DELETE", headers: hUserA })).status, 200);
  } finally {
    await ctx.close();
  }
});

test("History Service handles offline database gracefully (503)", async () => {
  const ctx = await startTestHistoryServer({ connected: false });
  const hUser = {
    "content-type": "application/json",
    "x-internal-service-token": "hist-secret",
    "x-actor-role": "user",
    "x-actor-id": "usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  };
  try {
    assert.equal((await fetch(`${ctx.baseUrl}/api/predictions/history`, { headers: hUser })).status, 503);
    assert.equal(
      (await fetch(`${ctx.baseUrl}/internal/predictions`, { method: "POST", headers: hUser, body: JSON.stringify(samplePayload()) })).status,
      503
    );
    const stats = await (await fetch(`${ctx.baseUrl}/api/predictions/stats`, { headers: hUser })).json();
    assert.equal(stats.available, false);
  } finally {
    await ctx.close();
  }
});

test("History Service security regressions: fail-closed secret, production config checks, prototype/bloated key guards, JSON error handler", async () => {
  assert.throws(() => loadHistoryConfig({ loadEnv: false, nodeEnv: "production" }), /INTERNAL_SERVICE_SECRET/);
  assert.throws(
    () =>
      loadHistoryConfig({
        loadEnv: false,
        nodeEnv: "production",
        internalServiceSecret: "StrongInternalSecret123!",
        mongoUri: "",
      }),
    /MONGODB_URI/
  );
  assert.throws(
    () =>
      loadHistoryConfig({
        loadEnv: false,
        nodeEnv: "production",
        internalServiceSecret: "StrongInternalSecret123!",
        mongoUri: "mongodb://127.0.0.1:27017",
      }),
    /Localhost MONGODB_URI/
  );
  assert.throws(
    () =>
      new HistoryDatabaseManager(
        loadHistoryConfig({
          loadEnv: false,
          nodeEnv: "production",
          internalServiceSecret: "StrongInternalSecret123!",
          mongoUri: "mongodb://mongo-prod.internal:27017",
        }),
        { memoryDb: createMemoryDb() }
      ),
    /In-memory database cannot be used in production/
  );

  const noSecretCfg = loadHistoryConfig({ loadEnv: false, internalServiceSecret: "" });
  const noSecretDb = new HistoryDatabaseManager(noSecretCfg, { memoryDb: createMemoryDb() });
  const noSecretSrv = await new Promise((resolve) => {
    const s = createHistoryApp(noSecretCfg, noSecretDb).listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const port = noSecretSrv.address().port;
    const rFailClosed = await fetch(`http://127.0.0.1:${port}/api/predictions/history`);
    assert.equal(rFailClosed.status, 503);
  } finally {
    await new Promise((r) => noSecretSrv.close(r));
  }

  const ctx = await startTestHistoryServer();
  const hUser = {
    "content-type": "application/json",
    "x-internal-service-token": "hist-secret",
    "x-actor-role": "user",
    "x-actor-id": "usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  };
  try {
    const rBadJson = await fetch(`${ctx.baseUrl}/internal/predictions`, {
      method: "POST",
      headers: hUser,
      body: "{broken",
    });
    assert.equal(rBadJson.status, 400);
    assert.equal((await rBadJson.json()).detail, "Malformed JSON request body.");

    // Prototype pollution and oversized string feature payloads rejected (422)
    const rProto = await fetch(`${ctx.baseUrl}/internal/predictions`, {
      method: "POST",
      headers: hUser,
      body: '{"mode":"early","model_name":"RF","predicted_class":0,"predicted_label":"At Risk","prob_success":0.6,"prob_failure":0.4,"threshold_used":0.3,"features":{"studytime":2,"__proto__":{"x":1}}}',
    });
    assert.equal(rProto.status, 422);

    const rBloat = await fetch(`${ctx.baseUrl}/internal/predictions`, {
      method: "POST",
      headers: hUser,
      body: JSON.stringify({ ...samplePayload(), features: { studytime: 2, reason: "A".repeat(200) } }),
    });
    assert.equal(rBloat.status, 422);
  } finally {
    await ctx.close();
  }
});

test("History DB outage and automatic readiness recovery transitions", async () => {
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

  const cfg = loadHistoryConfig({
    loadEnv: false,
    mongoUri: "mongodb://127.0.0.1:27017",
    internalServiceSecret: "hist-outage-secret",
  });
  const dbManager = new HistoryDatabaseManager(cfg, { clientFactory: () => fakeClient });
  assert.equal(await dbManager.connect(), false);
  const app = createHistoryApp(cfg, dbManager);
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal((await fetch(`${baseUrl}/ready`)).status, 503);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/predictions/history`, {
          headers: { "x-internal-service-token": "hist-outage-secret", "x-actor-role": "user", "x-actor-id": "usr_1" },
        })
      ).status,
      503
    );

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
