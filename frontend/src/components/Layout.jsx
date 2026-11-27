import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Database,
  GitCompare,
  GraduationCap,
  History,
  LayoutDashboard,
  Menu,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../services/api";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/models", label: "Model Comparison", icon: GitCompare },
  { to: "/predict", label: "Student Prediction", icon: Sparkles },
  { to: "/history", label: "Prediction History", icon: History },
  { to: "/evaluation", label: "Model Evaluation", icon: Activity },
  { to: "/dataset", label: "Dataset Explorer", icon: Database },
  { to: "/feature-importance", label: "Feature Importance", icon: SlidersHorizontal },
  { to: "/learn", label: "ML Learning Center", icon: BookOpen },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let mounted = true;
    const refreshHealth = () => {
      api
        .getHealth()
        .then((res) => {
          if (mounted) {
            setHealth(res);
            setHealthError(false);
          }
        })
        .catch(() => {
          if (mounted) setHealthError(true);
        });
    };
    refreshHealth();
    window.addEventListener("db-status-changed", refreshHealth);
    return () => {
      mounted = false;
      window.removeEventListener("db-status-changed", refreshHealth);
    };
  }, [location.pathname]);

  const currentTitle =
    NAV_ITEMS.find((item) => item.to === location.pathname)?.label || "Student Success Predictor";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-slate-200 bg-white flex flex-col transition-transform duration-150 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 leading-tight">Student Success</div>
              <div className="text-[11px] font-medium text-slate-500">ML Analytics Platform</div>
            </div>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-blue-50 text-blue-700 border border-blue-100"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500 space-y-1.5 bg-slate-50/70">
          <div className="font-semibold text-slate-700 flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-blue-600" />
            Anti-Leakage Standard
          </div>
          <p>Target: Pass (G3 ≥ 10) vs Fail (G3 &lt; 10)</p>
          <p>Early Mode excludes G1, G2, G3.</p>
          <p>Mid-Term Mode excludes G2, G3.</p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {health?.database && (
              <div
                title={health.database.message}
                className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  health.database.connected
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                <span>
                  {health.database.connected
                    ? `MongoDB: ${health.database.database}`
                    : health.database.configured
                    ? "MongoDB Offline"
                    : "MongoDB Unconfigured"}
                </span>
              </div>
            )}
            {health ? (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{health.dataset}</span>
                <span>({health.rows} rows)</span>
              </div>
            ) : healthError ? (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
                Backend Offline
              </div>
            ) : (
              <div className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
                Connecting...
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
