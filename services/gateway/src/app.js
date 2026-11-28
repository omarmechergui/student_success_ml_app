import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";

import {
  requireAdmin,
  requireAuth,
  resolveActorMiddleware,
  stripSpoofedInternalHeaders,
} from "./middleware.js";

const ALLOWED_STUDENT_FEATURES = new Set([
  "school", "sex", "age", "address", "famsize", "Pstatus",
  "Medu", "Fedu", "Mjob", "Fjob", "reason", "guardian",
  "traveltime", "studytime", "failures", "schoolsup", "famsup",
  "paid", "activities", "nursery", "higher", "internet", "romantic",
  "famrel", "freetime", "goout", "Dalc", "Walc", "health", "absences", "G1",
]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function validatePredictPayload(rawBody, isAdmin) {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return { error: "Prediction request body must be a JSON object.", status: 400 };
  }
  const features = rawBody.features;
  if (!features || typeof features !== "object" || Array.isArray(features)) {
    return { error: "features must be a non-empty JSON object.", status: 422 };
  }
  const keys = Object.getOwnPropertyNames(features);
  if (keys.length === 0 || keys.length > 40) {
    return { error: "features must contain between 1 and 40 keys.", status: 422 };
  }
  const cleanFeatures = {};
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key) || !ALLOWED_STUDENT_FEATURES.has(key)) {
      return { error: `Unknown or disallowed feature key '${key}'.`, status: 422 };
    }
    const val = features[key];
    if (val !== null && !["string", "number", "boolean"].includes(typeof val)) {
      return { error: `Feature '${key}' must be a scalar value.`, status: 422 };
    }
    if (typeof val === "string" && val.length > 128) {
      return { error: `Feature '${key}' exceeds maximum length.`, status: 422 };
    }
    if (typeof val === "number" && !Number.isFinite(val)) {
      return { error: `Feature '${key}' must be a finite number.`, status: 422 };
    }
    cleanFeatures[key] = val;
  }
  return {
    payload: {
      mode: typeof rawBody.mode === "string" ? rawBody.mode : "early",
      model_name: isAdmin && typeof rawBody.model_name === "string" ? rawBody.model_name : null,
      features: cleanFeatures,
    },
  };
}

function buildInternalHeaders(req, config, extra = {}, { forwardAuthHeader = true } = {}) {
  const headers = {
    "x-correlation-id": req.correlationId || "",
    "x-actor-role": req.actor?.role || "guest",
    ...extra,
  };
  if (req.actor?.userId) {
    headers["x-actor-id"] = req.actor.userId;
  }
  if (req.ip) {
    // Propagate only the trusted proxy-resolved client IP (never raw client-supplied X-Forwarded-For)
    headers["x-forwarded-for"] = req.ip;
  }
  if (config.internalServiceSecret) {
    headers["x-internal-service-token"] = config.internalServiceSecret;
  }
  if (forwardAuthHeader && req.headers.authorization) {
    headers.authorization = req.headers.authorization;
  }
  if (req.headers.cookie) {
    headers.cookie = req.headers.cookie;
  }
  if (req.headers.origin) {
    headers.origin = req.headers.origin;
  }
  if (req.headers.referer) {
    headers.referer = req.headers.referer;
  }
  if (req.headers["sec-fetch-site"]) {
    headers["sec-fetch-site"] = req.headers["sec-fetch-site"];
  }
  if (req.headers["x-requested-with"]) {
    headers["x-requested-with"] = req.headers["x-requested-with"];
  }
  if (req.headers["content-type"]) {
    headers["x-client-content-type"] = req.headers["content-type"];
  }
  return headers;
}

async function callJsonService(url, { method = "GET", headers = {}, body = undefined, timeoutMs = 5000 } = {}) {
  const init = {
    method,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const response = await fetch(url, init);
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { detail: text || "Upstream returned non-JSON response." };
  }
  return { response, data: parsed };
}

