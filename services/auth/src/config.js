import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_ROOT = path.resolve(__dirname, "..");
const EPHEMERAL_DEV_JWT_SECRET = crypto.randomBytes(32).toString("hex");

const SAFE_DB_NAME_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

function isPlaceholderSecret(val) {
  const lower = String(val || "").toLowerCase();
  return (
    lower.includes("change-me") ||
    lower.includes("dev-insecure") ||
    lower.includes("dev-only") ||
    lower.includes("placeholder")
  );
}

function isLocalhostMongoUri(uri) {
  return /(?:\/\/|@|,)(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|\?|,|$)/i.test(String(uri || ""));
}

function parseTrustProxy(raw) {
  if (raw === undefined || raw === null || raw === "") return false;
  if (typeof raw === "boolean" || typeof raw === "number") return raw;
  const s = String(raw).trim().toLowerCase();
  if (s === "true") return true;
  if (s === "false") return false;
  const n = Number(s);
  if (Number.isInteger(n) && n >= 0) return n;
  return String(raw).trim();
}

export function loadAuthConfig(overrides = {}) {
  if (overrides.loadEnv !== false) {
    dotenv.config({ path: path.join(SERVICE_ROOT, ".env"), override: false, quiet: true });
  }

  const nodeEnv = String(overrides.nodeEnv ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  const rawJwtSecret = String(overrides.jwtAccessSecret ?? process.env.JWT_ACCESS_SECRET ?? "").trim();
  const rawInternalSecret = String(overrides.internalServiceSecret ?? process.env.INTERNAL_SERVICE_SECRET ?? "").trim();
  const mongoUri = String(
    overrides.mongoUri ?? (process.env.MONGODB_URI || process.env.DATABASE_URL || "")
  ).trim();
  const databaseName = String(overrides.databaseName ?? process.env.MONGODB_DATABASE ?? "student_success_predictor").trim();
  if (!SAFE_DB_NAME_REGEX.test(databaseName)) {
    throw new Error("Security configuration error: Invalid MONGODB_DATABASE name.");
  }

  const cookieSecureRaw = overrides.cookieSecure ?? process.env.COOKIE_SECURE;
  const cookieSecure =
    cookieSecureRaw !== undefined
      ? String(cookieSecureRaw).toLowerCase() === "true"
      : nodeEnv === "production";
  const cookieSameSite = String(overrides.cookieSameSite ?? process.env.COOKIE_SAMESITE ?? "lax").trim().toLowerCase();
  const corsAllowedOrigins = String(
    overrides.corsAllowedOrigins ??
      process.env.CORS_ALLOWED_ORIGINS ??
      "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (nodeEnv === "production") {
    if (rawJwtSecret.length < 32 || isPlaceholderSecret(rawJwtSecret)) {
      throw new Error("Security configuration error: JWT_ACCESS_SECRET must be >= 32 chars and non-placeholder in production.");
    }
    if (rawInternalSecret.length < 16 || isPlaceholderSecret(rawInternalSecret)) {
      throw new Error("Security configuration error: INTERNAL_SERVICE_SECRET must be >= 16 chars and non-placeholder in production.");
    }
    if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
      throw new Error("Security configuration error: Valid MONGODB_URI is required in production.");
    }
    if (isLocalhostMongoUri(mongoUri)) {
      throw new Error("Security configuration error: Localhost MONGODB_URI is disallowed in production.");
    }
    if (!cookieSecure) {
      throw new Error("Security configuration error: COOKIE_SECURE must be true in production.");
    }
    if (!["lax", "strict", "none"].includes(cookieSameSite)) {
      throw new Error("Security configuration error: COOKIE_SAMESITE must be lax, strict, or none.");
    }
    if (corsAllowedOrigins.length === 0 || corsAllowedOrigins.includes("*")) {
      throw new Error("Security configuration error: Explicit CORS_ALLOWED_ORIGINS required in production (wildcards disallowed).");
    }
  }

  if (cookieSameSite === "none" && !cookieSecure) {
    throw new Error("Security configuration error: COOKIE_SAMESITE=none requires COOKIE_SECURE=true.");
  }

  const jwtAccessSecret = rawJwtSecret || EPHEMERAL_DEV_JWT_SECRET;

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.AUTH_PORT ?? 4001),
    host: String(overrides.host ?? process.env.AUTH_HOST ?? "127.0.0.1"),
    mongoUri,
    databaseName,
    serverSelectionTimeoutMs: Number(
      overrides.serverSelectionTimeoutMs ?? process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS ?? 8000
    ),
    jwtAccessSecret,
    jwtIssuer: String(overrides.jwtIssuer ?? process.env.JWT_ISSUER ?? "student-success-auth"),
    jwtAudience: String(overrides.jwtAudience ?? process.env.JWT_AUDIENCE ?? "student-success-api"),
    accessTokenTtlSeconds: Number(overrides.accessTokenTtlSeconds ?? process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
    refreshTokenTtlDays: Number(overrides.refreshTokenTtlDays ?? process.env.REFRESH_TOKEN_TTL_DAYS ?? 14),
    internalServiceSecret: rawInternalSecret,
    cookieSecure,
    cookieSameSite,
    corsAllowedOrigins,
    trustProxy: parseTrustProxy(overrides.trustProxy ?? process.env.TRUST_PROXY),
    enableRateLimit: overrides.enableRateLimit ?? true,
    enableAccessLog: overrides.enableAccessLog ?? (nodeEnv === "production"),
  };
}
