import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_ROOT = path.resolve(__dirname, "..");

export function loadHistoryConfig(overrides = {}) {
  if (overrides.loadEnv !== false) {
    dotenv.config({ path: path.join(SERVICE_ROOT, ".env"), override: false });
  }
  const nodeEnv = String(overrides.nodeEnv ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  const rawInternalSecret = String(
    overrides.internalServiceSecret ?? process.env.INTERNAL_SERVICE_SECRET ?? ""
  ).trim();

  if (nodeEnv === "production" && rawInternalSecret.length < 16) {
    throw new Error("Security configuration error: INTERNAL_SERVICE_SECRET must be >= 16 chars in production.");
  }

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.HISTORY_PORT ?? 4002),
    host: String(overrides.host ?? process.env.HISTORY_HOST ?? "127.0.0.1"),
    mongoUri: String(overrides.mongoUri ?? process.env.MONGODB_URI ?? "").trim(),
    databaseName: String(overrides.databaseName ?? process.env.MONGODB_DATABASE ?? "student_success_predictor").trim(),
    serverSelectionTimeoutMs: Number(
      overrides.serverSelectionTimeoutMs ?? process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS ?? 3000
    ),
    internalServiceSecret: rawInternalSecret,
  };
}
