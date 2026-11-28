import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, CheckCircle2, Database, History, LogIn, Sparkles, Users } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { ErrorState, KpiCard, LoadingState } from "../components/StateViews";

export default function DashboardPage() {
  const { isAuthenticated, isAdmin, role, user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState message="Loading dashboard analytics..." />;
  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!data) return null;

  const {
    kpis,
    class_distribution,
    model_comparison_overview = [],
    production_summary,
    insights,
    prediction_history,
  } = data;

  // Simplified, beginner-friendly view for Normal Students and Guests (no ML jargon or admin charts)
  if (!isAdmin) {
    const summary = prediction_history?.summary || {
      total_predictions: 0,
      success_predictions: 0,
      failure_predictions: 0,
    };
    const recentList = prediction_history?.recent || [];

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isAuthenticated
                ? `Welcome back, ${user?.display_name || "Student"}!`
                : "Welcome to Student Success Predictor"}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 max-w-2xl leading-relaxed">
              Check how your study habits, attendance, and school support affect your chances of passing—and spot
              areas where extra support can help early.
            </p>
          </div>
          <Link
            to="/predict"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            Make a Prediction
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {isAuthenticated ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <KpiCard
                label="My Saved Predictions"
                value={summary.total_predictions}
                subtext="Checks saved to your account"
                icon={History}
                accent="blue"
              />
              <KpiCard
                label="Likely to Pass"
                value={summary.success_predictions}
                subtext="Positive academic outlook"
                icon={CheckCircle2}
                accent="green"
              />
              <KpiCard
                label="Needs Extra Support"
                value={summary.failure_predictions}
                subtext="Checks flagged for early help"
                icon={AlertTriangle}
                accent="amber"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Recent Prediction History</h3>
                  <p className="text-xs text-slate-500">Your latest saved checks</p>
                </div>
                <Link
                  to="/history"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                >
                  <span>View All History</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {!prediction_history?.available ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                  Prediction history storage is temporarily unavailable, but you can still run new predictions anytime.
                </div>
              ) : recentList.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">No Predictions Saved Yet</p>
                  <p className="text-xs text-slate-600">
                    Run your first check to see your pass estimate and helpful factors saved here.
                  </p>
                  <Link
                    to="/predict"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Start First Check
                  </Link>
                </div>
              ) : (
                <div className="w-full overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs whitespace-nowrap">
                    <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Check Type</th>
                        <th className="px-4 py-2.5">Result</th>
                        <th className="px-4 py-2.5">Pass Chance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recentList.map((item) => (
                        <tr key={item.prediction_id}>
                          <td className="px-4 py-2.5 text-slate-600">{String(item.created_at).slice(0, 10)}</td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {item.mode === "midterm" ? "Mid-Term Check (With Grade)" : "Early Check (No Grades)"}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                item.predicted_class === 1
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border border-amber-200"
                              }`}
                            >
                              {item.predicted_label}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">
                            {Math.round(item.prob_success * 100)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">How It Works</h3>
              <ul className="space-y-2 text-xs text-slate-600 list-disc pl-5 leading-relaxed">
                <li>
                  <strong>Start of Term or Mid-Term:</strong> Estimate academic standing before grades arrive, or include your first-period grade for higher clarity.
                </li>
                <li>
                  <strong>Clear Guidance:</strong> See key study habits and attendance factors behind every result in plain language.
                </li>
                <li>
                  <strong>Student Cohort Context:</strong> Backed by real patterns from {kpis.total_students} students ({kpis.success_rate}% pass rate).
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">Save Your Progress</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  You can run predictions right away as a Guest. Create a free student account to save checks to your personal prediction history.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Create Free Account
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const modelChartData = model_comparison_overview.map((m) => ({
    model: m.model.replace("K-Nearest Neighbors (KNN)", "KNN"),
    Accuracy: Math.round(m.accuracy * 1000) / 10,
    "F1-score": Math.round(m.f1_score * 1000) / 10,
    "Failure Recall": Math.round(m.failure_recall * 1000) / 10,
  }));

  return (
    <div className="space-y-6">
      {/* Intro Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Student Success Predictor</h2>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Interactive Machine Learning analytics dashboard backed by the verified{" "}
            <span className="font-semibold text-slate-800">395-student</span> cohort. Explore real data patterns,
            compare 4 Scikit-learn models, and run Early or Mid-Term risk predictions.
          </p>
        </div>
        <Link
          to="/predict"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 shrink-0"
        >
          <Sparkles className="h-4 w-4" />
          Predict a Student
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Total Students"
          value={kpis.total_students}
          subtext={`${kpis.num_columns} columns (${kpis.early_feature_count} early features)`}
          icon={Users}
          accent="blue"
        />
        <KpiCard
          label="Successful Students"
          value={kpis.successful_students}
          subtext="Final grade G3 ≥ 10"
          icon={CheckCircle2}
          accent="green"
        />
        <KpiCard
          label="Students at Risk"
          value={kpis.at_risk_students}
          subtext="Final grade G3 < 10"
          icon={AlertTriangle}
          accent="amber"
        />
        <KpiCard
          label="Success Rate"
          value={`${kpis.success_rate}%`}
          subtext={`Failure rate: ${kpis.failure_rate}%`}
          icon={Database}
          accent="slate"
        />
      </div>

      {/* Dataset Overview + Production Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Dataset Overview</h3>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Dataset File</dt>
              <dd className="font-medium text-slate-900">student_data_original.csv</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Missing Values</dt>
              <dd className="font-medium text-emerald-700">{kpis.missing_values}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Duplicate Rows</dt>
              <dd className="font-medium text-emerald-700">{kpis.duplicate_rows}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Leakage Guard</dt>
              <dd className="font-medium text-blue-700">G1, G2, G3 excluded (Early)</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <h3 className="text-sm font-semibold text-slate-900">Verified Model Performance Overview</h3>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs font-semibold uppercase text-blue-700">Mode A — Early Prediction</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{production_summary.early_model}</div>
              <p className="mt-1 text-xs text-slate-500">
                Threshold: P(Failure) ≥ {Math.round(production_summary.early_threshold * 100)}% (no grades used)
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 block">Accuracy</span>
                  <span className="font-bold text-slate-900">
                    {(production_summary.early_heldout_test.accuracy * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Fail Recall</span>
                  <span className="font-bold text-slate-900">
                    {(production_summary.early_heldout_test.failure_recall * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Fail F1</span>
                  <span className="font-bold text-slate-900">
                    {production_summary.early_heldout_test.failure_f1.toFixed(3)}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
              <div className="text-xs font-semibold uppercase text-blue-700">Mode B — Mid-Term (with G1)</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{production_summary.midterm_model}</div>
              <p className="mt-1 text-xs text-slate-500">
                Threshold: P(Failure) ≥ {Math.round(production_summary.midterm_threshold * 100)}% (Nested 5×5 CV)
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 block">Accuracy</span>
                  <span className="font-bold text-slate-900">
                    {(production_summary.midterm_nested_cv.accuracy * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Fail Recall</span>
                  <span className="font-bold text-slate-900">
                    {(production_summary.midterm_nested_cv.failure_recall * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">ROC-AUC</span>
                  <span className="font-bold text-slate-900">
                    {production_summary.midterm_nested_cv.roc_auc.toFixed(3)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row 1: Class Distribution & Model Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Class Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Pass (G3 ≥ 10) vs Fail (G3 &lt; 10) across 395 students</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={class_distribution} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#334155" }} />
                <YAxis tick={{ fontSize: 12, fill: "#334155" }} />
                <Tooltip formatter={(v) => [`${v} students`, "Count"]} />
                <Bar
                  dataKey="count"
                  radius={[6, 6, 0, 0]}
                  barSize={64}
                  shape={(props) => (
                    <Rectangle {...props} fill={props.index === 0 ? "#16a34a" : "#ea580c"} />
                  )}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Model Comparison (80/20 Test Split)</h3>
              <p className="text-xs text-slate-500">Accuracy, Pass F1-score, and Failure Recall (%)</p>
            </div>
            <Link to="/models" className="text-xs font-semibold text-blue-600 hover:underline">
              View Details
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={modelChartData} margin={{ top: 10, right: 15, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="model" interval={0} tick={{ fontSize: 11, fill: "#334155" }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#334155" }} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="Accuracy" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="F1-score" fill="#16a34a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Failure Recall" fill="#ea580c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Dataset Insights */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Insight: Weekly Study Time vs Success Rate</h3>
          <p className="text-xs text-slate-500 mb-4">Higher study hours show higher average pass rates (correlation ≠ causation)</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.study_time}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#334155" }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: "#334155" }} />
                <Tooltip formatter={(v, _n, p) => [`${v}% (n=${p?.payload?.students ?? 0})`, "Success Rate"]} />
                <Bar dataKey="success_rate" fill="#1d4ed8" radius={[6, 6, 0, 0]} barSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Insight: Previous Failures vs Success Rate</h3>
          <p className="text-xs text-slate-500 mb-4">Prior failed classes are strongly associated with lower pass rates</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.previous_failures}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#334155" }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: "#334155" }} />
                <Tooltip formatter={(v, _n, p) => [`${v}% (n=${p?.payload?.students ?? 0})`, "Success Rate"]} />
                <Bar dataKey="success_rate" fill="#ea580c" radius={[6, 6, 0, 0]} barSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Live MongoDB Prediction History (Strictly Separated from CSV Evaluation) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 overflow-hidden min-w-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-blue-600" />
              <h3 className="text-base font-bold text-slate-900">Live Prediction History (MongoDB)</h3>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  prediction_history?.available
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : prediction_history?.status === "guest"
                    ? "border-blue-200 bg-blue-50 text-blue-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {prediction_history?.available
                  ? isAdmin
                    ? "Global Admin View"
                    : "Your Saved History"
                  : prediction_history?.status === "guest"
                  ? "Guest Mode"
                  : prediction_history?.status === "unconfigured"
                  ? "Not Configured"
                  : "Offline"}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Separated from CSV Evaluation: statistics below summarize real user predictions persisted to MongoDB{" "}
              <code className="font-mono">prediction_history</code>, completely distinct from the 395-student training/test dataset above.
            </p>
          </div>
          {isAuthenticated ? (
            <Link
              to="/history"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <span>Manage History</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In to View History</span>
            </Link>
          )}
        </div>

        {prediction_history?.status === "guest" ? (
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">Guest Access Active — Public Predictions Enabled</div>
              <p>
                As a Guest, you can inspect all cohort insights, model metrics, and run predictions without signing in.
                Guest predictions are not persisted; sign in to save and manage your personal prediction history.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/login"
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Register
              </Link>
            </div>
          </div>
        ) : !prediction_history?.available ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <Database className="h-4 w-4 text-amber-700" />
              MongoDB Persistence Not Connected
            </div>
            <p>{prediction_history?.message}</p>
            <p className="text-amber-800">
              ML predictions and CSV analytics continue working normally. Add your Atlas connection string as{" "}
              <code className="font-mono font-semibold">MONGODB_URI</code> in backend{" "}
              <code className="font-mono font-semibold">.env</code> to track live prediction history here.
            </p>
          </div>
        ) : prediction_history.summary.total_predictions === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800">No Saved Predictions Yet</p>
            <p className="text-xs text-slate-600">
              MongoDB is connected and ready. Run a student prediction to populate live history charts.
            </p>
            <Link
              to="/predict"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Run First Prediction
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <KpiCard
                label="Total Saved Predictions"
                value={prediction_history.summary.total_predictions}
                subtext="Persisted in MongoDB"
                accent="blue"
              />
              <KpiCard
                label="Success Predictions"
                value={prediction_history.summary.success_predictions}
                subtext="Predicted Likely to Pass"
                accent="green"
              />
              <KpiCard
                label="Failure Predictions"
                value={prediction_history.summary.failure_predictions}
                subtext="Predicted At Risk"
                accent="amber"
              />
              <KpiCard
                label="Early / Mid-Term"
                value={`${prediction_history.summary.early_predictions} / ${prediction_history.summary.midterm_predictions}`}
                subtext="Saved mode split"
                accent="slate"
              />
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold text-slate-900 mb-3">Saved Predictions by Model</h4>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={prediction_history.by_model}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="model_name" tick={{ fontSize: 10, fill: "#334155" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#334155" }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                      <Bar dataKey="success" name="Pass Predictions" fill="#16a34a" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="failure" name="Fail Predictions" fill="#ea580c" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold text-slate-900 mb-3">Saved Predictions Over Time (UTC Date)</h4>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={prediction_history.over_time}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#334155" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#334155" }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                      <Line type="monotone" dataKey="total" name="Total" stroke="#2563eb" strokeWidth={2} />
                      <Line type="monotone" dataKey="failure" name="At Risk" stroke="#ea580c" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {prediction_history.recent?.length > 0 && (
              <div className="w-full max-w-full overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-xs whitespace-nowrap">
                  <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Time (UTC)</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5">Model</th>
                      <th className="px-4 py-2.5">Outcome</th>
                      <th className="px-4 py-2.5">P(Fail)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {prediction_history.recent.map((item) => (
                      <tr key={item.prediction_id}>
                        <td className="px-4 py-2 text-slate-600 font-mono">{item.created_at}</td>
                        <td className="px-4 py-2 text-slate-800">{item.prediction_type}</td>
                        <td className="px-4 py-2 text-slate-700">{item.model_name}</td>
                        <td className="px-4 py-2">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              item.predicted_class === 1
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {item.predicted_label}
                          </span>
                        </td>
                        <td className="px-4 py-2 font-mono text-slate-800">
                          {Math.round(item.prob_failure * 100)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
