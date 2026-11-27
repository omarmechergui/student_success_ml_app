import { useCallback, useEffect, useState } from "react";
import { Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../services/api";
import { ErrorState, LoadingState } from "../components/StateViews";

export default function ModelComparisonPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getModelComparison();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState message="Loading model comparison..." />;
  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!data) return null;

  const { split, models } = data;

  const chartData = models.map((m) => ({
    name: m.model.replace("K-Nearest Neighbors (KNN)", "KNN"),
    Accuracy: Number((m.accuracy * 100).toFixed(1)),
    Precision: Number((m.precision * 100).toFixed(1)),
    Recall: Number((m.recall * 100).toFixed(1)),
    "F1-score": Number((m.f1_score * 100).toFixed(1)),
    "Failure Recall": Number((m.failure_recall * 100).toFixed(1)),
    "ROC-AUC": m.roc_auc !== null ? Number((m.roc_auc * 100).toFixed(1)) : 0,
  }));

  return (
    <div className="space-y-6">
      {/* Context Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Early Prediction Model Comparison</h2>
            <p className="mt-1 text-sm text-slate-600">
              Evaluated on the stratified {Math.round(split.test_size * 100)}% test split ({split.test_samples} unseen students;
              trained on {split.train_samples} students; {split.features_count} early features; {split.excluded_columns.join(", ")} excluded).
            </p>
          </div>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
            Default 0.50 Cutoff Comparison
          </span>
        </div>
      </div>

      {/* Grouped Bar Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-4">Metrics Comparison Chart (%)</h3>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#334155" }} />
              <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: "#334155" }} />
              <Tooltip formatter={(val) => `${val}%`} />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              <Bar dataKey="Accuracy" fill="#2563eb" radius={[4, 4, 0, 0]} />
              <Bar dataKey="F1-score" fill="#16a34a" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Failure Recall" fill="#ea580c" radius={[4, 4, 0, 0]} />
              <Bar dataKey="ROC-AUC" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Metrics Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">Detailed Metrics Table</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Model</th>
                <th className="px-4 py-3">Accuracy</th>
                <th className="px-4 py-3">Precision</th>
                <th className="px-4 py-3">Recall</th>
                <th className="px-4 py-3">F1-score</th>
                <th className="px-4 py-3 text-amber-700">Failure Recall (0)</th>
                <th className="px-4 py-3">ROC-AUC</th>
                <th className="px-4 py-3">Scaling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {models.map((m) => (
                <tr key={m.model} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">{m.model}</td>
                  <td className="px-4 py-3">{(m.accuracy * 100).toFixed(1)}%</td>
                  <td className="px-4 py-3">{(m.precision * 100).toFixed(1)}%</td>
                  <td className="px-4 py-3">{(m.recall * 100).toFixed(1)}%</td>
                  <td className="px-4 py-3 font-medium">{m.f1_score.toFixed(3)}</td>
                  <td className="px-4 py-3 font-semibold text-amber-700">
                    {(m.failure_recall * 100).toFixed(1)}%
                  </td>
                  <td className="px-4 py-3">{m.roc_auc !== null ? m.roc_auc.toFixed(3) : "N/A"}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {m.scale_numeric ? "StandardScaler" : "None (Tree)"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Beginner Metric Explanation */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-5">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
          <div className="space-y-2 text-sm text-slate-700">
            <h3 className="font-semibold text-slate-900">Understanding These Metrics</h3>
            <p>
              <strong>Accuracy</strong> shows overall correct predictions, but because 67.1% of students pass,
              a naive model guessing &ldquo;Pass&rdquo; for everyone gets 67.1% Accuracy while catching 0% of failing students.
            </p>
            <p>
              <strong>Failure Recall (Class 0)</strong> measures how many students who truly failed were detected early.
              This is why the production Early Random Forest uses a <strong>0.30 Failure threshold</strong> (raising test Failure Recall from 11.5% to 53.8%).
            </p>
            <p>
              <strong>Precision, Recall &amp; F1-score</strong> measure positive predictive quality, sensitivity, and their harmonic balance.{" "}
              <strong>ROC-AUC</strong> measures probability ranking across all thresholds (0.50 = random guessing, 1.00 = perfect).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
