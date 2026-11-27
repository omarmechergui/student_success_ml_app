import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_ROOT = path.resolve(__dirname, "..");
const EPHEMERAL_DEV_JWT_SECRET = crypto.randomBytes(32).toString("hex");

export function loadGatewayConfig(overrides = {}) {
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

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.GATEWAY_PORT ?? 8080),
    host: String(overrides.host ?? process.env.GATEWAY_HOST ?? "127.0.0.1"),
    corsOrigins: String(
      overrides.corsOrigins ??
        process.env.CORS_ORIGINS ??
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
    )
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    authServiceUrl: String(overrides.authServiceUrl ?? process.env.AUTH_SERVICE_URL ?? "http://127.0.0.1:4001").replace(/\/$/, ""),
    mlServiceUrl: String(overrides.mlServiceUrl ?? process.env.ML_SERVICE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, ""),
    historyServiceUrl: String(overrides.historyServiceUrl ?? process.env.HISTORY_SERVICE_URL ?? "http://127.0.0.1:4002").replace(/\/$/, ""),
    jwtAccessSecret: rawJwtSecret || EPHEMERAL_DEV_JWT_SECRET,
    jwtIssuer: String(overrides.jwtIssuer ?? process.env.JWT_ISSUER ?? "student-success-auth"),
    jwtAudience: String(overrides.jwtAudience ?? process.env.JWT_AUDIENCE ?? "student-success-api"),
    internalServiceSecret: rawInternalSecret,
    downstreamTimeoutMs: Number(overrides.downstreamTimeoutMs ?? process.env.DOWNSTREAM_TIMEOUT_MS ?? 5000),
    historySaveTimeoutMs: Number(overrides.historySaveTimeoutMs ?? process.env.HISTORY_SAVE_TIMEOUT_MS ?? 2500),
    enableRateLimit: overrides.enableRateLimit ?? true,
  };
}