function forwardSetCookies(upstreamRes, res) {
  const cookies = upstreamRes.headers.getSetCookie ? upstreamRes.headers.getSetCookie() : [];
  if (cookies.length > 0) {
    res.setHeader("set-cookie", cookies);
  } else {
    const single = upstreamRes.headers.get("set-cookie");
    if (single) res.setHeader("set-cookie", single);
  }
}

export function createGatewayApp(config) {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");
  app.set("trust proxy", config.trustProxy ?? false);
  app.use(
    helmet({
      frameguard: { action: "deny" },
      referrerPolicy: { policy: "no-referrer" },
    })
  );
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "128kb" }));
  app.use(cookieParser());
  app.use(stripSpoofedInternalHeaders);

  if (config.enableAccessLog) {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        console.log(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: res.statusCode >= 500 ? "error" : "info",
            service: "api-gateway",
            correlation_id: req.correlationId || null,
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

  const setNoStoreHeaders = (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, private");
    res.setHeader("Pragma", "no-cache");
    next();
  };
  app.use(
    [
      "/api/auth",
      "/auth",
      "/api/admin",
      "/admin",
      "/api/predictions",
      "/api/database",
      "/api/dashboard",
      "/api/dataset",
      "/api/models",
    ],
    setNoStoreHeaders
  );

  app.use(resolveActorMiddleware(config));

  const rejectNonJsonContentType = (req, res, next) => {
    const ct = String(req.get("content-type") || "").trim().toLowerCase();
    if (ct && !ct.startsWith("application/json")) {
      return res.status(415).json({ detail: "Unsupported media type. Use application/json." });
    }
    return next();
  };

  const authRateLimiter = config.enableRateLimit
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 40,
        standardHeaders: true,
        legacyHeaders: false,
        message: { detail: "Too many authentication attempts. Try again later." },
      })
    : (_req, _res, next) => next();

  const predictRateLimiter = config.enableRateLimit
    ? rateLimit({
        windowMs: 60 * 1000,
        limit: 90,
        standardHeaders: true,
        legacyHeaders: false,
        message: { detail: "Rate limit exceeded for predictions." },
      })
    : (_req, _res, next) => next();

  const proxySimple = (
    targetBase,
    targetPathBuilder,
    { timeoutMs = config.downstreamTimeoutMs, forwardCookies = false, forwardAuthHeader = true } = {}
  ) => {
    return async (req, res) => {
      try {
        const subPath = typeof targetPathBuilder === "function" ? targetPathBuilder(req) : targetPathBuilder;
        const url = `${targetBase}${subPath}`;
        const hasBody = !["GET", "HEAD"].includes(req.method);
        const headers = buildInternalHeaders(
          req,
          config,
          hasBody ? { "content-type": "application/json" } : {},
          { forwardAuthHeader }
        );
        const { response, data } = await callJsonService(url, {
          method: req.method,
          headers,
          body: hasBody ? req.body : undefined,
          timeoutMs,
        });
        if (forwardCookies) {
          forwardSetCookies(response, res);
        }
        return res.status(response.status).json(data);
      } catch {
        return res.status(503).json({ detail: "Downstream service unavailable." });
      }
    };
  };

  // --- Public Sanitized Health & Readiness Checks (no internal topology leaked to Guests/Users) ---
  const probeService = async (url, timeoutMs = Math.max(config.downstreamTimeoutMs || 5000, 5000)) => {
    try {
      const { response, data } = await callJsonService(url, { timeoutMs });
      return { ok: response.ok, status: response.status, data };
    } catch {
      return { ok: false, status: 503, data: null };
    }
  };

  app.get("/api/health", async (_req, res) => {
    const [ml, auth, history] = await Promise.all([
      probeService(`${config.mlServiceUrl}/api/health`),
      probeService(`${config.authServiceUrl}/health`),
      probeService(`${config.historyServiceUrl}/health`),
    ]);
    const mlInfo = ml.data || {};
    const allServicesUp = ml.ok && auth.ok && history.ok;
    return res.status(allServicesUp ? 200 : 503).json({
      status: allServicesUp ? "ok" : "degraded",
      dataset: mlInfo.dataset || "student_data_original.csv",
      rows: mlInfo.rows ?? 395,
      columns: mlInfo.columns ?? 33,
    });
  });

  app.get("/api/ready", async (_req, res) => {
    const [ml, auth, history] = await Promise.all([
      probeService(`${config.mlServiceUrl}/ready`),
      probeService(`${config.authServiceUrl}/ready`),
      probeService(`${config.historyServiceUrl}/ready`),
    ]);
    const ready = ml.ok && auth.ok && history.ok;
    return res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
    });
  });

  // --- Admin System Monitoring & Full Service Health ---
  app.get("/api/admin/system-health", requireAdmin, async (_req, res) => {
    const [ml, auth, history] = await Promise.all([
      probeService(`${config.mlServiceUrl}/api/health`),
      probeService(`${config.authServiceUrl}/health`),
      probeService(`${config.historyServiceUrl}/health`),
    ]);

    const mlInfo = ml.data || {};
    const histDb = history.data?.database || null;
    const authDb = auth.data?.database || null;
    const allServicesOk = ml.ok && auth.ok && history.ok;
    const allDbsConnected = Boolean(authDb?.connected && histDb?.connected);

    res.status(allServicesOk ? 200 : 503).json({
      status: allServicesOk && allDbsConnected ? "ok" : "degraded",
      ml_info: {
        dataset: mlInfo.dataset || "student_data_original.csv",
        rows: mlInfo.rows ?? 395,
        columns: mlInfo.columns ?? 33,
        early_production_model: mlInfo.early_production_model || null,
        midterm_artifact_loaded: mlInfo.midterm_artifact_loaded ?? false,
        available_models: mlInfo.available_models || [],
      },
      services: {
        gateway: "ok",
        ml: ml.ok ? "ok" : "unavailable",
        auth: auth.ok ? auth.data?.status || "ok" : "unavailable",
        history: history.ok ? history.data?.status || "ok" : "unavailable",
      },
      databases: {
        auth: authDb
          ? {
              configured: Boolean(authDb.configured),
              connected: Boolean(authDb.connected),
              status: String(authDb.status || "unavailable"),
              database: String(authDb.database || "student_success_predictor"),
              message: String(authDb.message || ""),
            }
          : { configured: false, connected: false, status: "unavailable" },
        history: histDb
          ? {
              configured: Boolean(histDb.configured),
              connected: Boolean(histDb.connected),
              status: String(histDb.status || "unavailable"),
              database: String(histDb.database || "student_success_predictor"),
              message: String(histDb.message || ""),
            }
          : { configured: false, connected: false, status: "unavailable" },
      },
    });
  });

  // --- Authentication Endpoints (both /api/auth/* and /auth/* paths supported) ---
  const mountAuthRoutes = (prefix) => {
    app.post(`${prefix}/register`, authRateLimiter, rejectNonJsonContentType, proxySimple(config.authServiceUrl, "/auth/register", { forwardCookies: true, forwardAuthHeader: false }));
    app.post(`${prefix}/login`, authRateLimiter, rejectNonJsonContentType, proxySimple(config.authServiceUrl, "/auth/login", { forwardCookies: true, forwardAuthHeader: false }));
    app.post(`${prefix}/refresh`, authRateLimiter, rejectNonJsonContentType, proxySimple(config.authServiceUrl, "/auth/refresh", { forwardCookies: true, forwardAuthHeader: false }));
    app.post(`${prefix}/logout`, rejectNonJsonContentType, proxySimple(config.authServiceUrl, "/auth/logout", { forwardCookies: true, forwardAuthHeader: false }));
    app.get(`${prefix}/me`, requireAuth, proxySimple(config.authServiceUrl, "/auth/me"));
    app.post(`${prefix}/change-password`, authRateLimiter, rejectNonJsonContentType, requireAuth, proxySimple(config.authServiceUrl, "/auth/change-password", { forwardCookies: true }));
  };
  mountAuthRoutes("/api/auth");
  mountAuthRoutes("/auth");

  // --- Admin Endpoints (strict Admin RBAC at Gateway + re-verified downstream) ---
  const mountAdminRoutes = (prefix) => {
    app.get(`${prefix}/users`, requireAdmin, proxySimple(config.authServiceUrl, (req) => `/admin/users${req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""}`));
    app.patch(`${prefix}/users/:id/role`, requireAdmin, proxySimple(config.authServiceUrl, (req) => `/admin/users/${encodeURIComponent(req.params.id)}/role`));
    app.patch(`${prefix}/users/:id/status`, requireAdmin, proxySimple(config.authServiceUrl, (req) => `/admin/users/${encodeURIComponent(req.params.id)}/status`));
  };
  mountAdminRoutes("/api/admin");
  mountAdminRoutes("/admin");

  app.get("/api/database/status", requireAdmin, proxySimple(config.historyServiceUrl, (req) => req.originalUrl));

  // --- Orchestrated Dashboard (role-appropriate payload; never exposes technical analytics to non-admins) ---
  app.get("/api/dashboard", async (req, res) => {
    try {
      const { response: mlRes, data: mlDash } = await callJsonService(`${config.mlServiceUrl}/api/dashboard`, {
        headers: buildInternalHeaders(req, config),
        timeoutMs: config.downstreamTimeoutMs,
      });
      if (!mlRes.ok) {
        return res.status(mlRes.status).json(mlDash);
      }

      if (!req.actor.isAuthenticated) {
        return res.json({
          kpis: {
            total_students: mlDash.kpis?.total_students ?? 395,
            success_rate: mlDash.kpis?.success_rate ?? 67.1,
          },
          prediction_history: {
            available: false,
            status: "guest",
            message: "Sign in to save predictions and view your personal history.",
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
          },
        });
      }

      let historyStats;
      try {
        const { response: histRes, data: stats } = await callJsonService(
          `${config.historyServiceUrl}/api/predictions/stats`,
          {
            headers: buildInternalHeaders(req, config),
            timeoutMs: config.historySaveTimeoutMs,
          }
        );
        historyStats = histRes.ok
          ? stats
          : {
              available: false,
              status: "unavailable",
              message: "Prediction History service returned an error.",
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
            };
      } catch {
        historyStats = {
          available: false,
          status: "unavailable",
          message: "Prediction History service is currently unreachable.",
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
        };
      }

      if (req.actor.role !== "admin") {
        // Normal user receives simple student dashboard + their own personal history only
        return res.json({
          kpis: {
            total_students: mlDash.kpis?.total_students ?? 395,
            success_rate: mlDash.kpis?.success_rate ?? 67.1,
          },
          prediction_history: historyStats,
        });
      }

      mlDash.prediction_history = historyStats;
      return res.json(mlDash);
    } catch {
      return res.status(503).json({ detail: "ML Service is currently unavailable." });
    }
  });

  // --- Orchestrated Prediction (ML inference always authoritative; History save non-blocking) ---
  app.post("/api/predict", predictRateLimiter, async (req, res) => {
    const isAdmin = req.actor?.role === "admin";
    const validated = validatePredictPayload(req.body, isAdmin);
    if (validated.error) {
      return res.status(validated.status).json({ detail: validated.error });
    }
    const safeBody = validated.payload;
    let mlResult;
    try {
      const { response: mlRes, data: mlData } = await callJsonService(`${config.mlServiceUrl}/api/predict`, {
        method: "POST",
        headers: buildInternalHeaders(req, config, { "content-type": "application/json" }),
        body: safeBody,
        timeoutMs: config.downstreamTimeoutMs,
      });
      if (!mlRes.ok) {
        return res.status(mlRes.status).json(mlData);
      }
      mlResult = mlData;
    } catch {
      return res.status(503).json({ detail: "ML Service is currently unavailable." });
    }

    if (!req.actor.isAuthenticated) {
      return res.status(200).json({
        ...mlResult,
        prediction_id: null,
        persisted: false,
        persistence_status: "guest_not_persisted",
        persistence_message: "Prediction complete. Sign in to save predictions to your personal history.",
      });
    }

    try {
      const { response: histRes, data: histData } = await callJsonService(
        `${config.historyServiceUrl}/internal/predictions`,
        {
          method: "POST",
          headers: buildInternalHeaders(req, config, { "content-type": "application/json" }),
          body: {
            mode: mlResult.mode,
            model_name: mlResult.model_used,
            model_version: mlResult.model_version,
            artifact_id: mlResult.artifact_id,
            features: safeBody.features,
            predicted_class: mlResult.predicted_class,
            predicted_label: mlResult.predicted_label,
            prob_success: mlResult.prob_success,
            prob_failure: mlResult.prob_failure,
            threshold_used: mlResult.threshold_used,
            reasons: mlResult.reasons,
          },
          timeoutMs: config.historySaveTimeoutMs,
        }
      );

      if (histRes.ok && histData?.persisted) {
        return res.status(200).json({
          ...mlResult,
          prediction_id: histData.prediction_id,
          created_at: histData.created_at,
          persisted: true,
          persistence_status: histData.persistence_status,
          persistence_message: histData.persistence_message,
        });
      }

      return res.status(200).json({
        ...mlResult,
        prediction_id: null,
        persisted: false,
        persistence_status: histData?.persistence_status || "unavailable",
        persistence_message:
          histData?.detail || "Prediction computed accurately, but could not be saved to MongoDB.",
      });
    } catch {
      return res.status(200).json({
        ...mlResult,
        prediction_id: null,
        persisted: false,
        persistence_status: "unavailable",
        persistence_message:
          "Prediction computed accurately, but the Prediction History service is currently unreachable.",
      });
    }
  });

  // --- Prediction History Routes (Authenticated Users & Admins only) ---
  app.get("/api/predictions/stats", requireAuth, proxySimple(config.historyServiceUrl, (req) => req.originalUrl));
  app.get("/api/predictions/history", requireAuth, proxySimple(config.historyServiceUrl, (req) => req.originalUrl));
  app.get(
    "/api/predictions/history/:predictionId",
    requireAuth,
    proxySimple(config.historyServiceUrl, (req) => `/api/predictions/history/${encodeURIComponent(req.params.predictionId)}`)
  );
  app.delete(
    "/api/predictions/history/:predictionId",
    requireAuth,
    proxySimple(config.historyServiceUrl, (req) => `/api/predictions/history/${encodeURIComponent(req.params.predictionId)}`)
  );

  // --- Public Prediction Schema Route (needed by Guest, User, Admin for prediction form) ---
  app.get("/api/features", proxySimple(config.mlServiceUrl, (req) => req.originalUrl));

  // --- Admin-Only Advanced ML Analytics, Dataset & Educational Routes ---
  app.get("/api/dataset/overview", requireAdmin, proxySimple(config.mlServiceUrl, "/api/dataset/overview"));
  app.get("/api/dataset/preview", requireAdmin, proxySimple(config.mlServiceUrl, (req) => req.originalUrl));
  app.get("/api/models/metrics", requireAdmin, proxySimple(config.mlServiceUrl, "/api/models/metrics"));
  app.get("/api/models/comparison", requireAdmin, proxySimple(config.mlServiceUrl, "/api/models/comparison"));
  app.get(
    "/api/models/:modelName/evaluation",
    requireAdmin,
    proxySimple(
      config.mlServiceUrl,
      (req) =>
        `/api/models/${encodeURIComponent(req.params.modelName)}/evaluation${
          req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""
        }`
    )
  );
  app.get(
    "/api/feature-importance/:modelName",
    requireAdmin,
    proxySimple(config.mlServiceUrl, (req) => `/api/feature-importance/${encodeURIComponent(req.params.modelName)}`)
  );
  app.get("/api/concepts", requireAdmin, proxySimple(config.mlServiceUrl, "/api/concepts"));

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
