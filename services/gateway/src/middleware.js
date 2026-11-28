import crypto from "node:crypto";
import jwt from "jsonwebtoken";

const SAFE_ROLES = new Set(["admin", "user"]);
const TOKEN_OPTIONAL_AUTH_PATHS = new Set([
  "/api/auth/refresh",
  "/auth/refresh",
  "/api/auth/logout",
  "/auth/logout",
]);

function normalizePath(reqPath) {
  if (!reqPath || reqPath === "/") return "/";
  return reqPath.replace(/\/+$/, "") || "/";
}

export function stripSpoofedInternalHeaders(req, _res, next) {
  delete req.headers["x-internal-service-token"];
  delete req.headers["x-actor-id"];
  delete req.headers["x-actor-role"];
  delete req.headers["x-correlation-id"];
  req.correlationId = crypto.randomUUID();
  next();
}

export function resolveActorMiddleware(config) {
  return async (req, res, next) => {
    // Refresh and logout authenticate via HttpOnly refresh cookie + CSRF validation in Auth Service;
    // never reject these routes solely because the client also sent an expired access token.
    if (req.method === "POST" && TOKEN_OPTIONAL_AUTH_PATHS.has(normalizePath(req.path))) {
      req.actor = { userId: null, role: "guest", isAuthenticated: false };
      return next();
    }

    const authHeader = req.get("authorization") || "";
    if (!authHeader) {
      req.actor = { userId: null, role: "guest", isAuthenticated: false };
      return next();
    }
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ detail: "Invalid Authorization header format." });
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ detail: "Empty bearer token." });
    }
    let payload;
    try {
      payload = jwt.verify(token, config.jwtAccessSecret, {
        algorithms: ["HS256"],
        issuer: config.jwtIssuer,
        audience: config.jwtAudience,
      });
    } catch {
      return res.status(401).json({ detail: "Invalid or expired access token." });
    }

    const userId = String(payload.sub || "").trim();
    const role = String(payload.role || "").trim().toLowerCase();
    const tokenVer = Number(payload.ver ?? 1);
    if (!userId || !SAFE_ROLES.has(role) || !Number.isInteger(tokenVer)) {
      return res.status(401).json({ detail: "Malformed access token claims." });
    }

    // Re-verify live account status, role, and token_version against Auth Service
    try {
      const headers = {};
      if (config.internalServiceSecret) {
        headers["x-internal-service-token"] = config.internalServiceSecret;
      }
      const stateRes = await fetch(
        `${config.authServiceUrl}/internal/users/${encodeURIComponent(userId)}/session-state`,
        { headers, signal: AbortSignal.timeout(config.downstreamTimeoutMs || 5000) }
      );
      if (stateRes.status === 401 || stateRes.status === 404) {
        return res.status(401).json({ detail: "User session is invalid or no longer exists." });
      }
      if (!stateRes.ok) {
        return res.status(503).json({ detail: "Authentication state verification unavailable." });
      }
      const state = await stateRes.json();
      if (state.status !== "active") {
        return res.status(403).json({ detail: "Account is disabled or locked." });
      }
      if (Number(state.token_version ?? 1) !== tokenVer || String(state.role || "").toLowerCase() !== role) {
        return res.status(401).json({ detail: "Session has been revoked or permissions changed. Please sign in again." });
      }
      req.actor = { userId, role: String(state.role).toLowerCase(), isAuthenticated: true, rawToken: token };
      return next();
    } catch {
      return res.status(503).json({ detail: "Authentication state verification unavailable." });
    }
  };
}

export function requireAuth(req, res, next) {
  if (!req.actor?.isAuthenticated || !req.actor?.userId) {
    return res.status(401).json({ detail: "Authentication required." });
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.actor?.isAuthenticated || !req.actor?.userId) {
    return res.status(401).json({ detail: "Authentication required." });
  }
  if (req.actor.role !== "admin") {
    return res.status(403).json({ detail: "Administrator privileges required." });
  }
  return next();
}
