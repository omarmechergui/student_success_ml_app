import crypto from "node:crypto";
import express from "express";

import {
  ALLOWED_SORT_FIELDS,
  escapeRegex,
  formatUtcIso,
  parseIsoDatetime,
  parsePredictionIdentifier,
  PREDICTION_ID_REGEX,
  serializePredictionDoc,
  validateFeaturesPayload,
  ValidationError,
} from "./validation.js";

function constantTimeEquals(a, b) {
  const bufA = Buffer.from(String(a || ""));
  const bufB = Buffer.from(String(b || ""));
  return bufA.length === bufB.length && bufA.length > 0 && crypto.timingSafeEqual(bufA, bufB);
}

export function createHistoryApp(config, dbManager) {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");
  app.use(express.json({ limit: "64kb" }));

  if (config.enableAccessLog) {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        console.log(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: res.statusCode >= 500 ? "error" : "info",
            service: "prediction-history-service",
            correlation_id: req.get("x-correlation-id") || null,
            method: req.method,
            path: req.path,
            status: res.statusCode,
            duration_ms: Date.now() - start,
          })
        );
      });
      next();
    });
  }

  app.get("/health", async (_req, res) => {
    const db = await dbManager.getStatus({ reconnect: true });
    res.json({
      service: "prediction-history-service",
      status: db.connected ? "ok" : "degraded",
      database: db,
    });
  });

  app.get("/ready", async (_req, res) => {
    const db = await dbManager.getStatus({ reconnect: true });
    if (!db.connected) {
      return res.status(503).json({ service: "prediction-history-service", status: "not_ready", database: db });
    }
    return res.status(200).json({ service: "prediction-history-service", status: "ready", database: db });
  });

  // Fail closed: require internal service secret on all non-health routes unless explicitly disabled for isolated tests
  app.use((req, res, next) => {
    if (!config.internalServiceSecret) {
      if (config.allowInsecureNoSecret !== true) {
        return res.status(503).json({ detail: "Internal service authentication is not configured." });
      }
    } else {
      const provided = req.get("x-internal-service-token");
      if (!constantTimeEquals(provided, config.internalServiceSecret)) {
        return res.status(403).json({ detail: "Forbidden: invalid internal service token." });
      }
    }
    const rawRole = String(req.get("x-actor-role") || "guest").trim().toLowerCase();
    const rawActorId = String(req.get("x-actor-id") || "").trim();
    req.actor = {
      role: ["admin", "user", "guest"].includes(rawRole) ? rawRole : "guest",
      userId: rawActorId || null,
    };
    return next();
  });

  const requireAuthenticated = (req, res, next) => {
    if (req.actor.role === "guest" || !req.actor.userId) {
      return res.status(401).json({ detail: "Authentication required to access prediction history." });
    }
    return next();
  };

  const requireAdmin = (req, res, next) => {
    if (req.actor.role === "guest" || !req.actor.userId) {
      return res.status(401).json({ detail: "Authentication required." });
    }
    if (req.actor.role !== "admin") {
      return res.status(403).json({ detail: "Administrator privileges required." });
    }
    return next();
  };

  const requireDb = async (_req, res, next) => {
    if (!dbManager.connected) {
      await dbManager.ensureConnected();
    }
    if (!dbManager.connected) {
      return res.status(503).json({ detail: dbManager._message || "MongoDB is currently unreachable." });
    }
    return next();
  };

  // Admin database status endpoint
  app.get("/api/database/status", requireAdmin, async (req, res) => {
    const reconnect = String(req.query.reconnect || "false").toLowerCase() === "true";
    const status = await dbManager.getStatus({ reconnect });
    res.json(status);
  });

  // Internal create endpoint invoked by API Gateway after ML inference
  app.post("/internal/predictions", requireAuthenticated, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ detail: "Invalid prediction payload." });
      }

      const mode = String(body.mode || "");
      if (!["early", "midterm"].includes(mode)) {
        return res.status(422).json({ detail: "mode must be 'early' or 'midterm'." });
      }
      const predictedClass = Number(body.predicted_class);
      if (![0, 1].includes(predictedClass)) {
        return res.status(422).json({ detail: "predicted_class must be 0 or 1." });
      }

      const sanitizedFeatures = validateFeaturesPayload(body.features);
      const requestedPredId = body.prediction_id ? String(body.prediction_id).trim() : null;
      if (requestedPredId && !PREDICTION_ID_REGEX.test(requestedPredId)) {
        return res.status(422).json({ detail: "Invalid prediction_id format." });
      }

      if (!dbManager.connected) {
        return res.status(503).json({
          persisted: false,
          persistence_status: dbManager.configured ? "unavailable" : "unconfigured",
          detail: "Prediction History database is unavailable.",
        });
      }

      const predictionId = requestedPredId || `pred_${crypto.randomUUID().replaceAll("-", "")}`;
      const createdAt = new Date();
      const doc = {
        prediction_id: predictionId,
        user_id: req.actor.userId,
        owner_type: req.actor.role === "admin" ? "admin" : "user",
        created_by_role: req.actor.role,
        mode,
        prediction_type: mode === "midterm" ? "Mid-Term Prediction" : "Early Prediction",
        model_name: String(body.model_name || body.model_used || ""),
        model_version: String(body.model_version || "unknown"),
        artifact_id: body.artifact_id ?? null,
        features: sanitizedFeatures,
        predicted_class: predictedClass,
        predicted_label: String(
          body.predicted_label || (predictedClass === 1 ? "Likely to Pass" : "At Risk of Failing")
        ),
        prob_success: Number(body.prob_success ?? 0),
        prob_failure: Number(body.prob_failure ?? 0),
        threshold_used: Number(body.threshold_used ?? 0.5),
        reasons: Array.isArray(body.reasons) ? body.reasons.map(String) : [],
        created_at: createdAt,
      };

      await dbManager.collection().insertOne(doc);
      return res.status(201).json({
        prediction_id: predictionId,
        created_at: formatUtcIso(createdAt),
        persisted: true,
        persistence_status: "saved",
        persistence_message: "Prediction saved to MongoDB prediction_history.",
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({ detail: err.message });
      }
      if (err?.code === 11000) {
        return res.status(409).json({
          persisted: false,
          persistence_status: "duplicate",
          detail: "Prediction record with this prediction_id already exists.",
        });
      }
      return res.status(503).json({
        persisted: false,
        persistence_status: "error",
        detail: "Failed to persist prediction to MongoDB.",
      });
    }
  });

  // Stats endpoint (strictly scoped for normal user; global or filtered for admin)
  app.get("/api/predictions/stats", requireAuthenticated, async (req, res) => {
    if (!dbManager.connected) {
      return res.json({
        available: false,
        status: dbManager._status,
        message: dbManager._message,
        summary: {
          total_predictions: 0,
          success_predictions: 0,
          failure_predictions: 0,
          early_predictions: 0,
          midterm_predictions: 0,
        },
        by_model: [],
        over_time: [],
        recent: [],
      });
    }

    try {
      const scopeQuery = {};
      if (req.actor.role === "user") {
        scopeQuery.user_id = req.actor.userId;
      } else if (req.actor.role === "admin" && req.query.user_id) {
        scopeQuery.user_id = String(req.query.user_id).trim();
      }

      const docs = await dbManager
        .collection()
        .find(scopeQuery)
        .sort({ created_at: -1 })
        .toArray();

      let successCount = 0;
      let failureCount = 0;
      let earlyCount = 0;
      let midtermCount = 0;
      const modelMap = new Map();
      const dayMap = new Map();

      for (const doc of docs) {
        const isPass = Number(doc.predicted_class) === 1;
        if (isPass) successCount += 1;
        else failureCount += 1;
        if (doc.mode === "midterm") midtermCount += 1;
        else earlyCount += 1;

        const mName = String(doc.model_name || "Unknown");
        if (!modelMap.has(mName)) {
          modelMap.set(mName, { model_name: mName, total: 0, success: 0, failure: 0 });
        }
        const mEntry = modelMap.get(mName);
        mEntry.total += 1;
        if (isPass) mEntry.success += 1;
        else mEntry.failure += 1;

        const dayStr = formatUtcIso(doc.created_at).slice(0, 10);
        if (!dayMap.has(dayStr)) {
          dayMap.set(dayStr, { date: dayStr, total: 0, success: 0, failure: 0 });
        }
        const dEntry = dayMap.get(dayStr);
        dEntry.total += 1;
        if (isPass) dEntry.success += 1;
        else dEntry.failure += 1;
      }

      return res.json({
        available: true,
        status: "connected",
        message: `Showing statistics from ${docs.length} saved prediction(s).`,
        summary: {
          total_predictions: docs.length,
          success_predictions: successCount,
          failure_predictions: failureCount,
          early_predictions: earlyCount,
          midterm_predictions: midtermCount,
        },
        by_model: [...modelMap.values()].sort((a, b) => b.total - a.total),
        over_time: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
        recent: docs.slice(0, 5).map((d) => serializePredictionDoc(d, false)),
      });
    } catch {
      return res.json({
        available: false,
        status: "error",
        message: "Could not load prediction statistics.",
        summary: {
          total_predictions: 0,
          success_predictions: 0,
          failure_predictions: 0,
          early_predictions: 0,
          midterm_predictions: 0,
        },
        by_model: [],
        over_time: [],
        recent: [],
      });
    }
  });

  // List predictions with pagination, sorting, search, filters, and strict user_id ownership
  app.get("/api/predictions/history", requireAuthenticated, requireDb, async (req, res) => {
    try {
      const limit = Math.min(Math.max(1, Number(req.query.limit ?? 20)), 100);
      const offset = Math.max(0, Number(req.query.offset ?? 0));
      if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
        throw new ValidationError("limit and offset must be valid numbers.", 400);
      }

      const sortBy = String(req.query.sort_by ?? "created_at");
      const sortOrder = String(req.query.sort_order ?? "desc");
      if (!ALLOWED_SORT_FIELDS.has(sortBy)) {
        throw new ValidationError(`Invalid sort_by '${sortBy}'.`, 400);
      }
      if (!["asc", "desc"].includes(sortOrder)) {
        throw new ValidationError("sort_order must be 'asc' or 'desc'.", 400);
      }

      const query = {};
      // Critical IDOR defense: normal users are always locked to their own user_id server-side
      if (req.actor.role === "user") {
        query.user_id = req.actor.userId;
      } else if (req.actor.role === "admin") {
        if (req.query.user_id) {
          query.user_id = String(req.query.user_id).trim();
        }
        if (req.query.owner_type) {
          const ot = String(req.query.owner_type).trim();
          if (!["user", "admin", "legacy_unassigned"].includes(ot)) {
            throw new ValidationError("Invalid owner_type filter.", 400);
          }
          query.owner_type = ot;
        }
      }

      const mode = String(req.query.mode ?? "").trim().toLowerCase();
      if (mode) {
        if (!["early", "midterm"].includes(mode)) {
          throw new ValidationError("mode filter must be 'early' or 'midterm'.", 400);
        }
        query.mode = mode;
      }

      const modelName = String(req.query.model_name ?? "").trim();
      if (modelName) {
        if (modelName.startsWith("$")) {
          throw new ValidationError("Invalid model_name filter.", 400);
        }
        query.model_name = modelName;
      }

      if (req.query.predicted_class !== undefined && String(req.query.predicted_class).trim() !== "") {
        const pc = Number(req.query.predicted_class);
        if (![0, 1].includes(pc)) {
          throw new ValidationError("predicted_class must be 0 or 1.", 400);
        }
        query.predicted_class = pc;
      }

      const dateFrom = String(req.query.date_from ?? "").trim();
      const dateTo = String(req.query.date_to ?? "").trim();
      if (dateFrom || dateTo) {
        const range = {};
        if (dateFrom) range.$gte = parseIsoDatetime(dateFrom, false);
        if (dateTo) range.$lte = parseIsoDatetime(dateTo, true);
        if (range.$gte && range.$lte && range.$gte > range.$lte) {
          throw new ValidationError("date_from cannot be after date_to.", 400);
        }
        query.created_at = range;
      }

      const search = String(req.query.search ?? "").trim().slice(0, 100);
      if (search) {
        const rx = { $regex: escapeRegex(search), $options: "i" };
        query.$or = [
          { prediction_id: rx },
          { model_name: rx },
          { predicted_label: rx },
          { prediction_type: rx },
          { "features.reason": rx },
          { "features.school": rx },
        ];
      }

      const col = dbManager.collection();
      const total = await col.countDocuments(query);
      const docs = await col
        .find(query)
        .sort({ [sortBy]: sortOrder === "asc" ? 1 : -1 })
        .skip(offset)
        .limit(limit)
        .toArray();

      return res.json({
        total,
        limit,
        offset,
        sort_by: sortBy,
        sort_order: sortOrder,
        items: docs.map((d) => serializePredictionDoc(d, true)),
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({ detail: err.message });
      }
      dbManager.markUnavailable("MongoDB read failed while querying prediction history.");
      return res.status(503).json({ detail: "Prediction history database unavailable." });
    }
  });

  // Get single record with IDOR ownership enforcement
  app.get("/api/predictions/history/:predictionId", requireAuthenticated, requireDb, async (req, res) => {
    try {
      const idSelector = parsePredictionIdentifier(req.params.predictionId);
      const selector =
        req.actor.role === "admin"
          ? idSelector
          : { $and: [idSelector, { user_id: req.actor.userId }] };

      const doc = await dbManager.collection().findOne(selector);
      if (!doc) {
        return res.status(404).json({ detail: `Prediction '${req.params.predictionId}' was not found.` });
      }
      return res.json(serializePredictionDoc(doc, true));
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({ detail: err.message });
      }
      dbManager.markUnavailable("MongoDB read failed while fetching prediction detail.");
      return res.status(503).json({ detail: "Prediction history database unavailable." });
    }
  });

  // Delete single record with IDOR ownership enforcement
  app.delete("/api/predictions/history/:predictionId", requireAuthenticated, requireDb, async (req, res) => {
    try {
      const idSelector = parsePredictionIdentifier(req.params.predictionId);
      const selector =
        req.actor.role === "admin"
          ? idSelector
          : { $and: [idSelector, { user_id: req.actor.userId }] };

      const delRes = await dbManager.collection().deleteOne(selector);
      if (!delRes?.deletedCount) {
        return res.status(404).json({ detail: `Prediction '${req.params.predictionId}' was not found.` });
      }
      return res.json({ deleted: true, prediction_id: req.params.predictionId });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(err.statusCode).json({ detail: err.message });
      }
      dbManager.markUnavailable("MongoDB delete failed.");
      return res.status(503).json({ detail: "Prediction history database unavailable." });
    }
  });

  app.use((err, _req, res, _next) => {
    if (err?.type === "entity.parse.failed" || err instanceof SyntaxError) {
      return res.status(400).json({ detail: "Malformed JSON request body." });
    }
    if (err?.type === "entity.too.large") {
      return res.status(413).json({ detail: "Request payload too large." });
    }
    return res.status(500).json({ detail: "Internal server error." });
  });

  return app;
}
