import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Search, ShieldAlert } from "lucide-react";
import { api } from "../services/api";
import { EmptyState, ErrorState, KpiCard, LoadingState } from "../components/StateViews";

export default function DatasetExplorerPage() {
  const [overview, setOverview] = useState(null);
  const [preview, setPreview] = useState(null);
  const [outcome, setOutcome] = useState("All");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ov, pr] = await Promise.all([
        api.getDatasetOverview(),
        api.getDatasetPreview({ outcome, search, limit, offset }),
      ]);
      setOverview(ov);
      setPreview(pr);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [outcome, search, offset]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (loading && !overview) return <LoadingState message="Loading dataset overview..." />;
  if (error) return <ErrorState error={error} onRetry={loadAll} />;
  if (!overview) return null;

  return (
    <div className="space-y-6">
      {/* Top KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Total Rows" value={overview.rows} subtext={overview.dataset_name} accent="blue" />
        <KpiCard label="Total Columns" value={overview.columns} subtext="30 early + G1, G2, G3" accent="slate" />
        <KpiCard label="Missing Values" value={overview.missing_values} subtext="0.0% missing" accent="green" />
        <KpiCard
          label="Passed / Failed"
          value={`${overview.class_distribution[0].count} / ${overview.class_distribution[1].count}`}
          subtext={`${overview.class_distribution[0].percentage}% / ${overview.class_distribution[1].percentage}%`}
          accent="amber"
        />
      </div>

      {/* Leakage Warning */}
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
        <ShieldAlert className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900">
          <strong>Anti-Leakage Rule:</strong> Columns{" "}
          <span className="font-mono font-semibold">{overview.excluded_leakage_columns.join(", ")}</span> are
          excluded from Early Prediction inputs and hidden from the student preview table below so target grades never leak.
        </div>
      </div>

      {/* Search & Filter + Preview Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search students (e.g., GP, teacher, yes, 18)..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3">
            <select
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value);
                setOffset(0);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            >
              <option value="All">All Students</option>
              <option value="Passed">Passed Only</option>
              <option value="Failed">Failed Only</option>
            </select>
            {preview && (
              <span className="text-xs font-medium text-slate-500">
                {preview.total_matching} matching
              </span>
            )}
          </div>
        </div>

        {preview && preview.rows.length === 0 ? (
          <div className="p-6">
            <EmptyState />
          </div>
        ) : preview ? (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-semibold text-slate-600">
                  <tr>
                    {preview.columns.slice(0, 12).map((col) => (
                      <th key={col} className="px-3 py-2.5 whitespace-nowrap" title={preview.column_labels[col]}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {preview.columns.slice(0, 12).map((col) => (
                        <td key={col} className="px-3 py-2 whitespace-nowrap text-slate-700">
                          {col === "Outcome" ? (
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                row[col] === "Passed"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border border-amber-200"
                              }`}
                            >
                              {row[col]}
                            </span>
                          ) : (
                            String(row[col])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="border-t border-slate-200 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
              <span>
                Showing {preview.offset + 1}–{Math.min(preview.offset + preview.rows.length, preview.total_matching)} of{" "}
                {preview.total_matching}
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
                  disabled={offset + limit >= preview.total_matching}
                  onClick={() => setOffset((o) => o + limit)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {/* Feature Dictionary */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">Complete Feature Dictionary ({overview.features.length} columns)</h3>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500 sticky top-0">
              <tr>
                <th className="px-4 py-3">Column</th>
                <th className="px-4 py-3">Label</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Missing</th>
                <th className="px-4 py-3">Model Usage</th>
                <th className="px-4 py-3">Meaning</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.features.map((f) => (
                <tr key={f.column}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{f.column}</td>
                  <td className="px-4 py-2.5 text-slate-800">{f.friendly_label}</td>
                  <td className="px-4 py-2.5 text-slate-600">{f.data_type}</td>
                  <td className="px-4 py-2.5">{f.missing_values}</td>
                  <td className="px-4 py-2.5">
                    {f.excluded_from_midterm_model ? (
                      <span className="inline-block whitespace-nowrap rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                        Excluded (Leakage)
                      </span>
                    ) : f.excluded_from_early_model ? (
                      <span className="inline-block whitespace-nowrap rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                        Mid-Term Only
                      </span>
                    ) : (
                      <span className="inline-block whitespace-nowrap rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Early &amp; Mid-Term
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{f.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
