import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_ROOT = path.resolve(__dirname, "..");
const EPHEMERAL_DEV_JWT_SECRET = crypto.randomBytes(32).toString("hex");

function isPlaceholderSecret(val) {
  const lower = String(val || "").toLowerCase();
  return (
    lower.includes("change-me") ||
    lower.includes("dev-insecure") ||
    lower.includes("dev-only") ||
    lower.includes("placeholder")
  );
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

function isValidHttpUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function loadGatewayConfig(overrides = {}) {
  if (overrides.loadEnv !== false) {
    dotenv.config({ path: path.join(SERVICE_ROOT, ".env"), override: false, quiet: true });
  }
  const nodeEnv = String(overrides.nodeEnv ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  const rawJwtSecret = String(overrides.jwtAccessSecret ?? process.env.JWT_ACCESS_SECRET ?? "").trim();
  const rawInternalSecret = String(overrides.internalServiceSecret ?? process.env.INTERNAL_SERVICE_SECRET ?? "").trim();
  const corsOrigins = String(
    overrides.corsOrigins ??
      process.env.CORS_ORIGINS ??
      "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const authServiceUrl = String(overrides.authServiceUrl ?? process.env.AUTH_SERVICE_URL ?? "http://127.0.0.1:4001").replace(/\/$/, "");
  const mlServiceUrl = String(overrides.mlServiceUrl ?? process.env.ML_SERVICE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
  const historyServiceUrl = String(overrides.historyServiceUrl ?? process.env.HISTORY_SERVICE_URL ?? "http://127.0.0.1:4002").replace(/\/$/, "");

  if (nodeEnv === "production") {
    if (rawJwtSecret.length < 32 || isPlaceholderSecret(rawJwtSecret)) {
      throw new Error("Security configuration error: JWT_ACCESS_SECRET must be >= 32 chars and non-placeholder in production.");
    }
    if (rawInternalSecret.length < 16 || isPlaceholderSecret(rawInternalSecret)) {
      throw new Error("Security configuration error: INTERNAL_SERVICE_SECRET must be >= 16 chars and non-placeholder in production.");
    }
    if (corsOrigins.length === 0 || corsOrigins.includes("*")) {
      throw new Error("Security configuration error: Explicit CORS_ORIGINS required in production (wildcards disallowed).");
    }
    for (const [label, url] of [
      ["AUTH_SERVICE_URL", authServiceUrl],
      ["ML_SERVICE_URL", mlServiceUrl],
      ["HISTORY_SERVICE_URL", historyServiceUrl],
    ]) {
      if (!isValidHttpUrl(url)) {
        throw new Error(`Security configuration error: Invalid ${label}.`);
      }
    }
  }

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.GATEWAY_PORT ?? 8080),
    host: String(overrides.host ?? process.env.GATEWAY_HOST ?? "127.0.0.1"),
    corsOrigins,
    authServiceUrl,
    mlServiceUrl,
    historyServiceUrl,
    jwtAccessSecret: rawJwtSecret || EPHEMERAL_DEV_JWT_SECRET,
    jwtIssuer: String(overrides.jwtIssuer ?? process.env.JWT_ISSUER ?? "student-success-auth"),
    jwtAudience: String(overrides.jwtAudience ?? process.env.JWT_AUDIENCE ?? "student-success-api"),
    internalServiceSecret: rawInternalSecret,
    downstreamTimeoutMs: Number(overrides.downstreamTimeoutMs ?? process.env.DOWNSTREAM_TIMEOUT_MS ?? 5000),
    historySaveTimeoutMs: Number(overrides.historySaveTimeoutMs ?? process.env.HISTORY_SAVE_TIMEOUT_MS ?? 2500),
    trustProxy: parseTrustProxy(overrides.trustProxy ?? process.env.TRUST_PROXY),
    enableRateLimit: overrides.enableRateLimit ?? true,
    enableAccessLog: overrides.enableAccessLog ?? (nodeEnv === "production"),
  };
}
