import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../services/api";
import { ErrorState, LoadingState } from "../components/StateViews";

const MODEL_OPTIONS = [
  "Random Forest",
  "Decision Tree",
  "Logistic Regression",
  "K-Nearest Neighbors (KNN)",
  "Mid-Term Logistic Regression",
];

export default function FeatureImportancePage() {
  const [selectedModel, setSelectedModel] = useState("Random Forest");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getFeatureImportance(selectedModel);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedModel]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState message="Computing real feature importance from backend..." />;
  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!data) return null;

  const chartData = data.features.map((f) => ({
    name: `${f.label} (${f.feature})`,
    importance: f.importance,
    std: f.std,
  }));

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Feature Importance Analysis</h2>
          <p className="text-xs text-slate-500 mt-0.5">{data.native_method}</p>
        </div>
        <select
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
        >
          {MODEL_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {!data.supported_native && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <strong>No Native Feature Weights:</strong> K-Nearest Neighbors does not learn internal feature weights or
            split thresholds. Instead of fabricating coefficients, the chart below shows real{" "}
            <strong>Permutation Importance</strong> measured on the held-out test split.
          </div>
        </div>
      )}

      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 flex items-start gap-3">
        <Info className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
        <p className="text-xs text-slate-700 leading-relaxed">
          <strong>Methodology:</strong> {data.methodology}
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-4">
          Top Features by ROC-AUC Permutation Importance ({data.model})
        </h3>
        <div className="h-96">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis type="number" tick={{ fontSize: 11, fill: "#334155" }} />
              <YAxis dataKey="name" type="category" width={210} tick={{ fontSize: 11, fill: "#334155" }} />
              <Tooltip formatter={(val, _n, p) => [`${val} (±${p?.payload?.std ?? 0})`, "ROC-AUC Drop"]} />
              <Bar dataKey="importance" fill="#2563eb" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
