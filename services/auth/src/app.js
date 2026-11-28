import crypto from "node:crypto";
import cookieParser from "cookie-parser";
import express from "express";
import rateLimit from "express-rate-limit";

import { serializeUser } from "./db.js";
import { hashPassword, validatePasswordStrength, verifyPassword } from "./password.js";
import {
  generateRefreshTokenSecret,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "./tokens.js";

export const REFRESH_COOKIE_NAME = "ss_refresh_token";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_USER_ID_REGEX = /^usr_[0-9a-f]{32}$/;
// Precomputed Argon2id PHC digest (m=65536,t=3,p=1) used to equalize timing when email does not exist
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHR2YWx1ZTEyMw$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function setRefreshCookie(res, rawToken, config) {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: "/",
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res, config) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: "/",
  });
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function constantTimeEquals(a, b) {
  const bufA = Buffer.from(String(a || ""));
  const bufB = Buffer.from(String(b || ""));
  return bufA.length === bufB.length && bufA.length > 0 && crypto.timingSafeEqual(bufA, bufB);
}

export function createAuthApp(config, dbManager) {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");
  app.set("trust proxy", config.trustProxy ?? false);
  app.use(express.json({ limit: "16kb" }));
  app.use(cookieParser());

  if (config.enableAccessLog) {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        console.log(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: res.statusCode >= 500 ? "error" : "info",
            service: "auth-service",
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
    const db = await dbManager.getStatus({ verifyLive: true, reconnect: true });
    res.json({
      service: "auth-service",
      status: db.connected ? "ok" : "degraded",
      database: db,
    });
  });

  app.get("/ready", async (_req, res) => {
    const db = await dbManager.getStatus({ verifyLive: true, reconnect: true });
    if (!db.connected) {
      return res.status(503).json({ service: "auth-service", status: "not_ready", database: db });
    }
    return res.status(200).json({ service: "auth-service", status: "ready", database: db });
  });

  // Fail closed: require internal service secret on all non-health routes unless explicitly disabled for isolated tests
  app.use((req, res, next) => {
    if (!config.internalServiceSecret) {
      if (config.allowInsecureNoSecret === true) {
        return next();
      }
      return res.status(503).json({ detail: "Internal service authentication is not configured." });
    }
    const provided = req.get("x-internal-service-token");
    if (!constantTimeEquals(provided, config.internalServiceSecret)) {
      return res.status(403).json({ detail: "Forbidden: invalid internal service token." });
    }
    return next();
  });

  const authLimiter = config.enableRateLimit
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 25,
        standardHeaders: true,
        legacyHeaders: false,
        message: { detail: "Too many authentication requests. Please try again later." },
      })
    : (_req, _res, next) => next();

  const validateCsrfOrigin = (req, res, next) => {
    const origin = req.get("origin");
    const secFetchSite = String(req.get("sec-fetch-site") || "").trim().toLowerCase();
    const referer = req.get("referer");
    const clientContentType = String(req.get("x-client-content-type") || req.get("content-type") || "").toLowerCase();
    const requestedWith = String(req.get("x-requested-with") || "");

    if (secFetchSite === "cross-site") {
      return res.status(403).json({ detail: "Cross-site cookie request rejected." });
    }
    if (origin) {
      if (!config.corsAllowedOrigins.includes(origin)) {
        return res.status(403).json({ detail: "Cross-origin cookie request rejected." });
      }
      return next();
    }
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!config.corsAllowedOrigins.includes(refOrigin)) {
          return res.status(403).json({ detail: "Cross-origin cookie request rejected." });
        }
      } catch {
        return res.status(403).json({ detail: "Invalid Referer header." });
      }
    }
    const hasJsonIntent = clientContentType.startsWith("application/json");
    const hasAjaxHeader = requestedWith === "XMLHttpRequest";
    if (!hasJsonIntent && !hasAjaxHeader) {
      return res.status(403).json({ detail: "Missing Origin or CSRF verification header." });
    }
    return next();
  };

  // Internal session state lookup for Gateway real-time revocation/status checks
  app.get("/internal/users/:userId/session-state", async (req, res) => {
    if (!dbManager.connected) {
      await dbManager.ensureConnected();
    }
    if (!dbManager.connected) {
      return res.status(503).json({ detail: "Authentication database is unavailable." });
    }
    const targetId = String(req.params.userId || "").trim();
    if (!SAFE_USER_ID_REGEX.test(targetId)) {
      return res.status(404).json({ detail: "User not found." });
    }
    try {
      const user = await dbManager.users().findOne({ user_id: targetId });
      if (!user) {
        return res.status(404).json({ detail: "User not found." });
      }
      return res.json({
        user_id: user.user_id,
        role: user.role,
        status: user.status,
        token_version: user.token_version ?? 1,
      });
    } catch {
      return res.status(503).json({ detail: "Authentication database query failed." });
    }
  });

  const requireDb = async (_req, res, next) => {
    if (!dbManager.connected) {
      await dbManager.ensureConnected();
    }
    if (!dbManager.connected) {
      return res.status(503).json({ detail: "Authentication database is unavailable." });
    }
    return next();
  };

  const authenticateUser = async (req, res, next) => {
    if (!dbManager.connected) {
      return res.status(503).json({ detail: "Authentication database is unavailable." });
    }
    const authHeader = req.get("authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ detail: "Authentication required." });
    }
    const token = authHeader.slice(7).trim();
    let payload;
    try {
      payload = verifyAccessToken(token, config);
    } catch {
      return res.status(401).json({ detail: "Invalid or expired access token." });
    }

    const user = await dbManager.users().findOne({ user_id: String(payload.sub || "") });
    if (!user) {
      return res.status(401).json({ detail: "User account not found." });
    }
    if (user.status !== "active") {
      return res.status(403).json({ detail: "Account is disabled or locked." });
    }
    if ((user.token_version ?? 1) !== (payload.ver ?? 1)) {
      return res.status(401).json({ detail: "Session has been revoked. Please sign in again." });
    }
    req.authUser = user;
    return next();
  };

  const requireAdmin = (req, res, next) => {
    const headerRole = req.get("x-actor-role");
    if (headerRole && headerRole !== "admin") {
      return res.status(403).json({ detail: "Administrator privileges required." });
    }
    if (!req.authUser || req.authUser.role !== "admin") {
      return res.status(403).json({ detail: "Administrator privileges required." });
    }
    return next();
  };

  const issueSessionTokens = async (user, res, familyId = null, tokenIdOverride = null) => {
    const accessToken = signAccessToken(user, config);
    const { rawToken, tokenHash } = generateRefreshTokenSecret();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
    const fam = familyId || `fam_${crypto.randomUUID().replaceAll("-", "")}`;
    const tokenId = tokenIdOverride || `rt_${crypto.randomUUID().replaceAll("-", "")}`;

    await dbManager.refreshTokens().insertOne({
      token_id: tokenId,
      family_id: fam,
      user_id: user.user_id,
      token_hash: tokenHash,
      expires_at: expiresAt,
      revoked_at: null,
      replaced_by_token_id: null,
      created_at: now,
    });

    setRefreshCookie(res, rawToken, config);
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: config.accessTokenTtlSeconds,
      _tokenId: tokenId,
    };
  };

  const publicSessionFields = ({ access_token, token_type, expires_in }) => ({
    access_token,
    token_type,
    expires_in,
  });

  // 1. POST /auth/register (strictly creates role: "user")
  app.post("/auth/register", authLimiter, requireDb, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ detail: "Invalid JSON body." });
      }
      if ("role" in body || "status" in body || "user_id" in body || "token_version" in body) {
        return res.status(400).json({
          detail: "Protected account attributes (role, status, user_id) cannot be supplied during registration.",
        });
      }

      const email = String(body.email || "").trim().toLowerCase();
      const displayName = String(body.display_name || "").trim();
      const password = body.password;

      if (!EMAIL_REGEX.test(email) || email.length > 160) {
        return res.status(422).json({ detail: "Please enter a valid email address." });
      }
      if (displayName.length < 2 || displayName.length > 80) {
        return res.status(422).json({ detail: "Display name must be between 2 and 80 characters." });
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        return res.status(422).json({ detail: pwErr });
      }

      const existing = await dbManager.users().findOne({ email });
      if (existing) {
        return res.status(409).json({ detail: "An account with that email already exists." });
      }

      const now = new Date();
      const userDoc = {
        user_id: `usr_${crypto.randomUUID().replaceAll("-", "")}`,
        email,
        display_name: displayName,
        password_hash: await hashPassword(password),
        role: "user", // Hardcoded; public registration never creates admins
        status: "active",
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_at: now,
        updated_at: now,
        last_login_at: now,
      };

      await dbManager.users().insertOne(userDoc);
      const session = await issueSessionTokens(userDoc, res);
      return res.status(201).json({
        user: serializeUser(userDoc),
        ...publicSessionFields(session),
      });
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({ detail: "An account with that email already exists." });
      }
      return res.status(500).json({ detail: "Registration failed." });
    }
  });

  // 2. POST /auth/login
  app.post("/auth/login", authLimiter, requireDb, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ detail: "Invalid JSON body." });
      }
      if (typeof body.email !== "string" || typeof body.password !== "string") {
        return res.status(422).json({ detail: "Email and password must be valid strings." });
      }
      const email = body.email.trim().toLowerCase();
      const password = body.password;
      if (!email || !password) {
        return res.status(422).json({ detail: "Email and password are required." });
      }

      const user = await dbManager.users().findOne({ email });
      if (!user) {
        // Equalize response timing with Argon2id verification even when account does not exist
        await verifyPassword(password, DUMMY_PASSWORD_HASH).catch(() => false);
        return res.status(401).json({ detail: "Invalid email or password." });
      }

      const now = new Date();
      const priorAttempts =
        user.locked_until && new Date(user.locked_until) <= now
          ? 0
          : Number(user.failed_login_attempts || 0);

      // Always verify password before revealing disabled or locked account status
      const valid = await verifyPassword(password, user.password_hash);
      if (!valid) {
        if (user.status !== "disabled" && !(user.locked_until && new Date(user.locked_until) > now)) {
          const attempts = priorAttempts + 1;
          const lockedUntil = attempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null;
          await dbManager.users().updateOne(
            { user_id: user.user_id },
            { $set: { failed_login_attempts: attempts, locked_until: lockedUntil, updated_at: now } }
          );
        }
        return res.status(401).json({ detail: "Invalid email or password." });
      }

      if (user.status === "disabled") {
        return res.status(403).json({ detail: "This account has been disabled by an administrator." });
      }
      if (user.locked_until && new Date(user.locked_until) > now) {
        return res.status(423).json({ detail: "Account temporarily locked due to repeated failed attempts." });
      }

      await dbManager.users().updateOne(
        { user_id: user.user_id },
        {
          $set: {
            failed_login_attempts: 0,
            locked_until: null,
            last_login_at: now,
            updated_at: now,
          },
        }
      );

      const refreshedUser = { ...user, last_login_at: now };
      const session = await issueSessionTokens(refreshedUser, res);
      return res.json({
        user: serializeUser(refreshedUser),
        ...publicSessionFields(session),
      });
    } catch {
      return res.status(500).json({ detail: "Login failed." });
    }
  });

  // 3. POST /auth/refresh (atomic one-time consumption + rotation + reuse detection)
  app.post("/auth/refresh", authLimiter, validateCsrfOrigin, requireDb, async (req, res) => {
    try {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (!rawToken || typeof rawToken !== "string") {
        return res.status(401).json({ detail: "Refresh token cookie missing." });
      }
      const tokenHash = hashRefreshToken(rawToken);
      const tokenDoc = await dbManager.refreshTokens().findOne({ token_hash: tokenHash });
      if (!tokenDoc) {
        clearRefreshCookie(res, config);
        return res.status(401).json({ detail: "Invalid refresh session." });
      }

      const now = new Date();
      if (tokenDoc.revoked_at) {
        // Reuse detected: invalidate entire refresh token family
        await dbManager.refreshTokens().updateMany(
          { family_id: tokenDoc.family_id, revoked_at: null },
          { $set: { revoked_at: now } }
        );
        clearRefreshCookie(res, config);
        return res.status(401).json({ detail: "Refresh token reuse detected. Session family revoked." });
      }

      if (new Date(tokenDoc.expires_at) <= now) {
        clearRefreshCookie(res, config);
        return res.status(401).json({ detail: "Refresh token expired." });
      }

      const user = await dbManager.users().findOne({ user_id: tokenDoc.user_id });
      if (!user || user.status !== "active") {
        await dbManager.refreshTokens().updateMany(
          { family_id: tokenDoc.family_id, revoked_at: null },
          { $set: { revoked_at: now } }
        );
        clearRefreshCookie(res, config);
        return res.status(403).json({ detail: "Account is inactive or unavailable." });
      }

      // Atomic compare-and-set consumption: only one request can transition an unrevoked,
      // unexpired refresh token to consumed and receive permission to issue a successor.
      const replacementTokenId = `rt_${crypto.randomUUID().replaceAll("-", "")}`;
      const consumeResult = await dbManager.refreshTokens().updateOne(
        {
          token_id: tokenDoc.token_id,
          token_hash: tokenHash,
          revoked_at: null,
          expires_at: { $gt: now },
        },
        {
          $set: {
            revoked_at: now,
            replaced_by_token_id: replacementTokenId,
          },
        }
      );

      if (consumeResult?.matchedCount !== 1 || consumeResult?.modifiedCount !== 1) {
        const latestDoc = await dbManager.refreshTokens().findOne({
          token_id: tokenDoc.token_id,
          token_hash: tokenHash,
        });
        if (latestDoc?.revoked_at) {
          // Concurrent reuse detected: mark parent compromised and revoke the entire refresh-token family
          await dbManager.refreshTokens().updateOne(
            { token_id: tokenDoc.token_id },
            { $set: { reuse_detected_at: now } }
          );
          await dbManager.refreshTokens().updateMany(
            { family_id: tokenDoc.family_id, revoked_at: null },
            { $set: { revoked_at: now } }
          );
          clearRefreshCookie(res, config);
          return res.status(401).json({ detail: "Refresh token reuse detected. Session family revoked." });
        }
        clearRefreshCookie(res, config);
        if (latestDoc && new Date(latestDoc.expires_at) <= now) {
          return res.status(401).json({ detail: "Refresh token expired." });
        }
        return res.status(401).json({ detail: "Invalid refresh session." });
      }

      // Old token is now permanently consumed (never reactivated). If successor creation fails,
      // clear cookie and fail safely without exposing internal database errors.
      try {
        const newSession = await issueSessionTokens(
          user,
          res,
          tokenDoc.family_id,
          replacementTokenId
        );
        // Guard against an interleaving where a concurrent loser ran updateMany before our insertOne
        const parentState = await dbManager.refreshTokens().findOne({ token_id: tokenDoc.token_id });
        if (parentState?.reuse_detected_at) {
          await dbManager.refreshTokens().updateMany(
            { family_id: tokenDoc.family_id, revoked_at: null },
            { $set: { revoked_at: new Date() } }
          );
          clearRefreshCookie(res, config);
          return res.status(401).json({ detail: "Refresh token reuse detected. Session family revoked." });
        }
        return res.json({
          user: serializeUser(user),
          ...publicSessionFields(newSession),
        });
      } catch {
        clearRefreshCookie(res, config);
        return res.status(500).json({ detail: "Token refresh failed." });
      }
    } catch {
      return res.status(500).json({ detail: "Token refresh failed." });
    }
  });

  // 4. POST /auth/logout
  app.post("/auth/logout", validateCsrfOrigin, async (req, res) => {
    try {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (rawToken && dbManager.connected) {
        const tokenHash = hashRefreshToken(rawToken);
        const tokenDoc = await dbManager.refreshTokens().findOne({ token_hash: tokenHash });
        if (tokenDoc) {
          await dbManager.refreshTokens().updateMany(
            { family_id: tokenDoc.family_id, revoked_at: null },
            { $set: { revoked_at: new Date() } }
          );
        }
      }
      clearRefreshCookie(res, config);
      return res.json({ logged_out: true });
    } catch {
      clearRefreshCookie(res, config);
      return res.json({ logged_out: true });
    }
  });

  // 5. GET /auth/me
  app.get("/auth/me", authenticateUser, (req, res) => {
    res.json({ user: serializeUser(req.authUser) });
  });

  // 6. POST /auth/change-password
  app.post("/auth/change-password", authLimiter, authenticateUser, async (req, res) => {
    try {
      const currentPassword = req.body?.current_password;
      const newPassword = req.body?.new_password;
      if (typeof currentPassword !== "string") {
        return res.status(422).json({ detail: "current_password is required." });
      }
      const ok = await verifyPassword(currentPassword, req.authUser.password_hash);
      if (!ok) {
        return res.status(401).json({ detail: "Current password is incorrect." });
      }
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) {
        return res.status(422).json({ detail: pwErr });
      }

      const now = new Date();
      await dbManager.users().updateOne(
        { user_id: req.authUser.user_id },
        {
          $set: {
            password_hash: await hashPassword(newPassword),
            updated_at: now,
          },
          $inc: { token_version: 1 },
        }
      );
      await dbManager.refreshTokens().updateMany(
        { user_id: req.authUser.user_id, revoked_at: null },
        { $set: { revoked_at: now } }
      );
      clearRefreshCookie(res, config);
      return res.json({ changed: true, message: "Password updated. All active sessions revoked." });
    } catch {
      return res.status(500).json({ detail: "Password update failed." });
    }
  });

  // 7. Admin: List users
  app.get("/admin/users", authenticateUser, requireAdmin, async (req, res) => {
    try {
      const rawLimit = Number(req.query.limit ?? 20);
      const rawOffset = Number(req.query.offset ?? 0);
      if (!Number.isFinite(rawLimit) || !Number.isFinite(rawOffset)) {
        return res.status(400).json({ detail: "limit and offset must be valid numbers." });
      }
      const limit = Math.min(Math.max(1, Math.trunc(rawLimit)), 100);
      const offset = Math.max(0, Math.trunc(rawOffset));
      const search = String(req.query.search || "").trim().slice(0, 80);
      const roleFilter = String(req.query.role || "").trim();
      const statusFilter = String(req.query.status || "").trim();

      const query = {};
      if (roleFilter) {
        if (!["user", "admin"].includes(roleFilter)) {
          return res.status(400).json({ detail: "Invalid role filter." });
        }
        query.role = roleFilter;
      }
      if (statusFilter) {
        if (!["active", "disabled", "locked"].includes(statusFilter)) {
          return res.status(400).json({ detail: "Invalid status filter." });
        }
        query.status = statusFilter;
      }
      if (search) {
        const rx = { $regex: escapeRegex(search), $options: "i" };
        query.$or = [{ email: rx }, { display_name: rx }, { user_id: rx }];
      }

      const total = await dbManager.users().countDocuments(query);
      const rows = await dbManager
        .users()
        .find(query)
        .sort({ created_at: -1 })
        .skip(offset)
        .limit(limit)
        .toArray();

      return res.json({
        total,
        limit,
        offset,
        items: rows.map(serializeUser),
      });
    } catch {
      return res.status(500).json({ detail: "Failed to list users." });
    }
  });

  // 8. Admin: Update user role
  app.patch("/admin/users/:id/role", authenticateUser, requireAdmin, async (req, res) => {
    try {
      const targetId = String(req.params.id || "").trim();
      if (!SAFE_USER_ID_REGEX.test(targetId)) {
        return res.status(400).json({ detail: "Invalid user_id format." });
      }
      const nextRole = String(req.body?.role || "").trim();
      if (!["user", "admin"].includes(nextRole)) {
        return res.status(422).json({ detail: "Role must be 'user' or 'admin'." });
      }
      if (targetId === req.authUser.user_id && nextRole !== "admin") {
        return res.status(400).json({ detail: "Administrators cannot demote their own account." });
      }

      const target = await dbManager.users().findOne({ user_id: targetId });
      if (!target) {
        return res.status(404).json({ detail: "User not found." });
      }

      const now = new Date();
      await dbManager.users().updateOne(
        { user_id: targetId },
        { $set: { role: nextRole, updated_at: now }, $inc: { token_version: 1 } }
      );
      await dbManager.refreshTokens().updateMany(
        { user_id: targetId, revoked_at: null },
        { $set: { revoked_at: now } }
      );
      const updated = await dbManager.users().findOne({ user_id: targetId });
      return res.json({ user: serializeUser(updated) });
    } catch {
      return res.status(500).json({ detail: "Failed to update user role." });
    }
  });

  // 9. Admin: Update user status
  app.patch("/admin/users/:id/status", authenticateUser, requireAdmin, async (req, res) => {
    try {
      const targetId = String(req.params.id || "").trim();
      if (!SAFE_USER_ID_REGEX.test(targetId)) {
        return res.status(400).json({ detail: "Invalid user_id format." });
      }
      const nextStatus = String(req.body?.status || "").trim();
      if (!["active", "disabled"].includes(nextStatus)) {
        return res.status(422).json({ detail: "Status must be 'active' or 'disabled'." });
      }
      if (targetId === req.authUser.user_id && nextStatus !== "active") {
        return res.status(400).json({ detail: "Administrators cannot disable their own account." });
      }

      const target = await dbManager.users().findOne({ user_id: targetId });
      if (!target) {
        return res.status(404).json({ detail: "User not found." });
      }

      const now = new Date();
      await dbManager.users().updateOne(
        { user_id: targetId },
        {
          $set: { status: nextStatus, failed_login_attempts: 0, locked_until: null, updated_at: now },
          $inc: { token_version: 1 },
        }
      );
      if (nextStatus !== "active") {
        await dbManager.refreshTokens().updateMany(
          { user_id: targetId, revoked_at: null },
          { $set: { revoked_at: now } }
        );
      }
      const updated = await dbManager.users().findOne({ user_id: targetId });
      return res.json({ user: serializeUser(updated) });
    } catch {
      return res.status(500).json({ detail: "Failed to update account status." });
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
