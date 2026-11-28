const API_BASE_URL = (import.meta.env?.VITE_API_URL || "http://127.0.0.1:8080").replace(/\/$/, "");

let tokenProvider = () => null;
let refreshHandler = null;

export function configureApiAuth({ getAccessToken, onUnauthorizedRefresh }) {
  tokenProvider = typeof getAccessToken === "function" ? getAccessToken : () => null;
  refreshHandler = typeof onUnauthorizedRefresh === "function" ? onUnauthorizedRefresh : null;
}

async function rawFetch(path, options = {}, { overrideToken = undefined, omitAuthHeader = false } = {}) {
  const url = `${API_BASE_URL}${path}`;
  const token = omitAuthHeader
    ? null
    : overrideToken !== undefined
    ? overrideToken
    : tokenProvider();
  const headers = {
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
    ...(options.headers || {}),
  };
  if (omitAuthHeader) {
    delete headers.Authorization;
    delete headers.authorization;
  } else if (token && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(url, {
      credentials: "include",
      ...options,
      headers,
    });
  } catch (networkErr) {
    throw new Error(
      `Cannot connect to API Gateway at ${API_BASE_URL}. Make sure services are running. (${networkErr.message})`
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  return { response, data };
}

async function request(path, options = {}, { skipAutoRefresh = false, omitAuthHeader = false } = {}) {
  let { response, data } = await rawFetch(path, options, { omitAuthHeader });

  if (response.status === 401 && !skipAutoRefresh && !omitAuthHeader && refreshHandler) {
    const newToken = await refreshHandler();
    if (newToken) {
      ({ response, data } = await rawFetch(path, options, { overrideToken: newToken }));
    }
  }

  if (!response.ok) {
    const detail = data?.detail || data?.message || `Request failed with status ${response.status}`;
    const err = new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    err.status = response.status;
    throw err;
  }

  return data;
}

export const api = {
  baseUrl: API_BASE_URL,
  getHealth: () => request("/api/health", {}, { skipAutoRefresh: true }),
  getDatabaseStatus: ({ reconnect = false } = {}) =>
    request(reconnect ? "/api/database/status?reconnect=true" : "/api/database/status"),
  getDashboard: () => request("/api/dashboard"),
  getDatasetOverview: () => request("/api/dataset/overview"),
  getDatasetPreview: ({ outcome = "All", search = "", limit = 25, offset = 0 } = {}) => {
    const params = new URLSearchParams({
      outcome,
      search,
      limit: String(limit),
      offset: String(offset),
    });
    return request(`/api/dataset/preview?${params.toString()}`);
  },
  getModelComparison: () => request("/api/models/comparison"),
  getModelMetrics: () => request("/api/models/metrics"),
  getModelEvaluation: (modelName, threshold = null) => {
    const encoded = encodeURIComponent(modelName);
    const qs = threshold !== null ? `?threshold=${encodeURIComponent(threshold)}` : "";
    return request(`/api/models/${encoded}/evaluation${qs}`);
  },
  getFeatures: (mode = "early") => request(`/api/features?mode=${encodeURIComponent(mode)}`),
  predictStudent: (payload) =>
    request("/api/predict", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getPredictionStats: () => request("/api/predictions/stats"),
  getPredictionHistory: ({
    limit = 20,
    offset = 0,
    sortBy = "created_at",
    sortOrder = "desc",
    search = "",
    modelName = "",
    mode = "",
    predictedClass = "",
    dateFrom = "",
    dateTo = "",
    userId = "",
    ownerType = "",
  } = {}) => {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      sort_by: sortBy,
      sort_order: sortOrder,
    });
    if (search) params.set("search", search);
    if (modelName) params.set("model_name", modelName);
    if (mode) params.set("mode", mode);
    if (predictedClass !== "" && predictedClass !== null && predictedClass !== undefined) {
      params.set("predicted_class", String(predictedClass));
    }
    if (dateFrom) params.set("date_from", dateFrom);
    if (dateTo) params.set("date_to", dateTo);
    if (userId) params.set("user_id", userId);
    if (ownerType) params.set("owner_type", ownerType);
    return request(`/api/predictions/history?${params.toString()}`);
  },
  getPredictionDetail: (predictionId) =>
    request(`/api/predictions/history/${encodeURIComponent(predictionId)}`),
  deletePrediction: (predictionId) =>
    request(`/api/predictions/history/${encodeURIComponent(predictionId)}`, {
      method: "DELETE",
    }),
  getFeatureImportance: (modelName) =>
    request(`/api/feature-importance/${encodeURIComponent(modelName)}`),
  getConcepts: () => request("/api/concepts"),

  // Auth & Admin endpoints
  register: (payload) =>
    request(
      "/api/auth/register",
      { method: "POST", body: JSON.stringify(payload) },
      { skipAutoRefresh: true, omitAuthHeader: true }
    ),
  login: (payload) =>
    request(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify(payload) },
      { skipAutoRefresh: true, omitAuthHeader: true }
    ),
  refreshSession: () =>
    request(
      "/api/auth/refresh",
      { method: "POST", body: JSON.stringify({}) },
      { skipAutoRefresh: true, omitAuthHeader: true }
    ),
  logout: () =>
    request(
      "/api/auth/logout",
      { method: "POST", body: JSON.stringify({}) },
      { skipAutoRefresh: true, omitAuthHeader: true }
    ),
  getMe: () => request("/api/auth/me"),
  changePassword: (payload) =>
    request("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getAdminSystemHealth: () => request("/api/admin/system-health"),
  getAdminUsers: ({ limit = 20, offset = 0, search = "", role = "", status = "" } = {}) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) params.set("search", search);
    if (role) params.set("role", role);
    if (status) params.set("status", status);
    return request(`/api/admin/users?${params.toString()}`);
  },
  updateAdminUserRole: (userId, role) =>
    request(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),
  updateAdminUserStatus: (userId, status) =>
    request(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
};
