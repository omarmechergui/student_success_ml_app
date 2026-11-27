const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

async function request(path, options = {}) {
  const url = `${API_BASE_URL}${path}`;
  let response;
  try {
    response = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch (networkErr) {
    throw new Error(
      `Cannot connect to backend API at ${API_BASE_URL}. Make sure FastAPI is running. (${networkErr.message})`
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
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
  getHealth: () => request("/api/health"),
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
};
