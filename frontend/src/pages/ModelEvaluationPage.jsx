import { useCallback, useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../services/api";
import { ErrorState, KpiCard, LoadingState } from "../components/StateViews";

const MODEL_OPTIONS = [
  "Random Forest",
  "Logistic Regression",
  "Decision Tree",
  "K-Nearest Neighbors (KNN)",
  "Mid-Term Logistic Regression",
];

export default function ModelEvaluationPage() {
  const [selectedModel, setSelectedModel] = useState("Random Forest");
  const [threshold, setThreshold] = useState("0.30");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const thParam = selectedModel === "Mid-Term Logistic Regression" ? null : Number(threshold);
      const res = await api.getModelEvaluation(selectedModel, thParam);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedModel, threshold]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState message="Loading model evaluation..." />;
  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!data) return null;

  const cm = data.confusion_matrix.failure_positive;

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{data.model}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{data.evaluation_type}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">Model</label>
            <select
              value={selectedModel}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedModel(next);
                if (next !== "Random Forest") setThreshold("0.50");
                else setThreshold("0.30");
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800"
            >
              {MODEL_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          {selectedModel !== "Mid-Term Logistic Regression" && (
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
                Failure Threshold
              </label>
              <select
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800"
              >
                <option value="0.30">0.30 (Early Prod)</option>
                <option value="0.40">0.40</option>
                <option value="0.50">0.50 (Default)</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiCard label="Accuracy" value={`${(data.accuracy * 100).toFixed(1)}%`} accent="blue" />
        <KpiCard
          label="Failure Recall (0)"
          value={`${(data.failure_recall * 100).toFixed(1)}%`}
          subtext={`${cm.tp} / ${cm.tp + cm.fn} caught`}
          accent="amber"
        />
        <KpiCard
          label="Failure Precision (0)"
          value={`${(data.failure_precision * 100).toFixed(1)}%`}
          accent="slate"
        />
        <KpiCard label="Failure F1 (0)" value={data.failure_f1.toFixed(3)} accent="green" />
        <KpiCard
          label="ROC-AUC"
          value={data.roc_auc !== null ? data.roc_auc.toFixed(3) : "N/A"}
          subtext={`FPR: ${(data.fpr * 100).toFixed(1)}%`}
          accent="blue"
        />
      </div>

      {/* Confusion Matrix + ROC Curve */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Confusion Matrix (Failure = Positive Class 0)</h3>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <div className="text-xs font-semibold text-emerald-800">True Positive (TP)</div>
              <div className="mt-1 text-2xl font-bold text-emerald-900">{cm.tp}</div>
              <div className="mt-1 text-[11px] text-emerald-700">Actual Fail → Predicted Fail</div>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <div className="text-xs font-semibold text-red-800">False Negative (FN)</div>
              <div className="mt-1 text-2xl font-bold text-red-900">{cm.fn}</div>
              <div className="mt-1 text-[11px] text-red-700">Actual Fail → Predicted Pass (Missed)</div>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <div className="text-xs font-semibold text-amber-800">False Positive (FP)</div>
              <div className="mt-1 text-2xl font-bold text-amber-900">{cm.fp}</div>
              <div className="mt-1 text-[11px] text-amber-700">Actual Pass → Predicted Fail (False Alarm)</div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <div className="text-xs font-semibold text-blue-800">True Negative (TN)</div>
              <div className="mt-1 text-2xl font-bold text-blue-900">{cm.tn}</div>
              <div className="mt-1 text-[11px] text-blue-700">Actual Pass → Predicted Pass</div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
            <p>
              <strong>False Negative (Missed Risk):</strong> A struggling student is predicted as Pass and may not receive early support.
            </p>
            <p>
              <strong>False Positive (False Alarm):</strong> A passing student is flagged as At Risk — lower cost than missing a failing student, so schools may prefer extra check-ins.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">ROC Curve (Success Class)</h3>
          <p className="text-xs text-slate-500 mb-4">
            {data.roc_curve.length > 0
              ? `True Positive Rate vs False Positive Rate (AUC = ${data.roc_auc?.toFixed(3)})`
              : data.note || "Curve points are only computed for single-split test evaluation."}
          </p>
          {data.roc_curve.length > 0 ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.roc_curve} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="fpr"
                    type="number"
                    domain={[0, 1]}
                    tick={{ fontSize: 11, fill: "#334155" }}
                    label={{ value: "False Positive Rate", position: "insideBottom", offset: -5, fontSize: 11 }}
                  />
                  <YAxis
                    type="number"
                    domain={[0, 1]}
                    tick={{ fontSize: 11, fill: "#334155" }}
                    label={{ value: "True Positive Rate", angle: -90, position: "insideLeft", fontSize: 11 }}
                  />
                  <Tooltip />
                  <ReferenceLine
                    segment={[
                      { x: 0, y: 0 },
                      { x: 1, y: 1 },
                    ]}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                  />
                  <Line type="monotone" dataKey="tpr" stroke="#2563eb" strokeWidth={2.5} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 p-6 text-center">
              Nested 5×5 CV ROC-AUC = {data.roc_auc?.toFixed(3)} | PR-AUC = {data.pr_auc?.toFixed(3)}.
            </div>
          )}
        </div>
      </div>

      {/* Classification Report Table */}
      {data.classification_report.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Scikit-learn Classification Report (0.50 default)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Class / Summary</th>
                  <th className="px-4 py-3">Precision</th>
                  <th className="px-4 py-3">Recall</th>
                  <th className="px-4 py-3">F1-score</th>
                  <th className="px-4 py-3">Support</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.classification_report.map((row) => (
                  <tr key={row.class}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{row.class}</td>
                    <td className="px-4 py-2.5">{row.precision.toFixed(3)}</td>
                    <td className="px-4 py-2.5">{row.recall.toFixed(3)}</td>
                    <td className="px-4 py-2.5">{row.f1_score.toFixed(3)}</td>
                    <td className="px-4 py-2.5">{row.support}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
