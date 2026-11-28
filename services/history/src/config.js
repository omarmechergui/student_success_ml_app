import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_ROOT = path.resolve(__dirname, "..");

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

export function loadHistoryConfig(overrides = {}) {
  if (overrides.loadEnv !== false) {
    dotenv.config({ path: path.join(SERVICE_ROOT, ".env"), override: false, quiet: true });
  }
  const nodeEnv = String(overrides.nodeEnv ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  const rawInternalSecret = String(
    overrides.internalServiceSecret ?? process.env.INTERNAL_SERVICE_SECRET ?? ""
  ).trim();
  const mongoUri = String(
    overrides.mongoUri ?? (process.env.MONGODB_URI || process.env.DATABASE_URL || "")
  ).trim();
  const databaseName = String(overrides.databaseName ?? process.env.MONGODB_DATABASE ?? "student_success_predictor").trim();
  if (!SAFE_DB_NAME_REGEX.test(databaseName)) {
    throw new Error("Security configuration error: Invalid MONGODB_DATABASE name.");
  }

  if (nodeEnv === "production") {
    if (rawInternalSecret.length < 16 || isPlaceholderSecret(rawInternalSecret)) {
      throw new Error("Security configuration error: INTERNAL_SERVICE_SECRET must be >= 16 chars and non-placeholder in production.");
    }
    if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
      throw new Error("Security configuration error: Valid MONGODB_URI is required in production.");
    }
    if (isLocalhostMongoUri(mongoUri)) {
      throw new Error("Security configuration error: Localhost MONGODB_URI is disallowed in production.");
    }
  }

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.HISTORY_PORT ?? 4002),
    host: String(overrides.host ?? process.env.HISTORY_HOST ?? "127.0.0.1"),
    mongoUri,
    databaseName,
    serverSelectionTimeoutMs: Number(
      overrides.serverSelectionTimeoutMs ?? process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS ?? 8000
    ),
    internalServiceSecret: rawInternalSecret,
    enableAccessLog: overrides.enableAccessLog ?? (nodeEnv === "production"),
  };
}
