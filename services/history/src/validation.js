import { ObjectId } from "mongodb";

export const PREDICTION_ID_REGEX = /^pred_[0-9a-f]{32}$/;
export const ALLOWED_SORT_FIELDS = new Set([
  "created_at",
  "prob_failure",
  "prob_success",
  "predicted_class",
  "model_name",
  "mode",
]);

export class ValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SAFE_FEATURE_KEY_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_FEATURE_KEYS = 40;
const MAX_STRING_FEATURE_LEN = 128;

export function validateFeaturesPayload(features) {
  if (!features || typeof features !== "object" || Array.isArray(features)) {
    throw new ValidationError("Features must be a non-empty flat dictionary.", 422);
  }
  const ownKeys = Object.getOwnPropertyNames(features);
  if (ownKeys.length === 0 || ownKeys.length > MAX_FEATURE_KEYS) {
    throw new ValidationError(`Features must contain between 1 and ${MAX_FEATURE_KEYS} keys.`, 422);
  }
  const cleaned = {};
  for (const k of ownKeys) {
    if (
      FORBIDDEN_OBJECT_KEYS.has(k) ||
      !SAFE_FEATURE_KEY_REGEX.test(k) ||
      k.startsWith("$") ||
      k.includes(".") ||
      k.includes("\0")
    ) {
      throw new ValidationError(`Invalid feature key '${k}'.`, 422);
    }
    const v = features[k];
    if (v !== null && !["string", "number", "boolean"].includes(typeof v)) {
      throw new ValidationError(`Invalid non-scalar value for feature '${k}'.`, 422);
    }
    if (typeof v === "string" && v.length > MAX_STRING_FEATURE_LEN) {
      throw new ValidationError(`Feature '${k}' string exceeds maximum length.`, 422);
    }
    if (typeof v === "number" && !Number.isFinite(v)) {
      throw new ValidationError(`Feature '${k}' must be a finite number.`, 422);
    }
    cleaned[k] = v;
  }
  return cleaned;
}

export function parsePredictionIdentifier(rawId) {
  if (typeof rawId !== "string") {
    throw new ValidationError("Prediction ID must be a string.", 400);
  }
  const candidate = rawId.trim();
  if (!candidate || candidate.length > 64 || /[\s${}./\\]/.test(candidate)) {
    throw new ValidationError("Invalid prediction identifier.", 400);
  }
  if (PREDICTION_ID_REGEX.test(candidate)) {
    return { prediction_id: candidate };
  }
  if (ObjectId.isValid(candidate)) {
    return { _id: new ObjectId(candidate) };
  }
  throw new ValidationError(
    "Invalid prediction identifier. Expected pred_<32hex> or 24-character ObjectId.",
    400
  );
}

export function parseIsoDatetime(raw, endOfDay = false) {
  const val = String(raw || "").trim();
  if (!val) {
    throw new ValidationError("Date filter cannot be empty.", 400);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
    const dt = new Date(`${val}${suffix}`);
    if (Number.isNaN(dt.getTime())) {
      throw new ValidationError(`Invalid date '${raw}'.`, 400);
    }
    return dt;
  }
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) {
    throw new ValidationError(`Invalid date '${raw}'. Use YYYY-MM-DD or ISO-8601.`, 400);
  }
  return dt;
}

export function formatUtcIso(dt) {
  const d = dt instanceof Date ? dt : new Date(dt || Date.now());
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function serializePredictionDoc(doc, includeFeatures = true) {
  if (!doc) return null;
  const safeOid = doc._id ? String(doc._id) : null;
  const mode = String(doc.mode || "early");
  const out = {
    id: safeOid,
    prediction_id: String(doc.prediction_id || safeOid || ""),
    user_id: doc.user_id ?? null,
    owner_type: String(doc.owner_type || (doc.user_id ? "user" : "legacy_unassigned")),
    mode,
    prediction_type: String(
      doc.prediction_type || (mode === "midterm" ? "Mid-Term Prediction" : "Early Prediction")
    ),
    model_name: String(doc.model_name || ""),
    model_version: String(doc.model_version || "unknown"),
    artifact_id: doc.artifact_id ?? null,
    predicted_class: Number(doc.predicted_class ?? 0),
    predicted_label: String(doc.predicted_label || ""),
    prob_success: Number(doc.prob_success ?? 0),
    prob_failure: Number(doc.prob_failure ?? 0),
    threshold_used: Number(doc.threshold_used ?? 0.5),
    reasons: Array.isArray(doc.reasons) ? doc.reasons.map(String) : [],
    created_at: formatUtcIso(doc.created_at),
  };
  if (includeFeatures) {
    out.features = doc.features && typeof doc.features === "object" ? { ...doc.features } : {};
  }
  return out;
}
