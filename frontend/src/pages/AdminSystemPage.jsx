import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Database, RefreshCw, Server, Settings, ShieldCheck, XCircle } from "lucide-react";
import { api } from "../services/api";
import { ErrorState, KpiCard, LoadingState } from "../components/StateViews";

export default function AdminSystemPage() {
  const [sysHealth, setSysHealth] = useState(null);
  const [dbStatus, setDbStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (reconnect = false) => {
    setLoading(true);
    setError("");
    try {
      const [hRes, dRes] = await Promise.all([
        api.getAdminSystemHealth(),
        api.getDatabaseStatus({ reconnect }),
      ]);
      setSysHealth(hRes);
      setDbStatus(dRes);
    } catch (err) {
      setError(err.message || "Failed to load system monitoring details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !sysHealth) return <LoadingState message="Loading system monitoring..." />;
  if (error) return <ErrorState error={error} onRetry={() => load()} />;

  const services = sysHealth?.services || {};
  const serviceRows = [
    { key: "gateway", label: "API Gateway", port: "8080 (overrideable)", status: services.gateway },
    { key: "auth", label: "Authentication Service", port: "4001", status: services.auth },
    { key: "ml", label: "Python FastAPI ML Service", port: "8000", status: services.ml },
    { key: "history", label: "Prediction History Service", port: "4002", status: services.history },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Server className="h-5 w-5 text-blue-600" />
            <h2 className="text-lg font-bold text-slate-900">System Monitoring &amp; Settings</h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Admin-only microservice health, MongoDB collection connectivity, and locked ML governance settings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh &amp; Reconnect DB
        </button>
      </div>

      {/* Microservice Liveness */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {serviceRows.map((s) => {
          const isOk = s.status === "ok";
          return (
            <div key={s.key} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">{s.label}</span>
                {isOk ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-600" />
                )}
              </div>
              <div className="text-base font-bold text-slate-900 capitalize">{s.status || "unknown"}</div>
              <div className="text-[11px] font-mono text-slate-500">Port: {s.port}</div>
            </div>
          );
        })}
      </div>

      {/* Database & ML Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">MongoDB Infrastructure Status</h3>
          </div>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Auth DB Status</dt>
              <dd className="font-semibold text-slate-900">{sysHealth?.databases?.auth?.status || "unknown"}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">History DB Status</dt>
              <dd className="font-semibold text-slate-900">{dbStatus?.status || sysHealth?.databases?.history?.status}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Target Database</dt>
              <dd className="font-mono text-slate-800">{dbStatus?.database || "student_success_predictor"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Indexes Initialized</dt>
              <dd className="font-semibold text-slate-900">{dbStatus?.indexes_ready ? "Yes" : "No"}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">Administrative ML Governance (Locked)</h3>
          </div>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Authoritative CSV Source</dt>
              <dd className="font-mono text-slate-900">{sysHealth?.ml_info?.dataset} ({sysHealth?.ml_info?.rows}×{sysHealth?.ml_info?.columns})</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Early Production Model</dt>
              <dd className="font-semibold text-slate-900">{sysHealth?.ml_info?.early_production_model || "Random Forest @ 0.30"}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Mid-Term Saved Artifact</dt>
              <dd className="font-semibold text-slate-900">
                {sysHealth?.ml_info?.midterm_artifact_loaded ? "Loaded (LogReg @ 0.50)" : "Unavailable"}
              </dd>
            </div>
            <div className="flex items-center gap-2 pt-1 text-emerald-700 font-medium">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Anti-leakage rules and thresholds remain locked and read-only.</span>
            </div>
          </dl>
        </div>
      </div>

      {dbStatus && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <KpiCard
            label="Prediction History Connection"
            value={dbStatus.connected ? "Connected" : "Offline"}
            subtext={dbStatus.message}
            accent={dbStatus.connected ? "green" : "amber"}
          />
          <KpiCard
            label="Available ML Comparison Models"
            value={(sysHealth?.ml_info?.available_models || []).length}
            subtext={(sysHealth?.ml_info?.available_models || []).join(", ") || "—"}
            accent="blue"
          />
        </div>
      )}
    </div>
  );
}
