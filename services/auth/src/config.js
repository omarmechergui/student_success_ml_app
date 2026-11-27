import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_ROOT = path.resolve(__dirname, "..");
const EPHEMERAL_DEV_JWT_SECRET = crypto.randomBytes(32).toString("hex");

export function loadAuthConfig(overrides = {}) {
  if (overrides.loadEnv !== false) {
    dotenv.config({ path: path.join(SERVICE_ROOT, ".env"), override: false });
  }

  const nodeEnv = String(overrides.nodeEnv ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  const rawJwtSecret = String(overrides.jwtAccessSecret ?? process.env.JWT_ACCESS_SECRET ?? "").trim();
  const rawInternalSecret = String(overrides.internalServiceSecret ?? process.env.INTERNAL_SERVICE_SECRET ?? "").trim();

  if (nodeEnv === "production") {
    if (rawJwtSecret.length < 32 || rawJwtSecret.includes("dev-insecure")) {
      throw new Error("Security configuration error: JWT_ACCESS_SECRET must be >= 32 chars in production.");
    }
    if (rawInternalSecret.length < 16) {
      throw new Error("Security configuration error: INTERNAL_SERVICE_SECRET must be >= 16 chars in production.");
    }
  }

  const jwtAccessSecret = rawJwtSecret || EPHEMERAL_DEV_JWT_SECRET;
  const cookieSecureRaw = overrides.cookieSecure ?? process.env.COOKIE_SECURE;
  const cookieSecure =
    cookieSecureRaw !== undefined
      ? String(cookieSecureRaw).toLowerCase() === "true"
      : nodeEnv === "production";

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.AUTH_PORT ?? 4001),
    host: String(overrides.host ?? process.env.AUTH_HOST ?? "127.0.0.1"),
    mongoUri: String(overrides.mongoUri ?? process.env.MONGODB_URI ?? "").trim(),
    databaseName: String(overrides.databaseName ?? process.env.MONGODB_DATABASE ?? "student_success_predictor").trim(),
    serverSelectionTimeoutMs: Number(
      overrides.serverSelectionTimeoutMs ?? process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS ?? 3000
    ),
    jwtAccessSecret,
    jwtIssuer: String(overrides.jwtIssuer ?? process.env.JWT_ISSUER ?? "student-success-auth"),
    jwtAudience: String(overrides.jwtAudience ?? process.env.JWT_AUDIENCE ?? "student-success-api"),
    accessTokenTtlSeconds: Number(overrides.accessTokenTtlSeconds ?? process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
    refreshTokenTtlDays: Number(overrides.refreshTokenTtlDays ?? process.env.REFRESH_TOKEN_TTL_DAYS ?? 14),
    internalServiceSecret: rawInternalSecret,
    cookieSecure,
    cookieSameSite: String(overrides.cookieSameSite ?? process.env.COOKIE_SAMESITE ?? "lax").toLowerCase(),
    corsAllowedOrigins: String(
      overrides.corsAllowedOrigins ??
        process.env.CORS_ALLOWED_ORIGINS ??
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080"
    )
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    enableRateLimit: overrides.enableRateLimit ?? true,
  };
}
