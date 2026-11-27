import { useCallback, useEffect, useState } from "react";
import { ArrowRight, BookOpen, Search } from "lucide-react";
import { api } from "../services/api";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";

export default function LearningCenterPage() {
  const [concepts, setConcepts] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getConcepts();
      setConcepts(res.concepts || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState message="Loading ML Learning Center..." />;
  if (error) return <ErrorState error={error} onRetry={load} />;

  const categories = ["All", ...Array.from(new Set(concepts.map((c) => c.category)))];
  const filtered = concepts.filter((c) => {
    const matchesCat = category === "All" || c.category === category;
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q || c.title.toLowerCase().includes(q) || c.simple_explanation.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  return (
    <div className="space-y-6">
      {/* Visual Pipeline Diagram */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 mb-3">
          <BookOpen className="h-5 w-5 text-blue-600" />
          <h2 className="text-lg font-bold text-slate-900">How Our Leak-Free ML Pipeline Works</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5 items-center text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="font-bold text-slate-900">1. Target Creation</div>
            <p className="mt-1 text-slate-600">Success = 1 if G3 ≥ 10 else 0. Drop G1, G2, G3 in Early mode.</p>
          </div>
          <div className="hidden md:flex justify-center text-slate-400">
            <ArrowRight className="h-5 w-5" />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="font-bold text-slate-900">2. Train / Test Split</div>
            <p className="mt-1 text-slate-600">80% trains the model; 20% stays hidden until evaluation.</p>
          </div>
          <div className="hidden md:flex justify-center text-slate-400">
            <ArrowRight className="h-5 w-5" />
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <div className="font-bold text-blue-900">3. Pipeline &amp; Predict</div>
            <p className="mt-1 text-blue-800">Imputer + Encoder + Scaler fitted on Train only, then thresholded.</p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ML concepts (e.g., leakage, recall, KNN)..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No concepts match your search" />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((c) => (
            <div key={c.title} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">{c.title}</h3>
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                  {c.category}
                </span>
              </div>
              <p className="text-sm text-slate-700">{c.simple_explanation}</p>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
                <p>
                  <strong>Student Dataset Example:</strong> {c.dataset_example}
                </p>
                <p>
                  <strong>Why We Need It:</strong> {c.why_needed}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
