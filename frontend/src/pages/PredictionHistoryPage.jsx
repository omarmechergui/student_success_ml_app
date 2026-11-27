import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { EmptyState, ErrorState, KpiCard, LoadingState } from "../components/StateViews";

const MODEL_FILTER_OPTIONS = [
  "Random Forest (Early Production, 395 rows)",
  "Mid-Term LogReg_L2_C0.3_Bal",
  "Logistic Regression (80/20 Comparison Split)",
  "Decision Tree (80/20 Comparison Split)",
  "K-Nearest Neighbors (KNN) (80/20 Comparison Split)",
];

export default function PredictionHistoryPage() {
  const { isAdmin, user } = useAuth();
  const [dbStatus, setDbStatus] = useState(null);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState(null);

  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortOption, setSortOption] = useState("created_at:desc");
  const [offset, setOffset] = useState(0);
  const limit = 15;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dbOffline, setDbOffline] = useState(false);

  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [detailError, setDetailError] = useState("");

  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const loadData = useCallback(async (reconnect = false) => {
    setLoading(true);
    setError("");
    setDbOffline(false);
    try {
      if (isAdmin) {
        const statusRes = await api.getDatabaseStatus({ reconnect });
        setDbStatus(statusRes);
        window.dispatchEvent(new Event("db-status-changed"));
        if (!statusRes.connected) {
          setStats(await api.getPredictionStats());
          setDbOffline(true);
          setHistory({ total: 0, limit, offset: 0, items: [] });
          return;
        }
      } else {
        setDbStatus(null);
      }

      const [sortBy, sortOrder] = sortOption.split(":");
      const [statsRes, histRes] = await Promise.all([
        api.getPredictionStats(),
        api.getPredictionHistory({
          limit,
          offset,
          sortBy,
          sortOrder,
          search,
          modelName: isAdmin ? modelFilter : "",
          mode: modeFilter,
          predictedClass: outcomeFilter,
          dateFrom,
          dateTo,
        }),
      ]);
      setStats(statsRes);
      setHistory(histRes);
    } catch (err) {
      if (err.status === 503) {
        setDbOffline(true);
        setError("");
      } else {
        setError(err.message || "Failed to load prediction history.");
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user?.user_id, offset, sortOption, search, modelFilter, modeFilter, outcomeFilter, dateFrom, dateTo]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleResetFilters = () => {
    setSearch("");
    setModeFilter("");
    setModelFilter("");
    setOutcomeFilter("");
    setDateFrom("");
    setDateTo("");
    setSortOption("created_at:desc");
    setOffset(0);
  };

  const handleOpenDetail = async (predictionId) => {
    setDetailLoading(true);
    setDetailError("");
    setSelectedRecord({ prediction_id: predictionId });
    try {
      const rec = await api.getPredictionDetail(predictionId);
      setSelectedRecord(rec);
    } catch (err) {
      setDetailError(err.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDelete = async (predictionId) => {
    setDeletingId(predictionId);
    setActionMessage("");
    try {
      await api.deletePrediction(predictionId);
      setConfirmDeleteId("");
      if (selectedRecord?.prediction_id === predictionId) {
        setSelectedRecord(null);
      }
      setActionMessage(`Deleted prediction record ${predictionId}.`);
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId("");
    }
  };

  const modelOptions = Array.from(
    new Set([...MODEL_FILTER_OPTIONS, ...(stats?.by_model || []).map((m) => m.model_name)])
  );

  if (loading && !history && !dbOffline && !error) {
    return <LoadingState message="Loading prediction history..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">
              {isAdmin ? "Global Prediction History" : "My Prediction History"}
            </h2>
            {isAdmin && dbStatus && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  dbStatus.connected
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                <Database className="h-3 w-3" />
                {dbStatus.connected
                  ? `Connected (${dbStatus.database})`
                  : dbStatus.configured
                  ? "MongoDB Offline"
                  : "MongoDB Not Configured"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {isAdmin
              ? "Inspect, filter, and manage saved predictions across all users in MongoDB."
              : "Review your past student checks, see what factors stood out, or delete records anytime."}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadData(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <Link
            to="/predict"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Sparkles className="h-3.5 w-3.5" />
            New Prediction
          </Link>
        </div>
      </div>

      {/* Connected Summary KPIs */}
      {stats?.available && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiCard
            label={isAdmin ? "Total Saved" : "My Saved Checks"}
            value={stats.summary.total_predictions}
            subtext={isAdmin ? "MongoDB prediction_history" : "Saved to your account"}
            accent="blue"
          />
          <KpiCard label="Likely to Pass" value={stats.summary.success_predictions} subtext="On track to pass" accent="green" />
          <KpiCard label="Needs Extra Support" value={stats.summary.failure_predictions} subtext="Flagged for early help" accent="amber" />
          <KpiCard
            label="Early / Mid-Term"
            value={`${stats.summary.early_predictions} / ${stats.summary.midterm_predictions}`}
            subtext="Check types"
            accent="slate"
          />
        </div>
      )}

      {actionMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center justify-between">
          <span>{actionMessage}</span>
          <button type="button" onClick={() => setActionMessage("")} className="text-emerald-700 hover:text-emerald-900">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Database Unavailable / Unconfigured Banner */}
      {dbOffline ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <Database className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-2 text-sm text-amber-950">
              <h3 className="font-bold">
                {dbStatus?.configured ? "MongoDB Database Is Currently Unreachable" : "MongoDB Atlas Is Not Configured Yet"}
              </h3>
              <p className="text-xs text-amber-900 leading-relaxed">{dbStatus?.message}</p>
              <div className="rounded-lg border border-amber-200 bg-white/80 p-3 text-xs text-slate-700 space-y-1 break-words">
                <div className="font-semibold text-slate-900">How to enable Prediction History persistence:</div>
                <p>
                  1. Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env</code> inside{" "}
                  <code className="font-mono">student_success_ml_app/</code>.
                </p>
                <p>
                  2. Paste your MongoDB Atlas SRV string into <code className="font-mono">MONGODB_URI=...</code> and keep{" "}
                  <code className="font-mono">MONGODB_DATABASE=student_success_predictor</code>.
                </p>
                <p>3. Restart the FastAPI server and click Refresh above. ML predictions continue working offline meanwhile.</p>
              </div>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => loadData(true)}
                  className="rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  Retry Connection
                </button>
                <Link to="/predict" className="text-xs font-semibold text-blue-700 hover:underline">
                  Run Prediction Without Saving →
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={loadData} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {/* Filters Toolbar */}
          <div className="border-b border-slate-200 p-4 space-y-3 bg-slate-50/50">
            <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${isAdmin ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setOffset(0);
                  }}
                  placeholder={isAdmin ? "Search prediction ID, model, reason..." : "Search by factor or outcome..."}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <select
                value={modeFilter}
                onChange={(e) => {
                  setModeFilter(e.target.value);
                  setOffset(0);
                }}
                aria-label="Prediction type filter"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="">All Check Types</option>
                <option value="early">{isAdmin ? "Early Prediction" : "Start of Term (No Grades)"}</option>
                <option value="midterm">{isAdmin ? "Mid-Term Prediction" : "Mid-Term (With Grade)"}</option>
              </select>

              {isAdmin && (
                <select
                  value={modelFilter}
                  onChange={(e) => {
                    setModelFilter(e.target.value);
                    setOffset(0);
                  }}
                  aria-label="Model filter"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                >
                  <option value="">All Models</option>
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={outcomeFilter}
                onChange={(e) => {
                  setOutcomeFilter(e.target.value);
                  setOffset(0);
                }}
                aria-label="Outcome filter"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="">All Results</option>
                <option value="1">Likely to Pass</option>
                <option value="0">At Risk / Needs Support</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="text-slate-600 font-medium">
                  From:
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setOffset(0);
                    }}
                    className="ml-1.5 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                  />
                </label>
                <label className="text-slate-600 font-medium">
                  To:
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setOffset(0);
                    }}
                    className="ml-1.5 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={sortOption}
                  onChange={(e) => {
                    setSortOption(e.target.value);
                    setOffset(0);
                  }}
                  aria-label="Sort predictions"
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="created_at:desc">Newest First</option>
                  <option value="created_at:asc">Oldest First</option>
                  <option value="prob_failure:desc">Highest Failure Risk</option>
                  <option value="prob_success:desc">Highest Pass Probability</option>
                </select>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <LoadingState message="Filtering saved predictions..." />
          ) : !history || history.items.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No matching predictions found"
                description="Run a prediction on the Student Prediction page or clear your search/date filters."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-3">{isAdmin ? "Timestamp / ID" : "Date"}</th>
                      <th className="px-3 py-3">{isAdmin ? "Type" : "Check Type"}</th>
                      {isAdmin && <th className="px-3 py-3">Model</th>}
                      <th className="px-3 py-3">{isAdmin ? "Outcome" : "Result"}</th>
                      <th className="px-3 py-3">{isAdmin ? "Pass / Fail" : "Pass Chance"}</th>
                      <th className="px-3 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.items.map((item) => (
                      <tr key={item.prediction_id} className="hover:bg-slate-50/80">
                        <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                          {isAdmin ? (
                            <div className="font-mono">
                              <div>{item.created_at}</div>
                              <div className="text-[11px] text-slate-400" title={item.prediction_id}>
                                {item.prediction_id.slice(0, 15)}…
                              </div>
                            </div>
                          ) : (
                            <span>{String(item.created_at).slice(0, 10)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                              item.mode === "midterm"
                                ? "border-blue-200 bg-blue-50 text-blue-700"
                                : "border-slate-200 bg-slate-100 text-slate-700"
                            }`}
                          >
                            {item.mode === "midterm" ? "Mid-Term" : "Early"}
                          </span>
                        </td>
                        {isAdmin && (
                          <td
                            className="px-3 py-2.5 text-slate-700 max-w-[175px] truncate"
                            title={item.model_name}
                          >
                            {item.model_name}
                          </td>
                        )}
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              item.predicted_class === 1
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-amber-50 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {item.predicted_label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {isAdmin ? (
                            <>
                              <div>
                                {Math.round(item.prob_success * 100)}% / {Math.round(item.prob_failure * 100)}%
                              </div>
                              <div className="text-[11px] text-slate-400">
                                th {Math.round(item.threshold_used * 100)}%
                              </div>
                            </>
                          ) : (
                            <span>{Math.round(item.prob_success * 100)}%</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenDetail(item.prediction_id)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3 w-3" />
                              Inspect
                            </button>
                            {confirmDeleteId === item.prediction_id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={deletingId === item.prediction_id}
                                  onClick={() => handleDelete(item.prediction_id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  {deletingId === item.prediction_id ? "Deleting..." : "Confirm"}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === item.prediction_id}
                                  onClick={() => setConfirmDeleteId("")}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.prediction_id)}
                                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="border-t border-slate-200 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Showing {history.offset + 1}–{Math.min(history.offset + history.items.length, history.total)} of{" "}
                  {history.total}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={offset === 0}
                    onClick={() => setOffset((o) => Math.max(0, o - limit))}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={offset + limit >= history.total}
                    onClick={() => setOffset((o) => o + limit)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Detail Inspection Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Prediction Details</h3>
                {isAdmin && <p className="text-xs font-mono text-slate-500">{selectedRecord.prediction_id}</p>}
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {detailLoading ? (
                <LoadingState message="Loading prediction record..." />
              ) : detailError ? (
                <ErrorState error={detailError} />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div>
                      <span className="text-slate-500 block">Result</span>
                      <span className="font-bold text-slate-900">{selectedRecord.predicted_label}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">
                        {isAdmin ? "P(Success) / P(Failure)" : "Pass Chance"}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {isAdmin
                          ? `${(selectedRecord.prob_success * 100).toFixed(1)}% / ${(selectedRecord.prob_failure * 100).toFixed(1)}%`
                          : `${Math.round(selectedRecord.prob_success * 100)}%`}
                      </span>
                    </div>
                    {isAdmin && (
                      <div>
                        <span className="text-slate-500 block">Threshold</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {Math.round(selectedRecord.threshold_used * 100)}%
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500 block">Check Type</span>
                      <span className="font-semibold text-slate-800">{selectedRecord.prediction_type}</span>
                    </div>
                    {isAdmin && (
                      <div>
                        <span className="text-slate-500 block">Model Version</span>
                        <span className="font-mono text-slate-800">{selectedRecord.model_version}</span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500 block">Saved On</span>
                      <span className="font-mono text-slate-800">
                        {isAdmin ? selectedRecord.created_at : String(selectedRecord.created_at || "").slice(0, 10)}
                      </span>
                    </div>
                  </div>

                  {selectedRecord.reasons?.length > 0 && (
                    <div>
                      <h4 className="font-bold uppercase text-slate-700 mb-1.5">Recorded Key Factors</h4>
                      <ul className="list-disc pl-5 space-y-1 text-slate-700">
                        {selectedRecord.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selectedRecord.features && (
                    <div>
                      <h4 className="font-bold uppercase text-slate-700 mb-2">
                        Input Features ({Object.keys(selectedRecord.features).length})
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-60 overflow-y-auto rounded-lg border border-slate-200 p-3 bg-slate-50">
                        {Object.entries(selectedRecord.features).map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2 border-b border-slate-200/70 pb-1">
                            <span className="font-mono text-slate-500">{k}</span>
                            <span className="font-mono font-semibold text-slate-900">{String(v)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
